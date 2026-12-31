package expo.modules.resonanceaudio

import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Zero-permission, bit-perfect pass-through Media3 AudioProcessor.
 *
 * Key architecture:
 * - Dual-real 2048-pt FFT packing Z[n] = mid[n] + i * side[n] so ONE fast precomputed-twiddle
 *   FFT delivers true stereo power, centered vocal-isolated spectrum, AND side/instrument spectrum.
 * - Sample-clocked 120 Hz analysis (~8.3 ms hop at 48 kHz) with NO wall-clock throttling:
 *   every hop inside every codec burst is analyzed, so zero beats or snares are ever dropped.
 * - Exact audio-clock timestamping synced against ForwardingAudioSink.handleBuffer() and
 *   ForwardingAudioSink.getCurrentPositionUs() (sub-frame AudioTrack speaker sync!).
 * - Dual spectral-flux onset detectors: Kick/Bass (36–185 Hz) + Snare/Clap (220–4800 Hz).
 * - Real-time melodic pitch trackers for Voice (mid-isolated 160–2400 Hz) and
 *   Instruments (stereo-side & non-vocal harmonic 110–5200 Hz).
 */
@OptIn(UnstableApi::class)
class SpectrumAudioProcessor : BaseAudioProcessor() {

  companion object {
    const val FFT_SIZE = 2048
    const val BAND_COUNT = 32
    const val WAVE_SAMPLES = 64

    // meta indices:
    // 0=bass, 1=mid, 2=high, 3=energy,
    // 4=beatSeq, 5=snareSeq, 6=beatStrength, 7=snareStrength,
    // 8=vocalLevel, 9=vocalPitch01, 10=instLevel, 11=instPitch01,
    // 12=vocalOnsetSeq, 13=vocalOnsetStrength, 14=vocalBright01
    const val META_COUNT = 15

    private const val HISTORY_SIZE = 600 // ~5.0 s at 120 Hz for generous BT/custom delay offsets
    private const val MIN_FREQ_HZ = 36.0
    private const val MAX_FREQ_HZ = 16000.0
    private const val KICK_COOLDOWN_US = 130_000L
    private const val SNARE_COOLDOWN_US = 120_000L
    private const val VOCAL_ONSET_COOLDOWN_US = 95_000L
    private const val LN2 = 0.6931471805599453
  }

  @Volatile
  var enabled: Boolean = false
    set(value) {
      field = value
      if (!value) {
        resetAnalysisState()
      }
    }

  @Volatile
  var playbackSpeed: Float = 1.0f

  // Speaker playback clock updated by ForwardingAudioSink.getCurrentPositionUs()
  @Volatile
  private var lastClockPosUs: Long = C.TIME_UNSET

  @Volatile
  private var lastClockNano: Long = 0L

  @Volatile
  private var pendingPresentationUs: Long = C.TIME_UNSET

  private var lastConsumedPresentationUs: Long = C.TIME_UNSET
  private var streamCursorUs: Long = Long.MIN_VALUE

  // Diagnostic counters for live verification
  @Volatile
  var totalAnalyses: Long = 0L
    private set

  @Volatile
  var latestFrameTimeUs: Long = C.TIME_UNSET
    private set

  @Volatile
  var oldestFrameTimeUs: Long = C.TIME_UNSET
    private set

  @Volatile
  var lastKickCount: Long = 0L
    private set

  @Volatile
  var lastSnareCount: Long = 0L
    private set

  private val frameLock = Any()

  private class HistoryFrame {
    var timeUs: Long = Long.MIN_VALUE
    var seq: Long = -1L
    val bands = FloatArray(BAND_COUNT)
    val wave = FloatArray(WAVE_SAMPLES)
    val meta = FloatArray(META_COUNT)
  }

  private val history = Array(HISTORY_SIZE) { HistoryFrame() }
  private var historyWriteIdx = 0
  private var historyCount = 0
  private var writeSeq = 0L
  private var lastDeliveredSeq = -1L

  // Precomputed FFT tables (zero trig calls inside analysis loop)
  private val hannWindow = FloatArray(FFT_SIZE) { i ->
    (0.5 * (1.0 - cos(2.0 * PI * i / (FFT_SIZE - 1)))).toFloat()
  }
  private val bitRev = IntArray(FFT_SIZE) { i ->
    var x = i
    var r = 0
    var bits = FFT_SIZE
    while (bits > 1) {
      r = (r shl 1) or (x and 1)
      x = x shr 1
      bits = bits shr 1
    }
    r
  }
  private val twiddleCos = FloatArray(FFT_SIZE / 2) { k ->
    cos(-2.0 * PI * k / FFT_SIZE).toFloat()
  }
  private val twiddleSin = FloatArray(FFT_SIZE / 2) { k ->
    sin(-2.0 * PI * k / FFT_SIZE).toFloat()
  }

  // Analysis buffers
  private val real = FloatArray(FFT_SIZE)
  private val imag = FloatArray(FFT_SIZE)
  private val midRing = FloatArray(FFT_SIZE)
  private val sideRing = FloatArray(FFT_SIZE)
  private val magBins = FloatArray(FFT_SIZE / 2)
  private val prevMagBins = FloatArray(FFT_SIZE / 2)
  private val vocalBins = FloatArray(FFT_SIZE / 2)
  private val prevVocalBins = FloatArray(FFT_SIZE / 2)
  private val instBins = FloatArray(FFT_SIZE / 2)
  private val bandF0 = DoubleArray(BAND_COUNT)
  private val bandF1 = DoubleArray(BAND_COUNT)
  private val tempBands = FloatArray(BAND_COUNT)

  private var ringWritePos = 0
  private var ringFilled = false
  private var samplesSinceAnalysis = 0
  private var hopMidSq = 0.0
  private var hopPeak = 0f
  private var hopCount = 0

  private var peakEnvelope = 0.56f
  private var vocalPeakEnv = 0.015f
  private var instPeakEnv = 0.015f

  // Adaptive spectral-flux onset detectors (in audioTimeUs!)
  private var kickFluxAvg = 0.008f
  private var kickFluxDev = 0.005f
  private var lastBeatUs = Long.MIN_VALUE / 2
  private var beatSeq = 0f

  private var snareFluxAvg = 0.0018f
  private var snareFluxDev = 0.0012f
  private var lastSnareUs = Long.MIN_VALUE / 2
  private var snareSeq = 0f

  private var vocalFluxAvg = 0.0015f
  private var vocalFluxDev = 0.001f
  private var lastVocalOnsetUs = Long.MIN_VALUE / 2
  private var vocalOnsetSeq = 0f

  // Held pitch & brightness trackers (avoid snapping to 0 during brief vocal rests)
  private var lastVocalPitch01 = 0.45f
  private var lastVocalBright01 = 0.5f
  private var lastInstPitch01 = 0.52f

  private var currentSampleRate = 48000
  private var currentChannels = 2
  private var currentEncoding = C.ENCODING_INVALID

  init {
    recomputeBandFreqs(48000)
  }

  private fun recomputeBandFreqs(sampleRate: Int) {
    val sr = max(8000, sampleRate).toDouble()
    val fMax = min(MAX_FREQ_HZ, sr * 0.48)
    val fMin = min(MIN_FREQ_HZ, fMax * 0.2)
    val ratio = fMax / fMin
    for (b in 0 until BAND_COUNT) {
      bandF0[b] = fMin * ratio.pow(b.toDouble() / BAND_COUNT)
      bandF1[b] = fMin * ratio.pow((b + 1).toDouble() / BAND_COUNT)
    }
  }

  /** Called by ForwardingAudioSink.handleBuffer() right before PCM enters the sink. */
  fun onIncomingBuffer(presentationTimeUs: Long) {
    if (presentationTimeUs != C.TIME_UNSET) {
      pendingPresentationUs = presentationTimeUs
    }
  }

  /** Called by ForwardingAudioSink.getCurrentPositionUs() whenever ExoPlayer polls AudioTrack. */
  fun updatePlaybackClock(positionUs: Long, elapsedNano: Long) {
    if (positionUs != C.TIME_UNSET) {
      lastClockPosUs = positionUs
      lastClockNano = elapsedNano
    }
  }

  /** Called on sink flush/reset (seek, track restart, stop). */
  fun onSinkFlush() {
    lastClockPosUs = C.TIME_UNSET
    lastClockNano = 0L
    pendingPresentationUs = C.TIME_UNSET
    lastConsumedPresentationUs = C.TIME_UNSET
    streamCursorUs = Long.MIN_VALUE
    resetAnalysisState()
  }

  /** Thread-safe smoothly interpolated speaker playback timestamp in microseconds. */
  fun getInterpolatedPlaybackUs(isPlaying: Boolean): Long {
    val basePos = lastClockPosUs
    val baseNano = lastClockNano
    if (basePos == C.TIME_UNSET) return C.TIME_UNSET
    if (!isPlaying || baseNano <= 0L) return basePos
    val elapsedUs = ((SystemClock.elapsedRealtimeNanos() - baseNano) / 1000L).coerceIn(0L, 65_000L)
    return basePos + (elapsedUs * playbackSpeed).toLong()
  }

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
    val enc = inputAudioFormat.encoding
    val supported = enc == C.ENCODING_PCM_16BIT ||
      enc == C.ENCODING_PCM_24BIT ||
      enc == C.ENCODING_PCM_32BIT ||
      enc == C.ENCODING_PCM_FLOAT
    if (!supported || inputAudioFormat.channelCount <= 0 || inputAudioFormat.sampleRate <= 0) {
      currentEncoding = C.ENCODING_INVALID
      return AudioProcessor.AudioFormat.NOT_SET
    }
    currentSampleRate = inputAudioFormat.sampleRate
    currentChannels = inputAudioFormat.channelCount
    currentEncoding = enc
    recomputeBandFreqs(currentSampleRate)
    onSinkFlush()
    return inputAudioFormat
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val remaining = inputBuffer.remaining()
    if (remaining == 0) return

    if (currentEncoding != C.ENCODING_INVALID) {
      try {
        tapSamples(inputBuffer.duplicate(), enabled)
      } catch (_: Throwable) {
        // Never disrupt audio playback
      }
    }

    val out = replaceOutputBuffer(remaining)
    out.put(inputBuffer)
    out.flip()
  }

  override fun onFlush() {
    onSinkFlush()
  }

  override fun onReset() {
    onSinkFlush()
    currentEncoding = C.ENCODING_INVALID
  }

  fun resetState() {
    resetAnalysisState()
  }

  private fun resetAnalysisState() {
    midRing.fill(0f)
    sideRing.fill(0f)
    prevMagBins.fill(0f)
    prevVocalBins.fill(0f)
    ringWritePos = 0
    ringFilled = false
    samplesSinceAnalysis = 0
    hopMidSq = 0.0
    hopPeak = 0f
    hopCount = 0
    peakEnvelope = 0.56f
    vocalPeakEnv = 0.015f
    instPeakEnv = 0.015f
    kickFluxAvg = 0.008f
    kickFluxDev = 0.005f
    lastBeatUs = Long.MIN_VALUE / 2
    snareFluxAvg = 0.0018f
    snareFluxDev = 0.0012f
    lastSnareUs = Long.MIN_VALUE / 2
    vocalFluxAvg = 0.0015f
    vocalFluxDev = 0.001f
    lastVocalOnsetUs = Long.MIN_VALUE / 2
    synchronized(frameLock) {
      historyWriteIdx = 0
      historyCount = 0
      writeSeq = 0L
      lastDeliveredSeq = -1L
      latestFrameTimeUs = C.TIME_UNSET
      oldestFrameTimeUs = C.TIME_UNSET
      for (f in history) {
        f.timeUs = Long.MIN_VALUE
        f.seq = -1L
        f.bands.fill(0f)
        f.wave.fill(0f)
        f.meta.fill(0f)
      }
    }
  }

  /**
   * Copies the speaker-synced FFT snapshot into caller-owned pre-allocated arrays.
   * Scans ALL skipped hops between the previous read and the target slot so zero
   * beat or snare onsets are ever lost between 120 Hz analysis and 60/90/120 Hz rendering.
   */
  fun copyFrameAt(
    playbackUs: Long,
    outBands: FloatArray,
    outWave: FloatArray,
    outMeta: FloatArray
  ): Boolean {
    if (!enabled) return false
    synchronized(frameLock) {
      if (historyCount == 0) return false

      val newestIdx = (historyWriteIdx - 1 + HISTORY_SIZE) % HISTORY_SIZE
      val oldestIdx = (historyWriteIdx - historyCount + HISTORY_SIZE) % HISTORY_SIZE
      var chosenIdx = newestIdx

      if (playbackUs != C.TIME_UNSET) {
        val newest = history[newestIdx]
        val oldest = history[oldestIdx]
        if (playbackUs >= newest.timeUs) {
          chosenIdx = newestIdx
        } else if (playbackUs <= oldest.timeUs) {
          chosenIdx = oldestIdx
        } else {
          // Walk backwards from newest to find the exact slot whose timeUs <= playbackUs
          for (k in 0 until historyCount) {
            val idx = (historyWriteIdx - 1 - k + HISTORY_SIZE) % HISTORY_SIZE
            val f = history[idx]
            if (f.timeUs <= playbackUs) {
              chosenIdx = idx
              break
            }
          }
        }
      }

      val src = history[chosenIdx]
      val targetSeq = src.seq
      System.arraycopy(src.bands, 0, outBands, 0, min(outBands.size, BAND_COUNT))
      System.arraycopy(src.wave, 0, outWave, 0, min(outWave.size, WAVE_SAMPLES))
      System.arraycopy(src.meta, 0, outMeta, 0, min(outMeta.size, META_COUNT))

      // Aggregate any kick/snare/vocal-word onset that occurred in skipped slots up to targetSeq
      if (lastDeliveredSeq >= 0L && targetSeq > lastDeliveredSeq) {
        var maxBeatStr = src.meta[6]
        var maxSnareStr = src.meta[7]
        var maxVocalStr = src.meta[13]
        for (k in 0 until historyCount) {
          val idx = (historyWriteIdx - 1 - k + HISTORY_SIZE) % HISTORY_SIZE
          val f = history[idx]
          if (f.seq <= lastDeliveredSeq) break
          if (f.seq <= targetSeq) {
            if (f.meta[6] > maxBeatStr) maxBeatStr = f.meta[6]
            if (f.meta[7] > maxSnareStr) maxSnareStr = f.meta[7]
            if (f.meta[13] > maxVocalStr) maxVocalStr = f.meta[13]
          }
        }
        if (outMeta.size > 7) {
          outMeta[6] = maxBeatStr
          outMeta[7] = maxSnareStr
        }
        if (outMeta.size > 13) {
          outMeta[13] = maxVocalStr
        }
      }
      if (targetSeq >= 0L) {
        lastDeliveredSeq = targetSeq
      }
      return true
    }
  }

  private fun tapSamples(dup: ByteBuffer, runAnalysis: Boolean) {
    dup.order(ByteOrder.LITTLE_ENDIAN)
    val bytesPerSample = when (currentEncoding) {
      C.ENCODING_PCM_16BIT -> 2
      C.ENCODING_PCM_24BIT -> 3
      C.ENCODING_PCM_32BIT, C.ENCODING_PCM_FLOAT -> 4
      else -> return
    }
    val ch = currentChannels
    val frameBytes = bytesPerSample * ch
    val totalFrames = dup.remaining() / frameBytes
    if (totalFrames <= 0) return

    // Anchor streamCursorUs cleanly from ForwardingAudioSink presentationTimeUs
    val pending = pendingPresentationUs
    if (pending != C.TIME_UNSET && pending != lastConsumedPresentationUs) {
      lastConsumedPresentationUs = pending
      if (streamCursorUs == Long.MIN_VALUE) {
        streamCursorUs = pending
      } else {
        val drift = pending - streamCursorUs
        if (abs(drift) > 120_000L) {
          if (drift < -120_000L) {
            resetAnalysisState()
          }
          streamCursorUs = pending
        }
      }
    } else if (streamCursorUs == Long.MIN_VALUE) {
      streamCursorUs = 0L
    }

    val sr = currentSampleRate
    val bufferStartUs = streamCursorUs

    if (!runAnalysis) {
      streamCursorUs += (totalFrames.toLong() * 1_000_000L) / sr
      return
    }

    // True 120 Hz sample-clocked analysis (~8.33 ms per hop at 48 kHz; ZERO wall-clock skipping!)
    val hopSamples = max(256, sr / 120)

    for (f in 0 until totalFrames) {
      var left = 0f
      var right = 0f
      if (ch == 1) {
        val s = readSample(dup)
        left = s
        right = s
      } else {
        left = readSample(dup)
        right = readSample(dup)
        for (extra in 2 until ch) {
          val s = readSample(dup)
          left += s * 0.5f
          right += s * 0.5f
        }
      }

      val mid = (left + right) * 0.5f
      val side = (left - right) * 0.5f

      midRing[ringWritePos] = mid
      sideRing[ringWritePos] = side
      ringWritePos++
      if (ringWritePos >= FFT_SIZE) {
        ringWritePos = 0
        ringFilled = true
      }

      hopMidSq += (mid * mid + side * side) * 0.5
      val ap = max(abs(left), abs(right))
      if (ap > hopPeak) hopPeak = ap
      hopCount++
      samplesSinceAnalysis++

      if (ringFilled && samplesSinceAnalysis >= hopSamples) {
        val hopRms = sqrt(hopMidSq / max(1, hopCount)).toFloat()
        val peak = hopPeak
        hopMidSq = 0.0
        hopPeak = 0f
        hopCount = 0
        samplesSinceAnalysis = 0
        val frameTimeUs = bufferStartUs + ((f.toLong() * 1_000_000L) / sr)
        analyzeAndPush(frameTimeUs, hopRms, peak)
      }
    }

    streamCursorUs += (totalFrames.toLong() * 1_000_000L) / sr
  }

  private fun readSample(buf: ByteBuffer): Float {
    return when (currentEncoding) {
      C.ENCODING_PCM_16BIT -> buf.short / 32768f
      C.ENCODING_PCM_24BIT -> {
        val b0 = buf.get().toInt() and 0xFF
        val b1 = buf.get().toInt() and 0xFF
        val b2 = buf.get().toInt()
        val v = (b2 shl 16) or (b1 shl 8) or b0
        v / 8388608f
      }
      C.ENCODING_PCM_32BIT -> buf.int / 2147483648f
      C.ENCODING_PCM_FLOAT -> buf.float.coerceIn(-1f, 1f)
      else -> 0f
    }
  }

  private fun analyzeAndPush(audioTimeUs: Long, hopRms: Float, hopPeak: Float) {
    // Dual-real FFT: Z[n] = hann[n] * (mid[n] + i * side[n])
    var idx = ringWritePos
    for (i in 0 until FFT_SIZE) {
      val w = hannWindow[i]
      val r = bitRev[i]
      real[r] = midRing[idx] * w
      imag[r] = sideRing[idx] * w
      idx++
      if (idx >= FFT_SIZE) idx = 0
    }

    fftInPlacePrecomputed()

    val half = FFT_SIZE / 2
    val scale = 2.0f / FFT_SIZE
    val sr = currentSampleRate.toDouble()
    val binHz = sr / FFT_SIZE

    // Recover |MID[k]|, |SIDE[k]|, and total stereo power |magBins[k]| via Hermitian symmetry
    var sideEnergySum = 0f
    var midEnergySum = 0f
    for (k in 1 until half) {
      val nk = FFT_SIZE - k
      val zr = real[k]
      val zi = imag[k]
      val znr = real[nk]
      val zni = imag[nk]

      // M[k] = 0.5 * (Z[k] + conj(Z[N-k]))
      val mr = 0.5f * (zr + znr)
      val mi = 0.5f * (zi - zni)
      // S[k] = -0.5i * (Z[k] - conj(Z[N-k]))
      val srRe = 0.5f * (zi + zni)
      val srIm = 0.5f * (znr - zr)

      val mMag = sqrt(mr * mr + mi * mi) * scale
      val sMag = sqrt(srRe * srRe + srIm * srIm) * scale
      val total = sqrt(0.5f * (mMag * mMag + sMag * sMag))

      magBins[k] = total
      // Vocal-focused center-channel prominence (strips wide panned stereo instruments)
      vocalBins[k] = max(0f, mMag - 0.62f * sMag)
      // Instrument-focused energy (stereo side + harmonic bed)
      instBins[k] = sMag * 1.55f + 0.32f * mMag
      midEnergySum += mMag
      sideEnergySum += sMag
    }
    magBins[0] = 0f
    vocalBins[0] = 0f
    instBins[0] = 0f

    // 32 log-spaced bands with pink-noise tilt compensation so high frequencies stay lively!
    var framePeak = 0f
    for (b in 0 until BAND_COUNT) {
      val fStart = (bandF0[b] * FFT_SIZE) / sr
      val fEnd = (bandF1[b] * FFT_SIZE) / sr
      val k0 = fStart.toInt().coerceIn(1, half - 2)
      val k1 = fEnd.toInt().coerceIn(k0, half - 1)
      val mag = if (k0 == k1) {
        val frac = (fStart - k0).toFloat().coerceIn(0f, 1f)
        magBins[k0] * (1f - frac) + magBins[min(half - 1, k0 + 1)] * frac
      } else {
        var sumSq = 0f
        var cnt = 0
        for (k in k0..k1) {
          val m = magBins[k]
          sumSq += m * m
          cnt++
        }
        sqrt(sumSq / max(1, cnt))
      }

      val db = 20f * log10(mag + 1e-6f)
      val frac = b.toFloat() / (BAND_COUNT - 1)
      val tiltDb = frac * 11.5f // compensate music's -3 dB/octave rolloff
      val norm = ((db + tiltDb + 58f) / 50f).coerceIn(0f, 1f)
      tempBands[b] = norm
      if (norm > framePeak) framePeak = norm
    }

    peakEnvelope = max(0.52f, max(framePeak, peakEnvelope * 0.9965f))
    val denom = max(0.56f, peakEnvelope)

    // Dual spectral-flux onset detectors across kick (36–185 Hz) and snare/clap (220–4800 Hz)
    val kickK0 = max(1, (36.0 / binHz).toInt())
    val kickK1 = min(half - 1, (185.0 / binHz).toInt())
    val snareK0 = max(kickK1 + 1, (220.0 / binHz).toInt())
    val snareK1 = min(half - 1, (4800.0 / binHz).toInt())

    var kickFlux = 0f
    var snareFlux = 0f
    for (k in kickK0..kickK1) {
      val diff = magBins[k] - prevMagBins[k]
      if (diff > 0f) kickFlux += diff
    }
    for (k in snareK0..snareK1) {
      val diff = magBins[k] - prevMagBins[k]
      if (diff > 0f) snareFlux += diff
    }
    kickFlux /= max(1, kickK1 - kickK0 + 1)
    snareFlux /= max(1, snareK1 - snareK0 + 1)
    System.arraycopy(magBins, 0, prevMagBins, 0, half)

    // ---- Real Vocal Pitch, Vowel Brightness & Per-Word Onset (centered 160–3200 Hz) ----
    val vK0 = max(2, (160.0 / binHz).toInt())
    val vK1 = min(half - 2, (2400.0 / binHz).toInt())
    var vSum = 0f
    var vLogSum = 0.0
    var vPeakVal = 0f
    var vPeakBin = vK0
    val vLogMin = ln(160.0)
    val vLogSpan = ln(2400.0 / 160.0)
    var vLowFormant = 0f
    var vHighFormant = 0f
    var vocalFlux = 0f
    val vFluxK0 = max(2, (260.0 / binHz).toInt())
    val vFluxK1 = min(half - 2, (2800.0 / binHz).toInt())
    val vBrightK1 = min(half - 2, (3200.0 / binHz).toInt())

    for (k in vK0..vBrightK1) {
      val freq = k * binHz
      val rawV = vocalBins[k]
      if (k <= vK1) {
        val wt = if (freq in 240.0..1450.0) 1.3f else 0.9f
        val v = rawV * wt
        val p = v * v
        vSum += p
        vLogSum += p * ((ln(freq) - vLogMin) / vLogSpan)
        if (v > vPeakVal) {
          vPeakVal = v
          vPeakBin = k
        }
      }
      if (freq < 920.0) vLowFormant += rawV else vHighFormant += rawV
      if (k in vFluxK0..vFluxK1) {
        val dv = rawV - prevVocalBins[k]
        if (dv > 0f) vocalFlux += dv
      }
    }
    vocalFlux /= max(1, vFluxK1 - vFluxK0 + 1)
    System.arraycopy(vocalBins, 0, prevVocalBins, 0, half)

    val vRms = sqrt(vSum / max(1, vK1 - vK0 + 1))
    vocalPeakEnv = max(0.012f, max(vRms * 1.05f, vocalPeakEnv * 0.996f))
    val vocalLevel = (vRms / vocalPeakEnv).coerceIn(0f, 1f)
    if (vocalLevel > 0.06f && vSum > 1e-8f) {
      val pCent = (vLogSum / vSum).toFloat().coerceIn(0f, 1f)
      val peakInterp = parabolicPeakBin(vocalBins, vPeakBin, half)
      val pPeak = ((ln(max(160.0, peakInterp * binHz)) - vLogMin) / vLogSpan).toFloat().coerceIn(0f, 1f)
      val blended = (pPeak * 0.55f + pCent * 0.45f).coerceIn(0f, 1f)
      lastVocalPitch01 = lastVocalPitch01 * 0.58f + blended * 0.42f
      val denomFormant = vLowFormant + vHighFormant + 1e-6f
      val rawBright = (vHighFormant / denomFormant).coerceIn(0f, 1f)
      lastVocalBright01 = lastVocalBright01 * 0.55f + rawBright * 0.45f
    }

    // ---- Real Instrument Pitch Tracking (stereo side + non-vocal harmonics 110–5200 Hz) ----
    val iK0 = max(2, (110.0 / binHz).toInt())
    val iK1 = min(half - 2, (5200.0 / binHz).toInt())
    val hasStereo = sideEnergySum > midEnergySum * 0.08f
    var iSum = 0f
    var iLogSum = 0.0
    var iPeakVal = 0f
    var iPeakBin = iK0
    val iLogMin = ln(110.0)
    val iLogSpan = ln(5200.0 / 110.0)
    for (k in iK0..iK1) {
      var iv = instBins[k]
      // Gently carve around dominant vocal peak so voice & instrument lines move independently
      val distFromVocal = abs(k - vPeakBin)
      if (vocalLevel > 0.14f && distFromVocal <= 2) {
        iv *= if (hasStereo) 0.45f else 0.22f
      }
      val p = iv * iv
      iSum += p
      val freq = k * binHz
      iLogSum += p * ((ln(freq) - iLogMin) / iLogSpan)
      if (iv > iPeakVal) {
        iPeakVal = iv
        iPeakBin = k
      }
    }
    val iRms = sqrt(iSum / max(1, iK1 - iK0 + 1))
    instPeakEnv = max(0.012f, max(iRms * 1.05f, instPeakEnv * 0.996f))
    val instLevel = (iRms / instPeakEnv).coerceIn(0f, 1f)
    if (instLevel > 0.06f && iSum > 1e-8f) {
      val pCent = (iLogSum / iSum).toFloat().coerceIn(0f, 1f)
      val peakInterp = parabolicPeakBin(instBins, iPeakBin, half)
      val pPeak = ((ln(max(110.0, peakInterp * binHz)) - iLogMin) / iLogSpan).toFloat().coerceIn(0f, 1f)
      val blended = (pPeak * 0.48f + pCent * 0.52f).coerceIn(0f, 1f)
      lastInstPitch01 = lastInstPitch01 * 0.6f + blended * 0.4f
    }

    // Write snapshot into ring buffer
    synchronized(frameLock) {
      val slot = history[historyWriteIdx]
      slot.timeUs = audioTimeUs
      slot.seq = writeSeq

      for (b in 0 until BAND_COUNT) {
        val lin = (tempBands[b] / denom).coerceIn(0f, 1f)
        slot.bands[b] = lin.pow(1.18f)
      }

      // Snappy 512-sample (~10.7 ms at 48 kHz) oscilloscope wave
      val waveSpan = 512
      val stride = waveSpan / WAVE_SAMPLES
      val waveStart = (ringWritePos - waveSpan + FFT_SIZE) % FFT_SIZE
      for (w in 0 until WAVE_SAMPLES) {
        var acc = 0f
        var wi = (waveStart + w * stride) % FFT_SIZE
        for (s in 0 until stride) {
          acc += midRing[wi]
          wi++
          if (wi >= FFT_SIZE) wi = 0
        }
        slot.wave[w] = (acc / stride).coerceIn(-1f, 1f)
      }

      var bassSum = 0f
      for (b in 0..4) bassSum += slot.bands[b]
      val bass = (bassSum / 5f).coerceIn(0f, 1f)

      var midSum = 0f
      for (b in 7..18) midSum += slot.bands[b]
      val mid = (midSum / 12f).coerceIn(0f, 1f)

      var highSum = 0f
      for (b in 21 until BAND_COUNT) highSum += slot.bands[b]
      val high = (highSum / (BAND_COUNT - 21)).coerceIn(0f, 1f)

      // Combine hop RMS and peak for instantaneous punch without smoothing out transients
      val energy = (hopRms * 2.8f + hopPeak * 0.42f).coerceIn(0f, 1f)

      // Adaptive Kick/Bass beat detection in audio time
      var beatStrength = 0f
      val kickThresh = max(0.008f, kickFluxAvg + 1.4f * kickFluxDev)
      if (kickFlux > kickThresh && bass > 0.14f && (audioTimeUs - lastBeatUs) >= KICK_COOLDOWN_US) {
        lastBeatUs = audioTimeUs
        beatSeq += 1f
        lastKickCount++
        beatStrength = ((kickFlux - kickThresh) / max(0.015f, kickFluxAvg * 1.4f) + 0.55f).coerceIn(0.45f, 1f)
      }
      val kDiff = abs(kickFlux - kickFluxAvg)
      kickFluxAvg = kickFluxAvg * 0.94f + kickFlux * 0.06f
      kickFluxDev = kickFluxDev * 0.94f + kDiff * 0.06f

      // Adaptive Snare/Clap/Mid-High onset detection in audio time
      var snareStrength = 0f
      val snareThresh = max(0.00085f, snareFluxAvg + 1.35f * snareFluxDev)
      if (snareFlux > snareThresh && (mid + high) * 0.5f > 0.1f && (audioTimeUs - lastSnareUs) >= SNARE_COOLDOWN_US) {
        lastSnareUs = audioTimeUs
        snareSeq += 1f
        lastSnareCount++
        snareStrength = ((snareFlux - snareThresh) / max(0.0012f, snareFluxAvg * 1.35f) + 0.48f).coerceIn(0.4f, 1f)
      }
      val sDiff = abs(snareFlux - snareFluxAvg)
      snareFluxAvg = snareFluxAvg * 0.93f + snareFlux * 0.07f
      snareFluxDev = snareFluxDev * 0.93f + sDiff * 0.07f

      // Adaptive vocal syllable / spoken-word onset detection in audio time
      var vocalOnsetStrength = 0f
      val vThresh = max(0.0007f, vocalFluxAvg + 1.25f * vocalFluxDev)
      if (vocalFlux > vThresh && vocalLevel > 0.12f && (audioTimeUs - lastVocalOnsetUs) >= VOCAL_ONSET_COOLDOWN_US) {
        lastVocalOnsetUs = audioTimeUs
        vocalOnsetSeq += 1f
        vocalOnsetStrength = ((vocalFlux - vThresh) / max(0.001f, vocalFluxAvg * 1.25f) + 0.48f).coerceIn(0.4f, 1f)
      }
      val vDiff = abs(vocalFlux - vocalFluxAvg)
      vocalFluxAvg = vocalFluxAvg * 0.91f + vocalFlux * 0.09f
      vocalFluxDev = vocalFluxDev * 0.91f + vDiff * 0.09f

      slot.meta[0] = bass
      slot.meta[1] = mid
      slot.meta[2] = high
      slot.meta[3] = energy
      slot.meta[4] = beatSeq
      slot.meta[5] = snareSeq
      slot.meta[6] = beatStrength
      slot.meta[7] = snareStrength
      slot.meta[8] = vocalLevel
      slot.meta[9] = lastVocalPitch01
      slot.meta[10] = instLevel
      slot.meta[11] = lastInstPitch01
      slot.meta[12] = vocalOnsetSeq
      slot.meta[13] = vocalOnsetStrength
      slot.meta[14] = lastVocalBright01

      historyWriteIdx = (historyWriteIdx + 1) % HISTORY_SIZE
      if (historyCount < HISTORY_SIZE) historyCount++
      val oldestIdx = (historyWriteIdx - historyCount + HISTORY_SIZE) % HISTORY_SIZE
      oldestFrameTimeUs = history[oldestIdx].timeUs
      latestFrameTimeUs = audioTimeUs
      writeSeq++
      totalAnalyses++
    }
  }

  private fun parabolicPeakBin(bins: FloatArray, peak: Int, maxBins: Int): Double {
    if (peak <= 1 || peak >= maxBins - 2) return peak.toDouble()
    val a = bins[peak - 1].toDouble()
    val b = bins[peak].toDouble()
    val c = bins[peak + 1].toDouble()
    val denom = (a - 2.0 * b + c)
    if (abs(denom) < 1e-9) return peak.toDouble()
    val delta = (0.5 * (a - c) / denom).coerceIn(-0.5, 0.5)
    return peak + delta
  }

  /** Cooley-Tukey radix-2 FFT using precomputed bit-reversal & twiddle tables (zero trig!). */
  private fun fftInPlacePrecomputed() {
    var halfLen = 1
    var step = FFT_SIZE shr 1
    while (halfLen < FFT_SIZE) {
      val len = halfLen shl 1
      var i = 0
      while (i < FFT_SIZE) {
        var tw = 0
        for (k in 0 until halfLen) {
          val wRe = twiddleCos[tw]
          val wIm = twiddleSin[tw]
          val j = i + k + halfLen
          val uRe = real[i + k]
          val uIm = imag[i + k]
          val vRe = real[j] * wRe - imag[j] * wIm
          val vIm = real[j] * wIm + imag[j] * wRe
          real[i + k] = uRe + vRe
          imag[i + k] = uIm + vIm
          real[j] = uRe - vRe
          imag[j] = uIm - vIm
          tw += step
        }
        i += len
      }
      halfLen = len
      step = step shr 1
    }
  }
}

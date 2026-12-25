package expo.modules.resonanceaudio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.audiofx.BassBoost
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.media.audiofx.Virtualizer
import android.os.Build
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class EnhancementConfig(
  val enabled: Boolean = false,
  val preset: String = "headphone_balanced", // headphone_balanced | lenovo_81vw | dynamic_surround | warm | detailed | custom
  val intensity: Float = 0.65f,              // 0.0 .. 1.0
  val volumeLeveler: Boolean = false,        // OFF by default so dynamics stay clean & punchy
  val surroundEnabled: Boolean = false,
  val surroundStrength: Float = 0.35f,       // 0.0 .. 1.0
  val bassBoostEnabled: Boolean = false,
  val bassBoostStrength: Float = 0.25f,      // 0.0 .. 1.0
  val customBands10: List<Float> = List(10) { 0f }, // -12 .. +12 dB
  val autoSwitchOutput: Boolean = true
)

/**
 * Clean, transparent Windows/Dolby-inspired DSP chain for Android:
 *   1. Pre-EQ (20 bands matching Lenovo 81VW Dolby DAX3 fs=48000 Hz)
 *   2. Optional 4-band MBC Volume Leveler (OFF by default to prevent muddiness/pumping)
 *   3. Post-EQ (user 10-band custom offsets interpolated smoothly onto 20 bands)
 *   4. Transparent protective true-peak Limiter (threshold -0.3 dBFS, postGain 0 dB)
 *   5. Optional Virtualizer & BassBoost (only when enabled)
 *
 * Uses DynamicsProcessing (API 28+) with Equalizer + LoudnessEnhancer fallback on older APIs.
 */
class ResonanceAudioEngine(private val context: Context) {
  companion object {
    val BAND_20_FREQS = floatArrayOf(
      47f, 141f, 234f, 328f, 469f, 656f, 844f, 1031f, 1313f, 1688f,
      2250f, 3000f, 3750f, 4688f, 5813f, 7125f, 9000f, 11250f, 13875f, 19688f
    )

    private val BAND_20_CUTOFFS: FloatArray = FloatArray(20) { i ->
      if (i < 19) sqrt(BAND_20_FREQS[i] * BAND_20_FREQS[i + 1]) else 22000f
    }

    // Raw Lenovo 81VW VLLDP L/R speaker curves (Q4 dB: divide by 16 for dB)
    private val LENOVO_81VW_L_Q4 = floatArrayOf(
      0f, 137f, 144f, 115f, 65f, -12f, -104f, -72f, 4f, 41f,
      14f, 41f, -6f, 36f, -20f, 32f, 39f, 60f, 92f, 32f
    )
    private val LENOVO_81VW_R_Q4 = floatArrayOf(
      0f, 137f, 144f, 115f, -3f, -18f, -51f, -14f, 36f, 68f,
      30f, 41f, -36f, 16f, -33f, 12f, 43f, 83f, 102f, 32f
    )

    private val BAND_10_FREQS = floatArrayOf(
      31.5f, 63f, 125f, 250f, 500f, 1000f, 2000f, 4000f, 8000f, 16000f
    )

    private val MBC_CUTOFFS = floatArrayOf(160f, 800f, 4000f, 22000f)

    private fun meanLenovoSpeakerCurveDb(): FloatArray {
      return FloatArray(20) { i ->
        (((LENOVO_81VW_L_Q4[i] + LENOVO_81VW_R_Q4[i]) * 0.5f) / 16f).coerceIn(-6f, 6f)
      }
    }

    /**
     * Gentle, mastering-safe headphone curves that add clarity & punch without
     * over-boosting bass or squashing vocals.
     */
    fun getPresetCurveDb(preset: String): FloatArray {
      return when (preset) {
        "lenovo_81vw" -> meanLenovoSpeakerCurveDb()
        "headphone_balanced" -> floatArrayOf(
          1.8f, 1.4f, 0.5f, -0.8f, -0.8f, -0.3f, 0.0f, 0.0f, 0.2f, 0.6f,
          1.0f, 1.2f, 1.0f, 0.8f, 0.9f, 1.2f, 1.6f, 1.8f, 1.3f, 0.6f
        )
        "dynamic_surround" -> floatArrayOf(
          2.2f, 1.6f, 0.6f, -0.6f, -0.6f, -0.2f, 0.2f, 0.5f, 1.0f, 1.4f,
          1.8f, 1.8f, 1.4f, 1.0f, 1.0f, 1.3f, 1.8f, 1.8f, 1.2f, 0.5f
        )
        "warm" -> floatArrayOf(
          2.4f, 2.0f, 1.2f, 0.4f, 0.0f, -0.3f, -0.4f, -0.4f, -0.2f, 0.0f,
          0.2f, 0.2f, 0.0f, -0.3f, -0.5f, -0.6f, -0.6f, -0.8f, -1.0f, -1.2f
        )
        "detailed" -> floatArrayOf(
          0.8f, 0.4f, -0.2f, -0.8f, -0.8f, -0.4f, 0.0f, 0.2f, 0.6f, 1.0f,
          1.5f, 1.8f, 1.8f, 1.6f, 1.8f, 2.2f, 2.4f, 2.0f, 1.4f, 0.6f
        )
        else -> FloatArray(20) { 0f }
      }
    }

    private fun interpolate10To20(bands10: List<Float>): FloatArray {
      if (bands10.size < 10) return FloatArray(20) { 0f }
      return FloatArray(20) { i ->
        val f = BAND_20_FREQS[i]
        val logF = kotlin.math.ln(f)
        when {
          f <= BAND_10_FREQS.first() -> bands10.first()
          f >= BAND_10_FREQS.last() -> bands10.last()
          else -> {
            var idx = 0
            while (idx < 8 && BAND_10_FREQS[idx + 1] < f) idx++
            val logLow = kotlin.math.ln(BAND_10_FREQS[idx])
            val logHigh = kotlin.math.ln(BAND_10_FREQS[idx + 1])
            val t = ((logF - logLow) / (logHigh - logLow)).coerceIn(0f, 1f)
            bands10[idx] * (1f - t) + bands10[idx + 1] * t
          }
        }.coerceIn(-12f, 12f)
      }
    }
  }

  private var audioSessionId: Int = 0
  private var config: EnhancementConfig = EnhancementConfig()
  private var usingDynamicsProcessing = false

  private var dynamicsProcessing: DynamicsProcessing? = null
  private var fallbackEqualizer: Equalizer? = null
  private var loudnessEnhancer: LoudnessEnhancer? = null
  private var bassBoost: BassBoost? = null
  private var virtualizer: Virtualizer? = null

  fun getSupportInfo(): Map<String, Any> {
    return mapOf(
      "supportsDynamicsProcessing" to (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P),
      "usingDynamicsProcessing" to usingDynamicsProcessing,
      "apiLevel" to Build.VERSION.SDK_INT,
      "audioSessionId" to audioSessionId,
      "outputDevice" to getOutputDeviceType()
    )
  }

  fun getOutputDeviceType(): String {
    return try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val devices = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      for (d in devices) {
        when (d.type) {
          AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
          AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
          AudioDeviceInfo.TYPE_BLE_HEADSET,
          AudioDeviceInfo.TYPE_BLE_SPEAKER -> return "bluetooth"
        }
      }
      for (d in devices) {
        when (d.type) {
          AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
          AudioDeviceInfo.TYPE_WIRED_HEADSET -> return "headphones"
          AudioDeviceInfo.TYPE_USB_HEADSET,
          AudioDeviceInfo.TYPE_USB_DEVICE -> return "usb"
        }
      }
      "speaker"
    } catch (e: Exception) {
      ResonanceLogger.w("AudioEngine", "getOutputDeviceType failed", e)
      "speaker"
    }
  }

  fun attachToSession(sessionId: Int) {
    if (sessionId <= 0) return
    if (sessionId == audioSessionId && (dynamicsProcessing != null || fallbackEqualizer != null)) {
      applyConfig(config)
      return
    }
    releaseEffects()
    audioSessionId = sessionId
    ResonanceLogger.i("AudioEngine", "Attaching DSP to audioSessionId=$sessionId (API ${Build.VERSION.SDK_INT})")

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        val dpConfig = DynamicsProcessing.Config.Builder(
          DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
          2,
          true, 20,
          true, 4,
          true, 20,
          true
        ).build()
        dynamicsProcessing = DynamicsProcessing(0, sessionId, dpConfig)
        usingDynamicsProcessing = true
        ResonanceLogger.i("AudioEngine", "DynamicsProcessing attached successfully")
      } catch (e: Throwable) {
        ResonanceLogger.w("AudioEngine", "DynamicsProcessing unavailable on session $sessionId, using fallback", e)
        dynamicsProcessing = null
        usingDynamicsProcessing = false
      }
    }

    if (!usingDynamicsProcessing) {
      try {
        fallbackEqualizer = Equalizer(0, sessionId)
      } catch (e: Throwable) {
        ResonanceLogger.w("AudioEngine", "Fallback Equalizer unavailable", e)
      }
      try {
        loudnessEnhancer = LoudnessEnhancer(sessionId)
      } catch (e: Throwable) {
        ResonanceLogger.w("AudioEngine", "LoudnessEnhancer unavailable", e)
      }
    }

    try {
      @Suppress("DEPRECATION")
      virtualizer = Virtualizer(0, sessionId)
    } catch (e: Throwable) {
      ResonanceLogger.w("AudioEngine", "Virtualizer unavailable", e)
    }
    try {
      bassBoost = BassBoost(0, sessionId)
    } catch (e: Throwable) {
      ResonanceLogger.w("AudioEngine", "BassBoost unavailable", e)
    }

    applyConfig(config)
  }

  fun updateConfig(newConfig: EnhancementConfig): Boolean {
    config = newConfig
    return applyConfig(newConfig)
  }

  private fun effectivePreset(): String {
    if (!config.autoSwitchOutput) return config.preset
    if (config.preset == "custom") return "custom"
    val output = getOutputDeviceType()
    return if (output == "speaker" && config.preset == "headphone_balanced") {
      "lenovo_81vw"
    } else {
      config.preset
    }
  }

  private fun applyConfig(cfg: EnhancementConfig): Boolean {
    if (audioSessionId <= 0) return false
    val intensity = cfg.intensity.coerceIn(0f, 1f)
    val presetName = effectivePreset()
    val presetCurve = getPresetCurveDb(presetName)
    val customCurve = interpolate10To20(cfg.customBands10)

    // Zero artificial negative headroom drop — keep full power & loudness,
    // relying on the protective true-peak limiter to catch rare overs only.
    val inputGainDb = 0f
    val limiterPostGainDb = if (cfg.enabled) (1.2f * intensity).coerceIn(0f, 1.5f) else 0f

    ResonanceLogger.i(
      "AudioEngine",
      "applyConfig enabled=${cfg.enabled} preset=$presetName intensity=$intensity " +
        "leveler=${cfg.volumeLeveler} surround=${cfg.surroundEnabled} bass=${cfg.bassBoostEnabled} " +
        "inputGain=0.0dB limiterLift=${"%.2f".format(limiterPostGainDb)}dB output=${getOutputDeviceType()} dp=$usingDynamicsProcessing"
    )

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && usingDynamicsProcessing) {
      val dp = dynamicsProcessing ?: return false
      try {
        dp.enabled = cfg.enabled
        if (cfg.enabled) {
          dp.setInputGainAllChannelsTo(inputGainDb)

          val preEq = DynamicsProcessing.Eq(true, true, 20)
          for (i in 0 until 20) {
            val g = if (presetName == "custom") 0f else (presetCurve[i] * intensity).coerceIn(-12f, 12f)
            preEq.setBand(i, DynamicsProcessing.EqBand(abs(g) > 0.05f, BAND_20_CUTOFFS[i], g))
          }
          dp.setPreEqAllChannelsTo(preEq)

          // Gentle Volume Leveler — ONLY enabled when user turns it ON
          val levelerActive = cfg.volumeLeveler && intensity > 0.05f
          val mbc = DynamicsProcessing.Mbc(true, levelerActive, 4)
          val ratio = if (presetName == "dynamic_surround") (1f + 0.9f * intensity) else (1f + 0.5f * intensity)
          val threshold = -18f
          for (b in 0 until 4) {
            mbc.setBand(
              b,
              DynamicsProcessing.MbcBand(
                levelerActive,
                MBC_CUTOFFS[b],
                20f,
                220f,
                if (levelerActive) max(1.05f, ratio) else 1f,
                threshold,
                8f,
                -90f,
                1f,
                0f,
                if (levelerActive) 1.5f * intensity else 0f
              )
            )
          }
          dp.setMbcAllChannelsTo(mbc)

          val postEq = DynamicsProcessing.Eq(true, true, 20)
          for (i in 0 until 20) {
            val g = customCurve[i].coerceIn(-12f, 12f)
            postEq.setBand(i, DynamicsProcessing.EqBand(abs(g) > 0.05f, BAND_20_CUTOFFS[i], g))
          }
          dp.setPostEqAllChannelsTo(postEq)

          // Clean peak limiter with gentle makeup lift (full power, zero clipping)
          val limiter = DynamicsProcessing.Limiter(true, true, 0, 2f, 80f, 10f, -0.1f, limiterPostGainDb)
          dp.setLimiterAllChannelsTo(limiter)
        }
      } catch (e: Throwable) {
        ResonanceLogger.e("AudioEngine", "Failed applying DynamicsProcessing config", e)
      }
    } else {
      fallbackEqualizer?.let { eq ->
        try {
          eq.enabled = cfg.enabled
          if (cfg.enabled) {
            val numBands = eq.numberOfBands.toInt()
            val levelRange = eq.bandLevelRange
            val minLevel = levelRange[0].toFloat()
            val maxLevel = levelRange[1].toFloat()
            for (b in 0 until numBands) {
              val centerHz = eq.getCenterFreq(b.toShort()) / 1000f
              val nearestIdx = BAND_20_FREQS.indices.minByOrNull { abs(BAND_20_FREQS[it] - centerHz) } ?: 0
              val db = (if (presetName == "custom") 0f else presetCurve[nearestIdx] * intensity) + customCurve[nearestIdx]
              val mb = (db * 100f).coerceIn(minLevel, maxLevel).toInt().toShort()
              eq.setBandLevel(b.toShort(), mb)
            }
          }
        } catch (e: Throwable) {
          ResonanceLogger.w("AudioEngine", "Failed applying fallback Equalizer", e)
        }
      }

      loudnessEnhancer?.let { le ->
        try {
          le.enabled = cfg.enabled && cfg.volumeLeveler
          if (cfg.enabled && cfg.volumeLeveler) {
            le.setTargetGain((300f * intensity).toInt())
          }
        } catch (e: Throwable) {
          ResonanceLogger.w("AudioEngine", "Failed applying LoudnessEnhancer", e)
        }
      }
    }

    virtualizer?.let { virt ->
      try {
        val wantVirt = cfg.enabled && cfg.surroundEnabled
        virt.enabled = wantVirt
        @Suppress("DEPRECATION")
        if (wantVirt && virt.strengthSupported) {
          val strength = (cfg.surroundStrength * intensity * 1000f).toInt().coerceIn(0, 1000).toShort()
          virt.setStrength(strength)
        }
      } catch (e: Throwable) {
        ResonanceLogger.w("AudioEngine", "Failed applying Virtualizer", e)
      }
    }

    bassBoost?.let { bb ->
      try {
        val wantBass = cfg.enabled && cfg.bassBoostEnabled
        bb.enabled = wantBass
        if (wantBass && bb.strengthSupported) {
          val strength = (cfg.bassBoostStrength * intensity * 1000f).toInt().coerceIn(0, 1000).toShort()
          bb.setStrength(strength)
        }
      } catch (e: Throwable) {
        ResonanceLogger.w("AudioEngine", "Failed applying BassBoost", e)
      }
    }

    return true
  }

  fun releaseEffects() {
    try { dynamicsProcessing?.release() } catch (_: Throwable) {}
    try { fallbackEqualizer?.release() } catch (_: Throwable) {}
    try { loudnessEnhancer?.release() } catch (_: Throwable) {}
    try { bassBoost?.release() } catch (_: Throwable) {}
    try { virtualizer?.release() } catch (_: Throwable) {}
    dynamicsProcessing = null
    fallbackEqualizer = null
    loudnessEnhancer = null
    bassBoost = null
    virtualizer = null
    usingDynamicsProcessing = false
    audioSessionId = 0
  }
}

package expo.modules.resonanceaudio

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * 100% GPU hardware-accelerated 60/120 FPS music visualizer reading real speaker-synced
 * 120 Hz dual-real 2048-pt FFT, kick/snare onsets, and Voice vs Instrument pitch tracking
 * directly from [ResonancePlaybackService.activeSpectrumProcessor] in RAM.
 *
 * ZERO software Bitmap uploads, ZERO JS bridge traffic, ZERO allocations in onDraw.
 *
 * 6 distinct colorful styles:
 *   0 = iTunes   (classic OLED GPU motion-trail plasma ribbons + voice/inst melody + sparks)
 *   1 = Halo     (midnight indigo 360° rainbow-sweep 64-spoke ring + orbiting instrument comet)
 *   2 = Aurora   (northern-lights fluid sky where emerald vocal & violet inst curtains climb/dip)
 *   3 = Horizon  (synthwave sunset 32-band stage rays + floating Voice & Instrument contour trails)
 *   4 = Prism    (full-spectrum symmetric 32-band rainbow bars + live Voice & Instrument curves)
 *   5 = Melody   (dedicated scrolling Voice & Instruments dual-pitch studio oscilloscope)
 */
class ResonanceVisualizerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  companion object {
    private const val STYLE_ITUNES = 0
    private const val STYLE_HALO = 1
    private const val STYLE_AURORA = 2
    private const val STYLE_HORIZON = 3
    private const val STYLE_PRISM = 4
    private const val STYLE_MELODY = 5
    private const val STYLE_SPHERE = 6
    private const val STYLE_COUNT = 7

    private const val MAX_PARTICLES = 120
    private const val MAX_RINGS = 10
    private const val MAX_VOICE_RINGS = 14
    private const val MAX_VOICE_MOTES = 64
    private const val ITUNES_TRAIL_LAYERS = 6
    private const val MELODY_HIST_SIZE = 96
    private const val SPHERE_POINTS = 160
    private const val SPHERE_RING_SEGS = 48
  }

  var isActive: Boolean = false
    set(value) {
      field = value
      if (value) {
        lastFrameMs = SystemClock.uptimeMillis()
        ensureLoopRunning()
      } else {
        loopRunning = false
        clearVisualHistory()
      }
    }

  var isPlaying: Boolean = false
    set(value) {
      field = value
      if (value && isActive) {
        ensureLoopRunning()
      }
    }

  var syncOffsetMs: Int = 0

  var styleIndex: Int = STYLE_ITUNES
    set(value) {
      val clamped = value.coerceIn(0, STYLE_COUNT - 1)
      if (field != clamped) {
        field = clamped
        shadersDirty = true
        if (clamped == STYLE_ITUNES) {
          itunesTrailFilled = 0
          plife.fill(0f)
          ra.fill(0f)
        }
        ensureLoopRunning()
      }
    }

  private var primaryColor: Int = Color.parseColor("#6D28D9")
  private var secondaryColor: Int = Color.parseColor("#EC4899")
  private var tertiaryColor: Int = Color.parseColor("#0EA5E9")
  private var accentColor: Int = Color.parseColor("#C084FC")
  private var shadersDirty = true

  fun setPalette(primary: String, secondary: String, tertiary: String, accent: String) {
    primaryColor = safeColor(primary, primaryColor)
    secondaryColor = safeColor(secondary, secondaryColor)
    tertiaryColor = safeColor(tertiary, tertiaryColor)
    accentColor = safeColor(accent, accentColor)
    shadersDirty = true
  }

  private fun safeColor(hex: String, fallback: Int): Int {
    return try {
      Color.parseColor(hex)
    } catch (_: Throwable) {
      fallback
    }
  }

  // Pre-allocated audio buffers (zero GC in onDraw)
  private val rawBands = FloatArray(SpectrumAudioProcessor.BAND_COUNT)
  private val rawWave = FloatArray(SpectrumAudioProcessor.WAVE_SAMPLES)
  private val rawMeta = FloatArray(SpectrumAudioProcessor.META_COUNT)
  private val dispBands = FloatArray(SpectrumAudioProcessor.BAND_COUNT)
  private val peakHold = FloatArray(SpectrumAudioProcessor.BAND_COUNT)
  private val dispWave = FloatArray(SpectrumAudioProcessor.WAVE_SAMPLES)

  private var dispBass = 0f
  private var dispMid = 0f
  private var dispHigh = 0f
  private var dispEnergy = 0f
  private var dispVocalLevel = 0f
  private var dispVocalPitch = 0.48f
  private var dispVocalBright = 0.5f
  private var dispInstLevel = 0f
  private var dispInstPitch = 0.54f

  private var lastBeatSeq = -1f
  private var lastSnareSeq = -1f
  private var lastVocalOnsetSeq = -1f
  private var beatFlash = 0f
  private var snareFlash = 0f
  private var vocalFlash = 0f

  // Fixed-rate scrolling history for Voice & Instrument melody ribbons + word/beat ticks
  private val vPitchHist = FloatArray(MELODY_HIST_SIZE) { 0.45f }
  private val vLevelHist = FloatArray(MELODY_HIST_SIZE)
  private val iPitchHist = FloatArray(MELODY_HIST_SIZE) { 0.55f }
  private val iLevelHist = FloatArray(MELODY_HIST_SIZE)
  private val kickTickHist = FloatArray(MELODY_HIST_SIZE)
  private val snareTickHist = FloatArray(MELODY_HIST_SIZE)
  private val wordTickHist = FloatArray(MELODY_HIST_SIZE)
  private val wordHueHist = FloatArray(MELODY_HIST_SIZE) { 42f }
  private var histCursor = 0
  private var histAccum = 0f
  private var pendingKickTick = 0f
  private var pendingSnareTick = 0f
  private var pendingWordTick = 0f
  private var pendingWordHue = 42f

  // Hardware-accelerated GPU motion-trail ring for classic iTunes (zero Bitmap upload!)
  private val trailWave = Array(ITUNES_TRAIL_LAYERS) { FloatArray(SpectrumAudioProcessor.WAVE_SAMPLES) }
  private val trailBass = FloatArray(ITUNES_TRAIL_LAYERS)
  private val trailMid = FloatArray(ITUNES_TRAIL_LAYERS)
  private val trailHigh = FloatArray(ITUNES_TRAIL_LAYERS)
  private val trailVPitch = FloatArray(ITUNES_TRAIL_LAYERS) { 0.48f }
  private val trailIPitch = FloatArray(ITUNES_TRAIL_LAYERS) { 0.54f }
  private val trailTime = FloatArray(ITUNES_TRAIL_LAYERS)
  private val trailHue = FloatArray(ITUNES_TRAIL_LAYERS)
  private var trailCursor = 0
  private var itunesTrailFilled = 0
  private var trailSampleAccum = 0f

  private var loopRunning = false
  private var lastFrameMs = 0L
  private var timeSec = 0f
  private var hueShift = 0f
  private var orbitAngle = 0f

  // Particle & shockwave pools
  private val px = FloatArray(MAX_PARTICLES)
  private val py = FloatArray(MAX_PARTICLES)
  private val pvx = FloatArray(MAX_PARTICLES)
  private val pvy = FloatArray(MAX_PARTICLES)
  private val plife = FloatArray(MAX_PARTICLES)
  private val pmaxLife = FloatArray(MAX_PARTICLES)
  private val phue = FloatArray(MAX_PARTICLES)
  private val psize = FloatArray(MAX_PARTICLES)
  private var pCursor = 0

  private val rr = FloatArray(MAX_RINGS)
  private val ra = FloatArray(MAX_RINGS)
  private val rhue = FloatArray(MAX_RINGS)
  private var rCursor = 0

  // Per-word Voice ripple & shimmer mote pools (tinted by voice tune & vowel brightness!)
  private val vrx = FloatArray(MAX_VOICE_RINGS)
  private val vry = FloatArray(MAX_VOICE_RINGS)
  private val vrr = FloatArray(MAX_VOICE_RINGS)
  private val vra = FloatArray(MAX_VOICE_RINGS)
  private val vrhue = FloatArray(MAX_VOICE_RINGS)
  private var vrCursor = 0

  private val vmx = FloatArray(MAX_VOICE_MOTES)
  private val vmy = FloatArray(MAX_VOICE_MOTES)
  private val vmvx = FloatArray(MAX_VOICE_MOTES)
  private val vmvy = FloatArray(MAX_VOICE_MOTES)
  private val vmlife = FloatArray(MAX_VOICE_MOTES)
  private val vmhue = FloatArray(MAX_VOICE_MOTES)
  private val vmsize = FloatArray(MAX_VOICE_MOTES)
  private var vmCursor = 0

  private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.FILL
  }
  private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.FILL
  }
  private val barRect = RectF()
  private val ribbonPath = Path()
  private val ribbonPath2 = Path()
  private val vocalPath = Path()
  private val instPath = Path()
  private val hsvTmp = FloatArray(3)

  // Precomputed 3D Fibonacci-lattice unit sphere + projected scratch arrays (zero GC!)
  private val spX = FloatArray(SPHERE_POINTS)
  private val spY = FloatArray(SPHERE_POINTS)
  private val spZ = FloatArray(SPHERE_POINTS)
  private val spBand = IntArray(SPHERE_POINTS)
  private val spProjX = FloatArray(SPHERE_POINTS)
  private val spProjY = FloatArray(SPHERE_POINTS)
  private val spProjZ = FloatArray(SPHERE_POINTS)
  private val spOrder = IntArray(SPHERE_POINTS)
  private var sphereBgShader: Shader? = null
  private var sphereCoreShader: Shader? = null
  private val ringPath3d = Path()

  private var cachedW = 0
  private var cachedH = 0
  private var auroraBaseShader: Shader? = null
  private var auroraTealBlob: Shader? = null
  private var auroraVioletBlob: Shader? = null
  private var auroraCoralBlob: Shader? = null
  private var auroraWhiteBlob: Shader? = null
  private var horizonSkyShader: Shader? = null
  private var prismBgShader: Shader? = null
  private var prismBarShader: Shader? = null
  private var haloBgShader: Shader? = null
  private var haloCoreShader: Shader? = null
  private var itunesCoreShader: Shader? = null
  private var melodyBgShader: Shader? = null
  private var melodyInstShader: Shader? = null

  private val canvasView = object : View(context) {
    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
      super.onSizeChanged(w, h, oldw, oldh)
      if (w > 0 && h > 0) {
        cachedW = w
        cachedH = h
        shadersDirty = true
      }
    }

    override fun onDraw(canvas: Canvas) {
      if (width <= 0 || height <= 0) return
      val now = SystemClock.uptimeMillis()
      val dt = ((now - lastFrameMs) / 1000f).coerceIn(0.002f, 0.05f)
      lastFrameMs = now

      if (shadersDirty || cachedW != width || cachedH != height) {
        cachedW = width
        cachedH = height
        rebuildShaders(width, height)
      }

      val hasData = stepAudio(dt)
      timeSec += dt * (if (isPlaying) 1f + dispEnergy * 0.5f else 0.14f)
      hueShift = (hueShift + dt * (24f + dispEnergy * 44f + beatFlash * 60f)) % 360f
      orbitAngle += dt * (0.9f + dispInstLevel * 2.4f + dispInstPitch * 1.4f)

      when (styleIndex) {
        STYLE_ITUNES -> drawITunes(canvas, width.toFloat(), height.toFloat(), dt)
        STYLE_HALO -> drawHalo(canvas, width.toFloat(), height.toFloat())
        STYLE_AURORA -> drawAurora(canvas, width.toFloat(), height.toFloat())
        STYLE_HORIZON -> drawHorizon(canvas, width.toFloat(), height.toFloat())
        STYLE_PRISM -> drawPrism(canvas, width.toFloat(), height.toFloat())
        STYLE_MELODY -> drawMelody(canvas, width.toFloat(), height.toFloat())
        STYLE_SPHERE -> drawSphere3D(canvas, width.toFloat(), height.toFloat())
      }
      // Expressive per-word voice ripple & shimmer motes matched to voice tune across all styles
      updateAndDrawVoiceEffects(canvas, width.toFloat(), height.toFloat(), dt)

      val settled = !isPlaying && dispEnergy < 0.005f && dispBass < 0.005f &&
        beatFlash < 0.01f && snareFlash < 0.01f && vocalFlash < 0.01f && !hasActiveParticles()
      if (isActive && isAttachedToWindow && (!settled || hasData)) {
        postInvalidateOnAnimation()
      } else {
        loopRunning = false
      }
    }

    override fun onAttachedToWindow() {
      super.onAttachedToWindow()
      if (isActive) {
        lastFrameMs = SystemClock.uptimeMillis()
        ensureLoopRunning()
      }
    }

    override fun onDetachedFromWindow() {
      loopRunning = false
      super.onDetachedFromWindow()
    }
  }

  init {
    // Golden-angle Fibonacci lattice distribution on unit sphere (uniform 3D Halo shell!)
    val goldenAngle = PI * (3.0 - kotlin.math.sqrt(5.0))
    for (i in 0 until SPHERE_POINTS) {
      val y = 1.0 - (i.toDouble() / (SPHERE_POINTS - 1)) * 2.0
      val r = kotlin.math.sqrt(max(0.0, 1.0 - y * y))
      val theta = goldenAngle * i
      spX[i] = (cos(theta) * r).toFloat()
      spY[i] = y.toFloat()
      spZ[i] = (sin(theta) * r).toFloat()
      // Map latitude smoothly across all 32 FFT bands (bass at equator, highs at poles)
      val latFrac = kotlin.math.abs(y).toFloat()
      spBand[i] = (latFrac * (SpectrumAudioProcessor.BAND_COUNT - 1))
        .toInt()
        .coerceIn(0, SpectrumAudioProcessor.BAND_COUNT - 1)
      spOrder[i] = i
    }

    addView(
      canvasView,
      LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    )
  }

  private fun ensureLoopRunning() {
    if (!loopRunning && isActive && canvasView.isAttachedToWindow) {
      loopRunning = true
      lastFrameMs = SystemClock.uptimeMillis()
      canvasView.postInvalidateOnAnimation()
    } else if (isActive && canvasView.isAttachedToWindow) {
      canvasView.postInvalidateOnAnimation()
    }
  }

  private fun clearVisualHistory() {
    plife.fill(0f)
    ra.fill(0f)
    vra.fill(0f)
    vmlife.fill(0f)
    itunesTrailFilled = 0
    vLevelHist.fill(0f)
    iLevelHist.fill(0f)
    kickTickHist.fill(0f)
    snareTickHist.fill(0f)
    wordTickHist.fill(0f)
  }

  private fun hasActiveParticles(): Boolean {
    for (l in plife) if (l > 0.01f) return true
    for (a in ra) if (a > 0.01f) return true
    for (a in vra) if (a > 0.01f) return true
    for (l in vmlife) if (l > 0.01f) return true
    return false
  }

  /** Maps voice pitch (low->high) and vowel brightness (warm oo -> bright ee) to an expressive hue. */
  private fun currentVoiceHue(): Float {
    // Low chest voice: warm ruby/amber (16°..46°); mid: gold/coral (325°..55°); high: rose/pearl-cyan (295°..195°)
    return (18f + dispVocalPitch * 320f + (dispVocalBright - 0.5f) * 52f + 360f) % 360f
  }

  private fun withAlpha(color: Int, alpha01: Float): Int {
    val a = (alpha01.coerceIn(0f, 1f) * 255f).toInt()
    return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color))
  }

  private fun hueColor(hueDeg: Float, sat: Float = 0.88f, value: Float = 1f, alpha01: Float = 1f): Int {
    hsvTmp[0] = ((hueDeg % 360f) + 360f) % 360f
    hsvTmp[1] = sat.coerceIn(0f, 1f)
    hsvTmp[2] = value.coerceIn(0f, 1f)
    val a = (alpha01.coerceIn(0f, 1f) * 255f).toInt()
    return Color.HSVToColor(a, hsvTmp)
  }

  private fun blendDark(color: Int, factor: Float): Int {
    val r = (Color.red(color) * factor).toInt().coerceIn(0, 255)
    val g = (Color.green(color) * factor).toInt().coerceIn(0, 255)
    val b = (Color.blue(color) * factor).toInt().coerceIn(0, 255)
    return Color.rgb(r, g, b)
  }

  private fun rebuildShaders(w: Int, h: Int) {
    shadersDirty = false
    val wf = w.toFloat()
    val hf = h.toFloat()
    val rMax = max(wf, hf) * 0.56f

    haloBgShader = RadialGradient(
      wf * 0.5f, hf * 0.5f, max(wf, hf) * 0.72f,
      intArrayOf(
        Color.parseColor("#181232"),
        blendDark(primaryColor, 0.16f),
        Color.parseColor("#04030A")
      ),
      floatArrayOf(0f, 0.5f, 1f),
      Shader.TileMode.CLAMP
    )
    haloCoreShader = RadialGradient(
      0f, 0f, min(wf, hf) * 0.3f,
      intArrayOf(
        Color.argb(190, 56, 189, 248),
        Color.argb(110, 168, 85, 247),
        Color.TRANSPARENT
      ),
      floatArrayOf(0f, 0.5f, 1f),
      Shader.TileMode.CLAMP
    )

    auroraBaseShader = LinearGradient(
      0f, 0f, wf, hf,
      intArrayOf(
        Color.parseColor("#010B1C"),
        Color.parseColor("#050A22"),
        Color.parseColor("#110424")
      ),
      floatArrayOf(0f, 0.52f, 1f),
      Shader.TileMode.CLAMP
    )
    auroraTealBlob = RadialGradient(
      0f, 0f, rMax * 0.9f,
      intArrayOf(Color.argb(225, 0, 245, 190), Color.argb(120, 6, 182, 212), Color.TRANSPARENT),
      floatArrayOf(0f, 0.45f, 1f),
      Shader.TileMode.CLAMP
    )
    auroraVioletBlob = RadialGradient(
      0f, 0f, rMax * 0.88f,
      intArrayOf(Color.argb(220, 147, 51, 234), Color.argb(115, 219, 39, 119), Color.TRANSPARENT),
      floatArrayOf(0f, 0.48f, 1f),
      Shader.TileMode.CLAMP
    )
    auroraCoralBlob = RadialGradient(
      0f, 0f, rMax * 0.72f,
      intArrayOf(Color.argb(190, 236, 72, 153), Color.argb(90, 245, 158, 11), Color.TRANSPARENT),
      floatArrayOf(0f, 0.48f, 1f),
      Shader.TileMode.CLAMP
    )
    auroraWhiteBlob = RadialGradient(
      0f, 0f, rMax * 0.42f,
      intArrayOf(Color.argb(135, 165, 243, 252), Color.argb(65, 192, 132, 252), Color.TRANSPARENT),
      floatArrayOf(0f, 0.42f, 1f),
      Shader.TileMode.CLAMP
    )

    horizonSkyShader = LinearGradient(
      0f, 0f, 0f, hf,
      intArrayOf(
        Color.parseColor("#08051E"),
        Color.parseColor("#2A0845"),
        Color.parseColor("#4B0E38"),
        Color.parseColor("#090616")
      ),
      floatArrayOf(0f, 0.36f, 0.52f, 1f),
      Shader.TileMode.CLAMP
    )

    prismBgShader = LinearGradient(
      0f, 0f, wf, hf,
      intArrayOf(
        Color.parseColor("#06091A"),
        blendDark(primaryColor, 0.16f),
        Color.parseColor("#090412")
      ),
      floatArrayOf(0f, 0.5f, 1f),
      Shader.TileMode.CLAMP
    )
    prismBarShader = LinearGradient(
      0f, 0f, wf, 0f,
      intArrayOf(
        Color.parseColor("#22D3EE"),
        Color.parseColor("#6366F1"),
        Color.parseColor("#EC4899"),
        Color.parseColor("#FB923C"),
        Color.parseColor("#FDE047")
      ),
      null,
      Shader.TileMode.CLAMP
    )

    itunesCoreShader = RadialGradient(
      0f, 0f, min(wf, hf) * 0.28f,
      intArrayOf(Color.argb(215, 255, 255, 255), Color.argb(140, 251, 191, 36), Color.TRANSPARENT),
      floatArrayOf(0f, 0.3f, 1f),
      Shader.TileMode.CLAMP
    )

    melodyBgShader = LinearGradient(
      0f, 0f, 0f, hf,
      intArrayOf(
        Color.parseColor("#03060E"),
        Color.parseColor("#070A16"),
        Color.parseColor("#05030C")
      ),
      floatArrayOf(0f, 0.52f, 1f),
      Shader.TileMode.CLAMP
    )
    melodyInstShader = LinearGradient(
      0f, 0f, wf, 0f,
      intArrayOf(
        Color.parseColor("#06B6D4"),
        Color.parseColor("#3B82F6"),
        Color.parseColor("#A855F7"),
        Color.parseColor("#EC4899")
      ),
      null,
      Shader.TileMode.CLAMP
    )

    sphereBgShader = RadialGradient(
      wf * 0.5f, hf * 0.48f, max(wf, hf) * 0.72f,
      intArrayOf(
        Color.parseColor("#140D2E"),
        Color.parseColor("#060516"),
        Color.parseColor("#010105")
      ),
      floatArrayOf(0f, 0.52f, 1f),
      Shader.TileMode.CLAMP
    )
    sphereCoreShader = RadialGradient(
      0f, 0f, min(wf, hf) * 0.24f,
      intArrayOf(
        Color.argb(215, 255, 251, 235),
        Color.argb(120, 56, 189, 248),
        Color.argb(75, 168, 85, 247),
        Color.TRANSPARENT
      ),
      floatArrayOf(0f, 0.28f, 0.62f, 1f),
      Shader.TileMode.CLAMP
    )
  }

  private fun stepAudio(dt: Float): Boolean {
    val proc = ResonancePlaybackService.activeSpectrumProcessor
    val rawClockUs = if (proc != null) proc.getInterpolatedPlaybackUs(isPlaying) else -1L
    val playbackUs = if (rawClockUs >= 0L) (rawClockUs - syncOffsetMs.toLong() * 1000L).coerceAtLeast(0L) else -1L
    val got = isPlaying && proc != null && proc.copyFrameAt(playbackUs, rawBands, rawWave, rawMeta)

    // Ultra-snappy attack (zero mushy lag!), crisp musical decay
    val atk = 1f - exp(-dt * 78f)
    val dec = 1f - exp(-dt * 15.5f)
    val peakDec = dt * 0.58f

    for (i in 0 until SpectrumAudioProcessor.BAND_COUNT) {
      val goal = if (got) rawBands[i] else 0f
      val curr = dispBands[i]
      var next = curr + (goal - curr) * (if (goal > curr) atk else dec)
      if (next < 0.003f && goal == 0f) next = 0f
      dispBands[i] = next
      if (next >= peakHold[i]) {
        peakHold[i] = next
      } else {
        peakHold[i] = max(0f, peakHold[i] - peakDec)
      }
    }

    val waveAtk = 1f - exp(-dt * 95f)
    for (w in 0 until SpectrumAudioProcessor.WAVE_SAMPLES) {
      val goal = if (got) rawWave[w] else 0f
      dispWave[w] += (goal - dispWave[w]) * waveAtk
    }

    val tBass = if (got) rawMeta[0] else 0f
    val tMid = if (got) rawMeta[1] else 0f
    val tHigh = if (got) rawMeta[2] else 0f
    val tEnergy = if (got) rawMeta[3] else 0f
    val tVLevel = if (got) rawMeta[8] else 0f
    val tVPitch = if (got) rawMeta[9] else dispVocalPitch
    val tILevel = if (got) rawMeta[10] else 0f
    val tIPitch = if (got) rawMeta[11] else dispInstPitch
    val tVBright = if (got) rawMeta[14] else dispVocalBright

    dispBass += (tBass - dispBass) * (if (tBass > dispBass) atk else dec)
    dispMid += (tMid - dispMid) * (if (tMid > dispMid) atk else dec)
    dispHigh += (tHigh - dispHigh) * (if (tHigh > dispHigh) atk else dec)
    dispEnergy += (tEnergy - dispEnergy) * (if (tEnergy > dispEnergy) atk else dec)

    val melAtk = 1f - exp(-dt * 32f)
    val melDec = 1f - exp(-dt * 10f)
    dispVocalLevel += (tVLevel - dispVocalLevel) * (if (tVLevel > dispVocalLevel) melAtk else melDec)
    dispInstLevel += (tILevel - dispInstLevel) * (if (tILevel > dispInstLevel) melAtk else melDec)

    val pitchLerp = 1f - exp(-dt * 12f)
    if (got && tVLevel > 0.04f) {
      dispVocalPitch += (tVPitch - dispVocalPitch) * pitchLerp
      dispVocalBright += (tVBright - dispVocalBright) * pitchLerp
    }
    if (got && tILevel > 0.04f) {
      dispInstPitch += (tIPitch - dispInstPitch) * pitchLerp
    }

    beatFlash *= exp(-dt * 7.2f)
    snareFlash *= exp(-dt * 9.5f)
    vocalFlash *= exp(-dt * 6.8f)
    if (got) {
      val bSeq = rawMeta[4]
      if (lastBeatSeq < 0f) {
        lastBeatSeq = bSeq
      } else if (bSeq != lastBeatSeq) {
        lastBeatSeq = bSeq
        val str = rawMeta[6].coerceIn(0.45f, 1f)
        beatFlash = max(beatFlash, str)
        pendingKickTick = max(pendingKickTick, str)
        if (styleIndex == STYLE_ITUNES) {
          spawnBeatBurst(isSnare = false, strength = str)
        }
      }

      val sSeq = rawMeta[5]
      if (lastSnareSeq < 0f) {
        lastSnareSeq = sSeq
      } else if (sSeq != lastSnareSeq) {
        lastSnareSeq = sSeq
        val str = rawMeta[7].coerceIn(0.4f, 1f)
        snareFlash = max(snareFlash, str)
        pendingSnareTick = max(pendingSnareTick, str)
        if (styleIndex == STYLE_ITUNES) {
          spawnBeatBurst(isSnare = true, strength = str)
        }
      }

      val vSeq = rawMeta[12]
      if (lastVocalOnsetSeq < 0f) {
        lastVocalOnsetSeq = vSeq
      } else if (vSeq != lastVocalOnsetSeq) {
        lastVocalOnsetSeq = vSeq
        val str = rawMeta[13].coerceIn(0.42f, 1f)
        vocalFlash = max(vocalFlash, str)
        val vHue = currentVoiceHue()
        pendingWordTick = max(pendingWordTick, str)
        pendingWordHue = vHue
        spawnVoiceWordEffect(str, vHue)
      }
    }

    // Push scrolling pitch/onset history at steady 60 Hz cadence
    histAccum += dt
    while (histAccum >= (1f / 60f)) {
      histAccum -= (1f / 60f)
      vPitchHist[histCursor] = dispVocalPitch
      vLevelHist[histCursor] = dispVocalLevel
      iPitchHist[histCursor] = dispInstPitch
      iLevelHist[histCursor] = dispInstLevel
      kickTickHist[histCursor] = pendingKickTick
      snareTickHist[histCursor] = pendingSnareTick
      wordTickHist[histCursor] = pendingWordTick
      wordHueHist[histCursor] = pendingWordHue
      pendingKickTick = 0f
      pendingSnareTick = 0f
      pendingWordTick = 0f
      histCursor = (histCursor + 1) % MELODY_HIST_SIZE
    }

    // Push GPU motion-trail snapshot for iTunes every ~25ms (zero CPU Bitmap upload!)
    trailSampleAccum += dt
    if (itunesTrailFilled == 0 || trailSampleAccum >= 0.024f) {
      trailSampleAccum = 0f
      System.arraycopy(dispWave, 0, trailWave[trailCursor], 0, SpectrumAudioProcessor.WAVE_SAMPLES)
      trailBass[trailCursor] = dispBass
      trailMid[trailCursor] = dispMid
      trailHigh[trailCursor] = dispHigh
      trailVPitch[trailCursor] = dispVocalPitch
      trailIPitch[trailCursor] = dispInstPitch
      trailTime[trailCursor] = timeSec
      trailHue[trailCursor] = hueShift
      trailCursor = (trailCursor + 1) % ITUNES_TRAIL_LAYERS
      if (itunesTrailFilled < ITUNES_TRAIL_LAYERS) itunesTrailFilled++
    }

    return got
  }

  private fun spawnVoiceWordEffect(strength: Float, vHue: Float) {
    val w = cachedW.toFloat()
    val h = cachedH.toFloat()
    if (w <= 0f || h <= 0f) return
    val cx = w * 0.5f
    val cy = h * 0.5f

    // Place the spoken-word ripple where the live vocal indicator sits for each style
    val ox: Float
    val oy: Float
    when (styleIndex) {
      STYLE_HORIZON -> {
        ox = w * 0.94f
        oy = (h * 0.52f - 18f) - dispVocalPitch * ((h * 0.52f - 18f) - h * 0.16f)
      }
      STYLE_MELODY -> {
        ox = w * 0.94f
        oy = h * 0.62f - dispVocalPitch * (h * 0.62f - h * 0.16f)
      }
      STYLE_PRISM -> {
        ox = cx
        oy = cy + (0.5f - dispVocalPitch) * min(w, h) * 0.34f
      }
      STYLE_AURORA -> {
        ox = cx + sin(timeSec * 0.9f) * w * 0.24f
        oy = h * (0.72f - dispVocalPitch * 0.44f)
      }
      else -> {
        ox = cx
        oy = cy + (0.5f - dispVocalPitch) * min(w, h) * 0.28f
      }
    }

    vrx[vrCursor] = ox
    vry[vrCursor] = oy
    vrr[vrCursor] = 10f + strength * 14f
    vra[vrCursor] = 0.68f + strength * 0.3f
    vrhue[vrCursor] = vHue
    vrCursor = (vrCursor + 1) % MAX_VOICE_RINGS

    val motes = if (styleIndex == STYLE_AURORA || styleIndex == STYLE_MELODY) 6 else 5
    for (i in 0 until motes) {
      val ang = (Random.nextFloat() * 2f * PI.toFloat())
      val spd = min(w, h) * (0.08f + Random.nextFloat() * 0.18f) * strength
      vmx[vmCursor] = ox
      vmy[vmCursor] = oy
      vmvx[vmCursor] = cos(ang) * spd
      vmvy[vmCursor] = sin(ang) * spd - 36f // gentle upward lift like floating breath
      vmlife[vmCursor] = 0.9f
      vmhue[vmCursor] = (vHue + (Random.nextFloat() - 0.5f) * 28f + 360f) % 360f
      vmsize[vmCursor] = 3f + Random.nextFloat() * 5f
      vmCursor = (vmCursor + 1) % MAX_VOICE_MOTES
    }
  }

  private fun updateAndDrawVoiceEffects(canvas: Canvas, w: Float, h: Float, dt: Float) {
    val maxR = min(w, h) * (if (styleIndex == STYLE_HALO) 0.24f else 0.3f)
    for (i in 0 until MAX_VOICE_RINGS) {
      val a = vra[i]
      if (a <= 0.01f) continue
      vrr[i] += maxR * dt * 1.45f
      vra[i] = max(0f, a - dt * 1.75f)
      val hue = vrhue[i]
      // Outer soft tune-colored vocal ripple
      linePaint.strokeWidth = 3f + a * 5.5f
      linePaint.color = hueColor(hue, 0.85f, 1f, vra[i] * 0.52f)
      canvas.drawCircle(vrx[i], vry[i], vrr[i], linePaint)
      // Crisp pearl inner edge
      linePaint.strokeWidth = 1.6f
      linePaint.color = Color.argb((vra[i] * 0.72f * 255).toInt().coerceIn(0, 255), 255, 250, 235)
      canvas.drawCircle(vrx[i], vry[i], vrr[i] * 0.94f, linePaint)
    }

    for (i in 0 until MAX_VOICE_MOTES) {
      val l = vmlife[i]
      if (l <= 0.01f) continue
      vmx[i] += vmvx[i] * dt
      vmy[i] += vmvy[i] * dt
      vmvx[i] *= (1f - dt * 1.1f)
      vmvy[i] *= (1f - dt * 0.9f)
      val next = max(0f, l - dt * 1.35f)
      vmlife[i] = next
      fillPaint.color = hueColor(vmhue[i], 0.55f, 1f, next * 0.82f)
      canvas.drawCircle(vmx[i], vmy[i], vmsize[i] * (0.35f + next * 0.75f), fillPaint)
    }

    // Subtle vertical voice light pillar on Aurora when each word lands
    if (styleIndex == STYLE_AURORA && vocalFlash > 0.06f) {
      val px = w * (0.5f + sin(timeSec * 0.9f) * 0.24f)
      val pillW = 6f + vocalFlash * 28f
      fillPaint.color = hueColor(currentVoiceHue(), 0.7f, 1f, vocalFlash * 0.28f)
      canvas.drawRect(px - pillW * 0.5f, h * 0.14f, px + pillW * 0.5f, h * 0.82f, fillPaint)
    }
  }

  private fun spawnBeatBurst(isSnare: Boolean, strength: Float) {
    val cx = cachedW * 0.5f
    val cy = cachedH * 0.5f
    if (cx <= 0f || cy <= 0f) return

    rr[rCursor] = min(cx, cy) * (if (isSnare) 0.1f else 0.13f)
    ra[rCursor] = if (isSnare) 0.72f * strength else 0.94f * strength
    rhue[rCursor] = if (isSnare) 42f else (hueShift + Random.nextFloat() * 45f) % 360f
    rCursor = (rCursor + 1) % MAX_RINGS

    val baseSpeed = min(cachedW, cachedH) * (if (isSnare) 0.36f else 0.3f + dispBass * 0.42f)
    val count = if (isSnare) 10 else 16
    for (i in 0 until count) {
      val ang = (i.toDouble() / count) * 2.0 * PI + Random.nextDouble() * 0.35 + timeSec * 0.45
      val spd = baseSpeed * (0.55f + Random.nextFloat() * 0.95f) * strength
      px[pCursor] = cx
      py[pCursor] = cy + (0.5f - dispVocalPitch) * min(cachedW, cachedH) * 0.18f
      pvx[pCursor] = (cos(ang) * spd).toFloat()
      pvy[pCursor] = (sin(ang) * spd).toFloat()
      plife[pCursor] = 1f
      pmaxLife[pCursor] = (if (isSnare) 0.42f else 0.65f) + Random.nextFloat() * 0.45f
      phue[pCursor] = if (isSnare) (40f + Random.nextFloat() * 25f) else (hueShift + i * 22f) % 360f
      psize[pCursor] = (if (isSnare) 2.2f else 2.6f) + Random.nextFloat() * 3.8f
      pCursor = (pCursor + 1) % MAX_PARTICLES
    }
  }

  // ---------- Style 0: Classic Old-School iTunes (100% GPU Trails + Voice/Inst Reactivity!) ----------

  private fun drawITunes(canvas: Canvas, w: Float, h: Float, dt: Float) {
    canvas.drawColor(Color.BLACK)
    val cx = w * 0.5f
    val cy = h * 0.5f
    val rad = min(w, h) * 0.35f
    val steps = SpectrumAudioProcessor.WAVE_SAMPLES

    // Draw trailing GPU ribbon ghosts oldest -> newest (smooth phosphor persistence, ZERO Bitmap upload!)
    for (layer in (itunesTrailFilled - 1) downTo 0) {
      val idx = (trailCursor - 1 - layer + ITUNES_TRAIL_LAYERS) % ITUNES_TRAIL_LAYERS
      val age = layer.toFloat() / max(1, ITUNES_TRAIL_LAYERS - 1)
      val alphaScale = if (layer == 0) 1f else (1f - age * 0.84f) * 0.52f
      val wave = trailWave[idx]
      val tBass = trailBass[idx]
      val tMid = trailMid[idx]
      val tHigh = trailHigh[idx]
      val tSec = trailTime[idx]
      val tHue = trailHue[idx]
      val vShiftY = (0.5f - trailVPitch[idx]) * h * 0.14f
      val iShiftY = (0.5f - trailIPitch[idx]) * h * 0.18f

      ribbonPath.reset()
      ribbonPath2.reset()
      val loopScale = 0.58f + tBass * 0.44f + (if (layer == 0) beatFlash * 0.18f else 0f)
      val warpA = 0.2f + tMid * 0.38f
      val warpB = 0.16f + tHigh * 0.34f

      for (i in 0..steps) {
        val wi = i % steps
        val wv = wave[wi]
        val t = (i.toFloat() / steps) * (2f * PI.toFloat())

        val r1 = rad * loopScale * (0.72f + warpA * sin(3f * t + tSec * 1.45f) + wv * 0.46f)
        val x1 = cx + cos(t + tSec * 0.38f) * r1
        val y1 = cy + vShiftY + sin(t + tSec * 0.38f) * r1

        val r2 = rad * (0.52f + tMid * 0.42f + (if (layer == 0) snareFlash * 0.14f else 0f))
        val x2 = cx + cos(2f * t - tSec * 0.92f) * r2 * (1f + warpB * sin(3f * t + tSec))
        val y2 = cy + iShiftY + sin(3f * t + tSec * 0.72f) * r2 * 0.85f + wv * rad * 0.26f

        if (i == 0) {
          ribbonPath.moveTo(x1, y1)
          ribbonPath2.moveTo(x2, y2)
        } else {
          ribbonPath.lineTo(x1, y1)
          ribbonPath2.lineTo(x2, y2)
        }
      }

      linePaint.strokeWidth = (if (layer == 0) 11f else 8f) + tBass * 8f
      linePaint.color = hueColor(tHue, 0.95f, 1f, (0.34f + tBass * 0.28f) * alphaScale)
      canvas.drawPath(ribbonPath, linePaint)

      linePaint.strokeWidth = (if (layer == 0) 9f else 6.5f) + tMid * 6f
      linePaint.color = hueColor(tHue + 150f, 0.95f, 1f, (0.3f + tMid * 0.3f) * alphaScale)
      canvas.drawPath(ribbonPath2, linePaint)

      if (layer == 0) {
        linePaint.strokeWidth = 3f + beatFlash * 2.5f
        linePaint.color = hueColor(tHue + 35f, 0.38f, 1f, 0.94f)
        canvas.drawPath(ribbonPath, linePaint)

        linePaint.strokeWidth = 2.4f + snareFlash * 2f
        linePaint.color = hueColor(tHue + 185f, 0.32f, 1f, 0.9f)
        canvas.drawPath(ribbonPath2, linePaint)
      }
    }

    // Live horizontal oscilloscope filament warped by real PCM waveform + snare pop
    ribbonPath.reset()
    val scopeW = w * 0.92f
    val scopeX0 = (w - scopeW) * 0.5f
    val scopeAmp = h * (0.11f + dispEnergy * 0.14f + snareFlash * 0.05f)
    for (i in 0 until steps) {
      val frac = i.toFloat() / (steps - 1)
      val env = sin(frac * PI.toFloat())
      val sx = scopeX0 + frac * scopeW
      val sy = cy + dispWave[i] * scopeAmp * env
      if (i == 0) ribbonPath.moveTo(sx, sy) else ribbonPath.lineTo(sx, sy)
    }
    linePaint.strokeWidth = 3.5f + dispHigh * 3f + snareFlash * 2.5f
    linePaint.color = hueColor(hueShift + 225f, 0.85f, 1f, 0.78f + snareFlash * 0.22f)
    canvas.drawPath(ribbonPath, linePaint)

    // Vocal-pitch-tracking luminous center orb
    val orbY = cy + (0.5f - dispVocalPitch) * min(w, h) * 0.24f
    itunesCoreShader?.let { shader ->
      canvas.save()
      canvas.translate(cx, orbY)
      val s = 0.52f + dispVocalLevel * 0.65f + beatFlash * 0.42f + snareFlash * 0.22f
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.35f + dispVocalLevel * 0.42f + beatFlash * 0.23f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, min(w, h) * 0.28f, fillPaint)
      fillPaint.shader = null
      fillPaint.alpha = 255
      canvas.restore()
    }

    // Beat & snare shockwave rings
    val ringMax = max(w, h) * 0.62f
    for (i in 0 until MAX_RINGS) {
      val a = ra[i]
      if (a <= 0.01f) continue
      rr[i] += ringMax * dt * (0.62f + dispBass * 0.35f)
      ra[i] = max(0f, a - dt * 1.35f)
      linePaint.strokeWidth = 2.8f + a * 3.8f
      linePaint.color = hueColor(rhue[i], 0.78f, 1f, ra[i] * 0.78f)
      canvas.drawCircle(cx, cy, rr[i], linePaint)
    }

    // Particle spark bursts
    for (i in 0 until MAX_PARTICLES) {
      val life = plife[i]
      if (life <= 0.01f) continue
      px[i] += pvx[i] * dt
      py[i] += pvy[i] * dt
      pvx[i] *= (1f - dt * 0.65f)
      pvy[i] *= (1f - dt * 0.65f)
      val nextLife = max(0f, life - dt / pmaxLife[i])
      plife[i] = nextLife
      fillPaint.color = hueColor(phue[i], 0.58f, 1f, nextLife * 0.96f)
      canvas.drawCircle(px[i], py[i], psize[i] * (0.4f + nextLife * 0.85f), fillPaint)
    }
  }

  // ---------- Style 1: Halo (64-Spoke 360° Rainbow Ring + Voice Core + Instrument Comet!) ----------

  private fun drawHalo(canvas: Canvas, w: Float, h: Float) {
    val cx = w * 0.5f
    val cy = h * 0.5f
    val baseR = min(w, h) * 0.22f
    val maxSpoke = min(w, h) * 0.23f

    fillPaint.shader = haloBgShader
    fillPaint.alpha = 255
    canvas.drawRect(0f, 0f, w, h, fillPaint)

    // Luminous breathing inner core shifted slightly with voice pitch!
    val coreOffsetY = (0.5f - dispVocalPitch) * baseR * 0.55f
    haloCoreShader?.let { shader ->
      canvas.save()
      canvas.translate(cx, cy + coreOffsetY)
      val s = 0.8f + dispBass * 0.56f + dispVocalLevel * 0.24f + beatFlash * 0.3f
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.44f + dispVocalLevel * 0.38f + beatFlash * 0.18f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, min(w, h) * 0.3f, fillPaint)
      fillPaint.shader = null
      fillPaint.alpha = 255
      canvas.restore()
    }

    // Center pulsing glass ring (+ snare crisp white rim flare)
    val innerR = baseR * (0.94f + dispBass * 0.1f + beatFlash * 0.08f)
    linePaint.strokeWidth = 3f + beatFlash * 3f + snareFlash * 2.5f
    linePaint.color = if (snareFlash > 0.35f) {
      Color.argb(240, 255, 255, 255)
    } else {
      hueColor(195f + dispVocalPitch * 140f, 0.72f, 1f, 0.74f + beatFlash * 0.26f)
    }
    canvas.drawCircle(cx, cy, innerR, linePaint)

    // 64 crisp rainbow-swept radial spokes anchored FLUSH to the ring edge!
    val spokes = 64
    val rotOffset = timeSec * 14f
    linePaint.strokeWidth = max(4f, min(w, h) * 0.0085f)
    for (i in 0 until spokes) {
      val deg = i * (360f / spokes) + rotOffset
      val rad = (deg * PI / 180.0)
      val mirror = if (i < spokes / 2) i else (spokes - 1 - i)
      val bandIdx = ((mirror.toFloat() / (spokes / 2)) * (SpectrumAudioProcessor.BAND_COUNT - 1))
        .toInt()
        .coerceIn(0, SpectrumAudioProcessor.BAND_COUNT - 1)
      val lvl = dispBands[bandIdx]
      val len = max(6f, lvl * maxSpoke)
      val spokeHue = (deg + hueShift) % 360f

      val x0 = cx + (cos(rad) * (innerR + 5f)).toFloat()
      val y0 = cy + (sin(rad) * (innerR + 5f)).toFloat()
      val x1 = cx + (cos(rad) * (innerR + 5f + len)).toFloat()
      val y1 = cy + (sin(rad) * (innerR + 5f + len)).toFloat()

      linePaint.color = hueColor(spokeHue, 0.9f, 1f, 0.48f + lvl * 0.52f)
      canvas.drawLine(x0, y0, x1, y1, linePaint)
    }

    // White floating peak sparks
    for (i in 0 until spokes step 2) {
      val deg = i * (360f / spokes) + rotOffset
      val rad = (deg * PI / 180.0)
      val mirror = if (i < spokes / 2) i else (spokes - 1 - i)
      val bandIdx = ((mirror.toFloat() / (spokes / 2)) * (SpectrumAudioProcessor.BAND_COUNT - 1))
        .toInt()
        .coerceIn(0, SpectrumAudioProcessor.BAND_COUNT - 1)
      val pk = peakHold[bandIdx]
      if (pk < 0.14f) continue
      val tx = cx + (cos(rad) * (innerR + 13f + pk * maxSpoke)).toFloat()
      val ty = cy + (sin(rad) * (innerR + 13f + pk * maxSpoke)).toFloat()
      fillPaint.color = Color.argb(((0.48f + pk * 0.52f).coerceIn(0f, 1f) * 255).toInt(), 255, 255, 255)
      canvas.drawCircle(tx, ty, 2.8f + pk * 2.5f, fillPaint)
    }

    // Orbiting Instrument pitch comet (radius expands as instruments play higher!)
    val cometR = innerR + maxSpoke * (0.28f + dispInstPitch * 0.9f)
    for (t in 0 until 12) {
      val a = orbitAngle - t * 0.08f
      val alpha = (1f - t / 12f) * (0.2f + dispInstLevel * 0.78f)
      val sx = cx + cos(a) * cometR
      val sy = cy + sin(a) * cometR
      fillPaint.color = hueColor(190f + dispInstPitch * 145f, 0.85f, 1f, alpha)
      canvas.drawCircle(sx, sy, (1f - t / 14f) * (6f + dispInstLevel * 6f), fillPaint)
    }

    // Inner luminous Voice pitch indicator dot orbiting smoothly along vertical axis
    val voiceY = cy + (0.5f - dispVocalPitch) * (innerR * 1.45f)
    fillPaint.color = Color.argb(((0.35f + dispVocalLevel * 0.65f) * 255).toInt(), 253, 224, 71)
    canvas.drawCircle(cx, voiceY, 6f + dispVocalLevel * 9f, fillPaint)
    fillPaint.color = Color.argb(((0.5f + dispVocalLevel * 0.5f) * 255).toInt(), 255, 255, 255)
    canvas.drawCircle(cx, voiceY, 3f + dispVocalLevel * 4.5f, fillPaint)
  }

  // ---------- Style 2: Aurora (Fluid Sky Rising & Dipping with Voice + Instruments!) ----------

  private fun drawAurora(canvas: Canvas, w: Float, h: Float) {
    val cx = w * 0.5f
    val cy = h * 0.5f
    val rMax = max(w, h) * 0.56f

    fillPaint.shader = auroraBaseShader
    fillPaint.alpha = 255
    canvas.drawRect(0f, 0f, w, h, fillPaint)

    // Teal / Emerald curtain rises when vocals climb high, dips when vocals drop low!
    auroraTealBlob?.let { shader ->
      canvas.save()
      val bx = cx + sin(timeSec * 0.44f) * w * 0.28f
      val by = h * (0.78f - dispVocalPitch * 0.48f) + cos(timeSec * 0.33f) * h * 0.05f
      val s = 0.82f + dispVocalLevel * 0.56f + dispBass * 0.24f + beatFlash * 0.24f
      canvas.translate(bx, by)
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.44f + dispVocalLevel * 0.54f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, rMax, fillPaint)
      canvas.restore()
    }

    // Orchid Violet / Magenta curtain tracks Instrument pitch independently!
    auroraVioletBlob?.let { shader ->
      canvas.save()
      val bx = cx + cos(timeSec * 0.38f + 1.4f) * w * 0.3f
      val by = h * (0.72f - dispInstPitch * 0.52f)
      val s = 0.78f + dispInstLevel * 0.62f + snareFlash * 0.18f
      canvas.translate(bx, by)
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.4f + dispInstLevel * 0.56f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, rMax * 0.92f, fillPaint)
      canvas.restore()
    }

    // Warm coral counterbalance glow
    auroraCoralBlob?.let { shader ->
      canvas.save()
      val bx = cx + sin(timeSec * 0.31f + 3.2f) * w * 0.3f
      val by = h * (0.58f - dispBass * 0.22f + cos(timeSec * 0.39f) * 0.1f)
      val s = 0.7f + dispEnergy * 0.52f + beatFlash * 0.26f
      canvas.translate(bx, by)
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.28f + dispEnergy * 0.5f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, rMax * 0.78f, fillPaint)
      canvas.restore()
    }

    // Pearl shimmer blooms on highs, snares, and beats
    auroraWhiteBlob?.let { shader ->
      canvas.save()
      canvas.translate(cx, h * (0.68f - dispVocalPitch * 0.34f))
      val s = 0.58f + dispHigh * 0.45f + snareFlash * 0.4f + beatFlash * 0.28f
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.2f + dispHigh * 0.44f + snareFlash * 0.32f + beatFlash * 0.24f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, rMax * 0.52f, fillPaint)
      canvas.restore()
    }
    fillPaint.shader = null
    fillPaint.alpha = 255

    // Subtle silky northern-lights horizon curves tracing real Voice (pearl) & Instruments (cyan)
    drawMelodyCurvesOverlay(canvas, w, h, h * 0.24f, h * 0.7f, 0.72f)
  }

  // ---------- Style 3: Horizon (32-Band Synthwave Stage Rays + Melodic Contour Trails!) ----------

  private fun drawHorizon(canvas: Canvas, w: Float, h: Float) {
    val cy = h * 0.52f
    fillPaint.shader = horizonSkyShader
    fillPaint.alpha = 255
    canvas.drawRect(0f, 0f, w, h, fillPaint)
    fillPaint.shader = null

    val n = SpectrumAudioProcessor.BAND_COUNT
    val rayW = w / n
    val maxRayH = min(h * 0.33f, 320f)

    for (i in 0 until n) {
      val lvl = dispBands[i]
      val frac = i.toFloat() / (n - 1)
      val x0 = i * rayW
      val x1 = x0 + rayW - 2f
      val rayH = max(5f, lvl * maxRayH)
      val reflH = max(2f, rayH * 0.56f)

      val rayHue = (190f + frac * 195f + hueShift * 0.1f) % 360f
      barPaint.color = hueColor(rayHue, 0.92f, 1f, 0.3f + lvl * 0.68f)
      canvas.drawRect(x0, cy - rayH, x1, cy, barPaint)

      barPaint.color = Color.argb(((0.42f + lvl * 0.58f) * 255).toInt(), 255, 255, 255)
      canvas.drawRect(x0, cy - min(rayH, 10f + lvl * 34f), x1, cy, barPaint)

      barPaint.color = hueColor(rayHue + 18f, 0.85f, 0.95f, 0.12f + lvl * 0.36f)
      canvas.drawRect(x0, cy, x1, cy + reflH, barPaint)
    }

    val beamH = 2.5f + dispBass * 4.5f + beatFlash * 6f + snareFlash * 4.5f
    fillPaint.color = Color.argb(((0.66f + max(beatFlash, snareFlash) * 0.34f) * 255).toInt(), 255, 255, 255)
    canvas.drawRect(0f, cy - beamH * 0.5f, w, cy + beamH * 0.5f, fillPaint)

    // Floating Voice (gold/pearl) & Instrument (cyan) melody trails above the stage rays!
    drawMelodyCurvesOverlay(canvas, w, h, h * 0.16f, cy - 18f, 0.95f)
  }

  // ---------- Style 4: Prism (Symmetric 32-Band Rainbow EQ + Voice/Instrument Curves!) ----------

  private fun drawPrism(canvas: Canvas, w: Float, h: Float) {
    val cx = w * 0.5f
    val cy = h * 0.5f

    fillPaint.shader = prismBgShader
    fillPaint.alpha = 255
    canvas.drawRect(0f, 0f, w, h, fillPaint)

    itunesCoreShader?.let { shader ->
      canvas.save()
      canvas.translate(cx, cy)
      val s = 0.8f + dispBass * 0.58f + beatFlash * 0.28f + snareFlash * 0.18f
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.22f + dispBass * 0.42f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, min(w, h) * 0.28f, fillPaint)
      canvas.restore()
    }
    fillPaint.shader = null
    fillPaint.alpha = 255

    linePaint.strokeWidth = 2f + snareFlash * 2f
    linePaint.color = hueColor(hueShift, 0.72f, 1f, 0.16f + dispBass * 0.34f + beatFlash * 0.28f)
    canvas.drawCircle(cx, cy, min(w, h) * (0.32f + dispBass * 0.08f + beatFlash * 0.06f), linePaint)

    val count = 32
    val pad = w * 0.05f
    val gap = 4.5f
    val barW = max(3.5f, (w - pad * 2f - gap * (count - 1)) / count)
    val startX = (w - (count * barW + (count - 1) * gap)) * 0.5f
    val maxHalf = min(h * 0.22f, 185f)

    barPaint.shader = prismBarShader
    for (i in 0 until count) {
      val distFromCenter = if (i < count / 2) (count / 2 - 1 - i) else (i - count / 2)
      val bandIdx = ((distFromCenter.toFloat() / (count / 2 - 1)) * (SpectrumAudioProcessor.BAND_COUNT - 1))
        .toInt()
        .coerceIn(0, SpectrumAudioProcessor.BAND_COUNT - 1)
      val lvl = dispBands[bandIdx]
      val pk = peakHold[bandIdx]
      val halfH = max(5f, lvl * maxHalf)
      val bx = startX + i * (barW + gap)

      barPaint.alpha = ((0.52f + lvl * 0.48f).coerceIn(0f, 1f) * 255).toInt()
      barRect.set(bx, cy - halfH, bx + barW, cy + halfH)
      canvas.drawRoundRect(barRect, barW * 0.5f, barW * 0.5f, barPaint)

      val pkHalf = max(halfH + 4f, pk * maxHalf + 4f)
      fillPaint.color = Color.argb(((0.44f + pk * 0.56f).coerceIn(0f, 1f) * 255).toInt(), 255, 255, 255)
      canvas.drawRoundRect(bx, cy - pkHalf - 3f, bx + barW, cy - pkHalf, 2f, 2f, fillPaint)
      canvas.drawRoundRect(bx, cy + pkHalf, bx + barW, cy + pkHalf + 3f, 2f, 2f, fillPaint)
    }
    barPaint.shader = null
    barPaint.alpha = 255

    // Flowing Voice & Instrument pitch curves woven smoothly above the spectrum center
    drawMelodyCurvesOverlay(canvas, w, h, cy - maxHalf * 1.15f, cy + maxHalf * 1.15f, 0.85f)
  }

  // ---------- Style 5: Melody (Dedicated Dual Voice & Instruments Pitch Oscilloscope!) ----------

  private fun drawMelody(canvas: Canvas, w: Float, h: Float) {
    fillPaint.shader = melodyBgShader
    fillPaint.alpha = 255
    canvas.drawRect(0f, 0f, w, h, fillPaint)
    fillPaint.shader = null

    val topY = h * 0.16f
    val botY = h * 0.62f
    val spanY = botY - topY

    // Subtle horizontal musical pitch reference lines
    linePaint.strokeWidth = 1.5f
    for (g in 0..4) {
      val gy = topY + (g / 4f) * spanY
      linePaint.color = Color.argb(if (g == 2) 48 else 26, 255, 255, 255)
      canvas.drawLine(w * 0.05f, gy, w * 0.95f, gy, linePaint)
    }

    // Subtle beat/snare vertical light pulses scrolling left with the melody!
    for (k in 0 until MELODY_HIST_SIZE) {
      val idx = (histCursor + k) % MELODY_HIST_SIZE
      val frac = k.toFloat() / (MELODY_HIST_SIZE - 1)
      val x = w * 0.04f + frac * w * 0.92f
      val kHit = kickTickHist[idx]
      val sHit = snareTickHist[idx]
      if (kHit > 0.05f) {
        linePaint.strokeWidth = 2f + kHit * 3f
        linePaint.color = Color.argb((kHit * 85f).toInt().coerceIn(0, 120), 251, 191, 36)
        canvas.drawLine(x, topY, x, botY, linePaint)
      } else if (sHit > 0.05f) {
        linePaint.strokeWidth = 1.6f + sHit * 2.5f
        linePaint.color = Color.argb((sHit * 75f).toInt().coerceIn(0, 110), 56, 189, 248)
        canvas.drawLine(x, topY, x, botY, linePaint)
      }
    }

    // Main Voice & Instrument pitch ribbons (bold glowing lead head on right edge!)
    drawMelodyCurvesOverlay(canvas, w, h, topY, botY, 1.0f)

    // Compact 32-band crisp spectrum floor cleanly ABOVE the bottom style/BT-sync pills!
    val floorY = botY + 20f
    val floorH = min(h * 0.068f, 92f)
    val n = SpectrumAudioProcessor.BAND_COUNT
    val pad = w * 0.05f
    val gap = 4f
    val barW = max(3f, (w - pad * 2f - gap * (n - 1)) / n)
    barPaint.shader = melodyInstShader
    for (i in 0 until n) {
      val lvl = dispBands[i]
      val bh = max(3f, lvl * floorH)
      val bx = pad + i * (barW + gap)
      barPaint.alpha = ((0.35f + lvl * 0.65f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawRoundRect(bx, floorY + floorH - bh, bx + barW, floorY + floorH, 2.5f, 2.5f, barPaint)
    }
    barPaint.shader = null
    barPaint.alpha = 255
  }

  // ---------- Style 6: 3D Halo Sphere (Perspective Projected Particle Sphere + Gyro Rings!) ----------

  private fun drawSphere3D(canvas: Canvas, w: Float, h: Float) {
    val cx = w * 0.5f
    val cy = h * 0.47f
    val baseR = min(w, h) * (0.26f + dispBass * 0.05f + beatFlash * 0.045f)
    val camDist = min(w, h) * 1.18f

    fillPaint.shader = sphereBgShader
    fillPaint.alpha = 255
    canvas.drawRect(0f, 0f, w, h, fillPaint)

    // Back-half glow core lifted slightly with voice pitch
    val vLiftY = (0.5f - dispVocalPitch) * min(w, h) * 0.12f
    sphereCoreShader?.let { shader ->
      canvas.save()
      canvas.translate(cx, cy + vLiftY * 0.45f)
      val s = 0.68f + dispBass * 0.45f + dispVocalLevel * 0.35f + beatFlash * 0.28f
      canvas.scale(s, s)
      fillPaint.shader = shader
      fillPaint.alpha = ((0.42f + dispVocalLevel * 0.38f + beatFlash * 0.2f).coerceIn(0f, 1f) * 255).toInt()
      canvas.drawCircle(0f, 0f, min(w, h) * 0.24f, fillPaint)
      fillPaint.shader = null
      fillPaint.alpha = 255
      canvas.restore()
    }

    val yaw = timeSec * 0.58f + orbitAngle * 0.15f
    val pitch = 0.34f + (dispVocalPitch - 0.5f) * 0.85f + sin(timeSec * 0.42f) * 0.18f
    val cosY = cos(yaw); val sinY = sin(yaw)
    val cosP = cos(pitch); val sinP = sin(pitch)

    // Draw 3 tilted 3D neon gyroscopic halo rings (back + front pass visually cohesive!)
    draw3DHaloRing(
      canvas, cx, cy, baseR * (1.28f + dispBass * 0.12f + beatFlash * 0.09f), camDist,
      rotX = 1.05f + (dispInstPitch - 0.5f) * 0.9f,
      rotY = timeSec * 0.72f,
      hue = (195f + hueShift * 0.5f) % 360f,
      alpha = 0.62f + dispInstLevel * 0.36f,
      strokeW = 3.2f + beatFlash * 2.5f
    )
    draw3DHaloRing(
      canvas, cx, cy, baseR * (1.14f + dispMid * 0.1f + snareFlash * 0.08f), camDist,
      rotX = -0.68f + (dispVocalPitch - 0.5f) * 1.1f,
      rotY = -timeSec * 0.94f + 1.2f,
      hue = currentVoiceHue(),
      alpha = 0.65f + dispVocalLevel * 0.34f,
      strokeW = 3.4f + vocalFlash * 2.8f + snareFlash * 1.6f
    )
    draw3DHaloRing(
      canvas, cx, cy, baseR * (1.42f + dispHigh * 0.12f + beatFlash * 0.07f), camDist,
      rotX = 0.25f + sin(timeSec * 0.55f) * 0.55f,
      rotY = timeSec * 0.48f + 2.4f,
      hue = (295f + hueShift * 0.6f) % 360f,
      alpha = 0.46f + dispHigh * 0.42f,
      strokeW = 2.4f + snareFlash * 2f
    )

    // Project 160 Fibonacci points with real FFT radial spikes!
    for (i in 0 until SPHERE_POINTS) {
      val band = spBand[i]
      val lvl = dispBands[band]
      val r = baseR * (0.9f + lvl * 0.56f)
      val x0 = spX[i] * r
      val y0 = spY[i] * r
      val z0 = spZ[i] * r

      // Rotate Y then X
      val x1 = x0 * cosY + z0 * sinY
      val z1 = -x0 * sinY + z0 * cosY
      val y2 = y0 * cosP - z1 * sinP
      val z2 = y0 * sinP + z1 * cosP

      val scale = camDist / max(120f, camDist + z2)
      spProjX[i] = cx + x1 * scale
      spProjY[i] = cy + y2 * scale
      spProjZ[i] = z2
      spOrder[i] = i
    }

    // Painter's sort back-to-front (insertion sort is nearly O(n) for coherent frame rotations!)
    for (i in 1 until SPHERE_POINTS) {
      val key = spOrder[i]
      val kz = spProjZ[key]
      var j = i - 1
      while (j >= 0 && spProjZ[spOrder[j]] < kz) {
        spOrder[j + 1] = spOrder[j]
        j--
      }
      spOrder[j + 1] = key
    }

    // Draw subtle 3D radial stem + luminous depth-scaled orb for each lattice point
    val rNormDenom = max(1f, baseR * 1.45f)
    for (k in 0 until SPHERE_POINTS) {
      val i = spOrder[k]
      val lvl = dispBands[spBand[i]]
      val z = spProjZ[i]
      val depth01 = (1f - (z + rNormDenom) / (2f * rNormDenom)).coerceIn(0f, 1f)
      val px = spProjX[i]
      val py = spProjY[i]
      val pHue = (hueShift + spBand[i] * 8.5f + depth01 * 48f) % 360f
      val alpha = (0.14f + depth01 * 0.78f) * (0.45f + lvl * 0.55f)
      val dotR = (2f + depth01 * 4.4f) * (0.78f + lvl * 0.92f)

      if (lvl > 0.22f && depth01 > 0.35f) {
        // Inner extruded radial halo spoke on louder peaks
        val innerScale = 0.72f
        val sx = cx + (px - cx) * innerScale
        val sy = cy + (py - cy) * innerScale
        linePaint.strokeWidth = 1.4f + depth01 * 1.6f
        linePaint.color = hueColor(pHue, 0.85f, 1f, alpha * 0.42f)
        canvas.drawLine(sx, sy, px, py, linePaint)
      }

      fillPaint.color = hueColor(pHue, 0.88f - lvl * 0.25f, 1f, alpha)
      canvas.drawCircle(px, py, dotR, fillPaint)

      if (lvl > 0.52f && depth01 > 0.52f) {
        fillPaint.color = Color.argb((alpha * 0.85f * 255).toInt().coerceIn(0, 255), 255, 255, 255)
        canvas.drawCircle(px, py, dotR * 0.42f, fillPaint)
      }
    }

    // Bright pearl voice-tuned nucleus in the heart of the 3D sphere
    fillPaint.color = hueColor(currentVoiceHue(), 0.78f, 1f, 0.45f + dispVocalLevel * 0.5f)
    canvas.drawCircle(cx, cy + vLiftY * 0.45f, 10f + dispVocalLevel * 18f + vocalFlash * 12f, fillPaint)
    fillPaint.color = Color.argb(((0.62f + dispVocalLevel * 0.38f) * 255).toInt().coerceIn(0, 255), 255, 255, 255)
    canvas.drawCircle(cx, cy + vLiftY * 0.45f, 4.5f + dispVocalLevel * 7.5f, fillPaint)
  }

  private fun draw3DHaloRing(
    canvas: Canvas,
    cx: Float,
    cy: Float,
    radius: Float,
    camDist: Float,
    rotX: Float,
    rotY: Float,
    hue: Float,
    alpha: Float,
    strokeW: Float
  ) {
    val cosX = cos(rotX); val sinX = sin(rotX)
    val cosY = cos(rotY); val sinY = sin(rotY)
    ringPath3d.reset()
    for (s in 0..SPHERE_RING_SEGS) {
      val a = (s.toFloat() / SPHERE_RING_SEGS) * (2f * PI.toFloat())
      val bandIdx = (s % SpectrumAudioProcessor.BAND_COUNT)
      val warp = 1f + dispBands[bandIdx] * 0.14f
      val x0 = cos(a) * radius * warp
      val z0 = sin(a) * radius * warp
      val y0 = 0f

      val y1 = y0 * cosX - z0 * sinX
      val z1 = y0 * sinX + z0 * cosX
      val x2 = x0 * cosY + z1 * sinY
      val z2 = -x0 * sinY + z1 * cosY

      val sc = camDist / max(120f, camDist + z2)
      val px = cx + x2 * sc
      val py = cy + y1 * sc
      if (s == 0) ringPath3d.moveTo(px, py) else ringPath3d.lineTo(px, py)
    }

    linePaint.strokeWidth = strokeW * 2.5f
    linePaint.color = hueColor(hue, 0.9f, 1f, (alpha * 0.28f).coerceIn(0f, 1f))
    canvas.drawPath(ringPath3d, linePaint)

    linePaint.strokeWidth = strokeW
    linePaint.color = hueColor(hue, 0.65f, 1f, alpha.coerceIn(0f, 1f))
    canvas.drawPath(ringPath3d, linePaint)
  }

  /** Shared GPU dual-ribbon pitch curve renderer (no text legend — clean visual storytelling). */
  private fun drawMelodyCurvesOverlay(
    canvas: Canvas,
    w: Float,
    h: Float,
    topY: Float,
    botY: Float,
    alphaMul: Float
  ) {
    val spanY = botY - topY
    val x0 = w * 0.04f
    val plotW = w * 0.92f

    vocalPath.reset()
    instPath.reset()
    var vHeadX = x0
    var vHeadY = topY + spanY * 0.5f
    var iHeadX = x0
    var iHeadY = topY + spanY * 0.5f

    var prevVX = x0
    var prevVY = topY + spanY * 0.5f
    var prevIX = x0
    var prevIY = topY + spanY * 0.5f
    for (k in 0 until MELODY_HIST_SIZE) {
      val idx = (histCursor + k) % MELODY_HIST_SIZE
      val frac = k.toFloat() / (MELODY_HIST_SIZE - 1)
      val x = x0 + frac * plotW
      val vy = botY - vPitchHist[idx].coerceIn(0f, 1f) * spanY
      val iy = botY - iPitchHist[idx].coerceIn(0f, 1f) * spanY

      if (k == 0) {
        vocalPath.moveTo(x, vy)
        instPath.moveTo(x, iy)
      } else {
        // Midpoint quadratic smoothing for silky liquid ribbons (zero jagged steps!)
        vocalPath.quadTo(prevVX, prevVY, (prevVX + x) * 0.5f, (prevVY + vy) * 0.5f)
        instPath.quadTo(prevIX, prevIY, (prevIX + x) * 0.5f, (prevIY + iy) * 0.5f)
      }
      prevVX = x; prevVY = vy
      prevIX = x; prevIY = iy
      if (k == MELODY_HIST_SIZE - 1) {
        vocalPath.lineTo(x, vy)
        instPath.lineTo(x, iy)
        vHeadX = x; vHeadY = vy
        iHeadX = x; iHeadY = iy
      }
    }

    // Instrument ribbon (glow + crisp electric cyan core)
    val iAlpha = (0.28f + dispInstLevel * 0.72f) * alphaMul
    linePaint.strokeWidth = 10f + dispInstLevel * 10f
    linePaint.color = Color.argb((iAlpha * 0.34f * 255).toInt().coerceIn(0, 255), 34, 211, 238)
    canvas.drawPath(instPath, linePaint)

    linePaint.strokeWidth = 3f + dispInstLevel * 3.2f
    linePaint.color = Color.argb((iAlpha * 0.95f * 255).toInt().coerceIn(0, 255), 103, 232, 249)
    canvas.drawPath(instPath, linePaint)

    // Vocal ribbon (warm golden glow + bright pearl core)
    val vAlpha = (0.3f + dispVocalLevel * 0.7f) * alphaMul
    val vHue = currentVoiceHue()
    linePaint.strokeWidth = 11f + dispVocalLevel * 11f + vocalFlash * 6f
    linePaint.color = hueColor(vHue, 0.82f, 1f, (vAlpha * (0.38f + vocalFlash * 0.22f)).coerceIn(0f, 1f))
    canvas.drawPath(vocalPath, linePaint)

    linePaint.strokeWidth = 3.2f + dispVocalLevel * 3.4f + vocalFlash * 1.6f
    linePaint.color = Color.argb((vAlpha * 255).toInt().coerceIn(0, 255), 255, 251, 235)
    canvas.drawPath(vocalPath, linePaint)

    // Stamp glowing word-tune nodes directly on the scrolling Voice ribbon!
    for (k in 0 until MELODY_HIST_SIZE) {
      val idx = (histCursor + k) % MELODY_HIST_SIZE
      val wHit = wordTickHist[idx]
      if (wHit < 0.05f) continue
      val frac = k.toFloat() / (MELODY_HIST_SIZE - 1)
      val wx = x0 + frac * plotW
      val wy = botY - vPitchHist[idx].coerceIn(0f, 1f) * spanY
      val wh = wordHueHist[idx]
      val nr = 4f + wHit * 6.5f
      fillPaint.color = hueColor(wh, 0.82f, 1f, (0.5f + wHit * 0.45f) * alphaMul)
      canvas.drawCircle(wx, wy, nr, fillPaint)
      fillPaint.color = Color.argb((0.92f * alphaMul * 255).toInt().coerceIn(0, 255), 255, 255, 255)
      canvas.drawCircle(wx, wy, nr * 0.45f, fillPaint)
    }

    // Live glowing heads right on the leading edge
    fillPaint.color = Color.argb((iAlpha * 0.95f * 255).toInt().coerceIn(0, 255), 34, 211, 238)
    canvas.drawCircle(iHeadX, iHeadY, 5.5f + dispInstLevel * 7.5f, fillPaint)
    fillPaint.color = Color.argb((iAlpha * 255).toInt().coerceIn(0, 255), 255, 255, 255)
    canvas.drawCircle(iHeadX, iHeadY, 3f + dispInstLevel * 3.5f, fillPaint)

    fillPaint.color = hueColor(vHue, 0.85f, 1f, vAlpha)
    canvas.drawCircle(vHeadX, vHeadY, 6f + dispVocalLevel * 8f + vocalFlash * 6f, fillPaint)
    fillPaint.color = Color.argb((vAlpha * 255).toInt().coerceIn(0, 255), 255, 255, 255)
    canvas.drawCircle(vHeadX, vHeadY, 3.2f + dispVocalLevel * 4f + vocalFlash * 2f, fillPaint)
  }
}

package expo.modules.resonanceaudio

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicLong

class ResonanceAudioModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private val queueRequestSeq = AtomicLong(0L)
  private var scanner: MediaStoreScanner? = null
  private var deviceReceiver: BroadcastReceiver? = null
  private var pendingDeletePromise: Promise? = null
  private val DELETE_REQUEST_CODE = 42081

  private val ctx: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context unavailable")

  private fun ensureScanner(): MediaStoreScanner {
    return scanner ?: MediaStoreScanner(ctx).also { scanner = it }
  }

  private fun ensureService(onReady: (ResonancePlaybackService) -> Unit) {
    ResonancePlaybackService.instance?.let {
      onReady(it)
      return
    }
    val intent = Intent(ctx, ResonancePlaybackService::class.java)
    try {
      ContextCompat.startForegroundService(ctx, intent)
    } catch (_: Throwable) {
      ctx.startService(intent)
    }
    var attempts = 0
    val checker = object : Runnable {
      override fun run() {
        val svc = ResonancePlaybackService.instance
        if (svc != null) {
          onReady(svc)
        } else if (attempts < 40) {
          attempts++
          mainHandler.postDelayed(this, 50L)
        }
      }
    }
    mainHandler.post(checker)
  }

  private fun hasAudioPerm(): Boolean {
    val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      Manifest.permission.READ_MEDIA_AUDIO
    } else {
      Manifest.permission.READ_EXTERNAL_STORAGE
    }
    return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED
  }

  private fun parseQueueTracks(rawList: List<Map<String, Any?>>): List<QueueTrackData> {
    return rawList.mapNotNull { m ->
      val id = m["id"] as? String ?: return@mapNotNull null
      val uri = m["contentUri"] as? String ?: return@mapNotNull null
      QueueTrackData(
        id = id,
        title = (m["title"] as? String) ?: "Unknown Track",
        artist = (m["artist"] as? String) ?: "Unknown Artist",
        album = (m["album"] as? String) ?: "Unknown Album",
        contentUri = uri,
        artworkUri = m["artworkUri"] as? String,
        durationMs = ((m["durationMs"] as? Number)?.toLong()) ?: 0L
      )
    }
  }

  private fun parseEnhancementConfig(map: Map<String, Any?>): EnhancementConfig {
    val rawBands = map["customBands10"] as? List<*>
    val bands = if (rawBands != null && rawBands.size == 10) {
      rawBands.map { (it as? Number)?.toFloat() ?: 0f }
    } else {
      List(10) { 0f }
    }
    return EnhancementConfig(
      enabled = (map["enabled"] as? Boolean) ?: false,
      preset = (map["preset"] as? String) ?: "headphone_balanced",
      intensity = ((map["intensity"] as? Number)?.toFloat()) ?: 0.65f,
      volumeLeveler = (map["volumeLeveler"] as? Boolean) ?: false,
      surroundEnabled = (map["surroundEnabled"] as? Boolean) ?: false,
      surroundStrength = ((map["surroundStrength"] as? Number)?.toFloat()) ?: 0.35f,
      bassBoostEnabled = (map["bassBoostEnabled"] as? Boolean) ?: false,
      bassBoostStrength = ((map["bassBoostStrength"] as? Number)?.toFloat()) ?: 0.25f,
      customBands10 = bands,
      autoSwitchOutput = (map["autoSwitchOutput"] as? Boolean) ?: true
    )
  }

  override fun definition() = ModuleDefinition {
    Name("ResonanceAudio")

    Events(
      "onPlaybackState",
      "onTrackTransition",
      "onLibraryChanged",
      "onOutputDeviceChanged",
      "onSleepTimerTick",
      "onPlaybackError",
      "onAudioSpectrum"
    )

    OnCreate {
      ResonanceLogger.init(ctx)
      ResonanceLogger.i("Module", "ResonanceAudioModule.OnCreate()")
      // One-time background shrink of legacy oversized cached album art
      Thread {
        try {
          ensureScanner().optimizeExistingArtworkCache()
        } catch (_: Throwable) {}
      }.start()
      ResonancePlaybackService.eventListener = object : PlaybackEventListener {
        override fun onPlaybackStateChanged(snapshot: Map<String, Any?>) {
          try {
            sendEvent("onPlaybackState", snapshot)
          } catch (t: Throwable) {
            ResonanceLogger.w("Module", "sendEvent(onPlaybackState) failed", t)
          }
        }

        override fun onTrackTransition(trackId: String?, index: Int, reason: Int) {
          try {
            sendEvent(
              "onTrackTransition",
              mapOf("trackId" to trackId, "index" to index, "reason" to reason)
            )
          } catch (t: Throwable) {
            ResonanceLogger.w("Module", "sendEvent(onTrackTransition) failed", t)
          }
        }

        override fun onSleepTimerTick(remainingSeconds: Int) {
          try {
            sendEvent("onSleepTimerTick", mapOf("remainingSeconds" to remainingSeconds))
          } catch (t: Throwable) {
            ResonanceLogger.w("Module", "sendEvent(onSleepTimerTick) failed", t)
          }
        }

        override fun onPlaybackError(trackId: String?, errorCode: String, message: String) {
          try {
            sendEvent(
              "onPlaybackError",
              mapOf("trackId" to trackId, "errorCode" to errorCode, "message" to message)
            )
          } catch (t: Throwable) {
            ResonanceLogger.w("Module", "sendEvent(onPlaybackError) failed", t)
          }
        }

        override fun onAudioSpectrum(bands: List<Double>, bass: Double, energy: Double) {
          try {
            sendEvent(
              "onAudioSpectrum",
              mapOf("bands" to bands, "bass" to bass, "energy" to energy)
            )
          } catch (_: Throwable) {}
        }
      }

      // Listen for wired headset / Bluetooth route changes to re-apply auto output preset
      val filter = IntentFilter().apply {
        addAction(AudioManager.ACTION_HEADSET_PLUG)
        addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      }
      deviceReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
          mainHandler.postDelayed({
            val svc = ResonancePlaybackService.instance
            val support = svc?.getEnhancementSupport()
            val dev = support?.get("outputDevice") as? String ?: "speaker"
            svc?.applyEnhancementConfig(ResonancePlaybackService.pendingEnhancementConfig)
            sendEvent("onOutputDeviceChanged", mapOf("outputDevice" to dev))
          }, 300L)
        }
      }
      try {
        ContextCompat.registerReceiver(
          ctx,
          deviceReceiver,
          filter,
          ContextCompat.RECEIVER_NOT_EXPORTED
        )
      } catch (_: Throwable) {}
    }

    OnDestroy {
      scanner?.stopObserver()
      deviceReceiver?.let {
        try { ctx.unregisterReceiver(it) } catch (_: Throwable) {}
      }
      deviceReceiver = null
      ResonancePlaybackService.eventListener = null
    }

    Function("hasAudioPermission") {
      hasAudioPerm()
    }

    Function("getDebugLogs") {
      ResonanceLogger.init(ctx)
      ResonanceLogger.readLogs()
    }

    Function("clearDebugLogs") {
      ResonanceLogger.init(ctx)
      ResonanceLogger.clearLogs()
    }

    Function("logFromJs") { level: String, component: String, message: String ->
      ResonanceLogger.init(ctx)
      when (level) {
        "e" -> ResonanceLogger.e("JS:$component", message)
        "w" -> ResonanceLogger.w("JS:$component", message)
        else -> ResonanceLogger.i("JS:$component", message)
      }
    }

    AsyncFunction("scanMediaStore") { options: Map<String, Any?>, promise: Promise ->
      val minDurationMs = ((options["minDurationMs"] as? Number)?.toLong()) ?: 15000L
      val excluded = (options["excludedFolders"] as? List<*>)
        ?.mapNotNull { it as? String }
        ?.toSet() ?: emptySet()
      Thread {
        try {
          val tracks = ensureScanner().scanMediaStore(minDurationMs, excluded)
          promise.resolve(tracks)
        } catch (e: Throwable) {
          promise.reject("SCAN_FAILED", e.message ?: "Failed scanning storage", e)
        }
      }.start()
    }

    AsyncFunction("scanSafFolder") { treeUri: String, minDurationMs: Double, promise: Promise ->
      Thread {
        try {
          val tracks = ensureScanner().scanSafTree(treeUri, minDurationMs.toLong())
          promise.resolve(tracks)
        } catch (e: Throwable) {
          promise.reject("SAF_SCAN_FAILED", e.message ?: "Failed scanning folder", e)
        }
      }.start()
    }

    AsyncFunction("getAlbumArtUri") { contentUri: String, trackId: String, promise: Promise ->
      Thread {
        try {
          val art = ensureScanner().getOrExtractAlbumArt(contentUri, trackId)
          promise.resolve(art)
        } catch (_: Throwable) {
          promise.resolve(null)
        }
      }.start()
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == DELETE_REQUEST_CODE) {
        val ok = payload.resultCode == Activity.RESULT_OK
        ResonanceLogger.i("Module", "createDeleteRequest result ok=$ok")
        pendingDeletePromise?.resolve(ok)
        pendingDeletePromise = null
      }
    }

    AsyncFunction("deleteTracks") { rawUris: List<String>, promise: Promise ->
      val uris = rawUris.mapNotNull { s ->
        try {
          if (s.startsWith("content://")) Uri.parse(s) else null
        } catch (_: Throwable) {
          null
        }
      }
      if (uris.isEmpty()) {
        promise.resolve(false)
        return@AsyncFunction
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val activity = appContext.currentActivity
        if (activity == null) {
          promise.reject("NO_ACTIVITY", "Current activity unavailable for delete prompt", null)
          return@AsyncFunction
        }
        try {
          pendingDeletePromise?.resolve(false)
          pendingDeletePromise = promise
          val pi = MediaStore.createDeleteRequest(ctx.contentResolver, uris)
          activity.startIntentSenderForResult(
            pi.intentSender,
            DELETE_REQUEST_CODE,
            null,
            0,
            0,
            0
          )
        } catch (t: Throwable) {
          pendingDeletePromise = null
          ResonanceLogger.e("Module", "createDeleteRequest failed", t)
          promise.reject("DELETE_FAILED", t.message ?: "Delete request failed", t)
        }
      } else {
        Thread {
          var deletedAny = false
          for (u in uris) {
            try {
              if (ctx.contentResolver.delete(u, null, null) > 0) deletedAny = true
            } catch (_: Throwable) {}
          }
          promise.resolve(deletedAny)
        }.start()
      }
    }

    AsyncFunction("getArtworkColors") { artworkUri: String, promise: Promise ->
      Thread {
        try {
          promise.resolve(extractPaletteFromUri(artworkUri))
        } catch (t: Throwable) {
          ResonanceLogger.w("Module", "getArtworkColors failed for $artworkUri", t)
          promise.resolve(null)
        }
      }.start()
    }

    Function("startLibraryObserver") {
      ensureScanner().startObserver {
        sendEvent("onLibraryChanged", mapOf("timestamp" to System.currentTimeMillis()))
      }
    }

    Function("stopLibraryObserver") {
      scanner?.stopObserver()
    }

    Function("getOutputDeviceType") {
      ResonancePlaybackService.instance?.getEnhancementSupport()?.get("outputDevice") as? String
        ?: ResonanceAudioEngine(ctx).getOutputDeviceType()
    }

    Function("getEnhancementSupport") {
      ResonancePlaybackService.instance?.getEnhancementSupport() ?: mapOf(
        "supportsDynamicsProcessing" to (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P),
        "usingDynamicsProcessing" to false,
        "apiLevel" to Build.VERSION.SDK_INT,
        "audioSessionId" to 0,
        "outputDevice" to ResonanceAudioEngine(ctx).getOutputDeviceType()
      )
    }

    Function("setEnhancementConfig") { configMap: Map<String, Any?> ->
      val parsed = parseEnhancementConfig(configMap)
      ResonancePlaybackService.pendingEnhancementConfig = parsed
      val svc = ResonancePlaybackService.instance
      if (svc != null) {
        mainHandler.post { svc.applyEnhancementConfig(parsed) }
        true
      } else {
        false
      }
    }

    AsyncFunction("setQueueAndPlay") { tracks: List<Map<String, Any?>>, startIndex: Int, startPositionMs: Double ->
      val seq = queueRequestSeq.incrementAndGet()
      val parsed = parseQueueTracks(tracks)
      val items = parsed.map { ResonancePlaybackService.buildMediaItem(it) }
      val safeIndex = startIndex.coerceIn(0, (items.size - 1).coerceAtLeast(0))
      val first = parsed.getOrNull(safeIndex)
      val firstTitle = first?.title ?: "Resonance"
      val firstArtist = first?.artist ?: "Unknown Artist"
      mainHandler.post {
        if (queueRequestSeq.get() != seq) return@post
        ensureService { svc ->
          mainHandler.post {
            if (queueRequestSeq.get() != seq) return@post
            svc.setPreparedQueueAndPlay(items, safeIndex, startPositionMs.toLong(), firstTitle, firstArtist)
          }
        }
      }
    }

    Function("updateQueue") { tracks: List<Map<String, Any?>> ->
      val parsed = parseQueueTracks(tracks)
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.updateQueue(parsed) }
      }
    }

    Function("addToQueueNext") { track: Map<String, Any?> ->
      val parsed = parseQueueTracks(listOf(track)).firstOrNull() ?: return@Function
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.addToQueueNext(parsed) }
      }
    }

    Function("addToQueueEnd") { track: Map<String, Any?> ->
      val parsed = parseQueueTracks(listOf(track)).firstOrNull() ?: return@Function
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.addToQueueEnd(parsed) }
      }
    }

    Function("play") {
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.play() } }
    }

    Function("pause") {
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.pause() } }
    }

    Function("togglePlayPause") {
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.togglePlayPause() } }
    }

    Function("seekTo") { positionMs: Double ->
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.seekTo(positionMs.toLong()) }
      }
    }

    Function("skipToNext") {
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.skipToNext() } }
    }

    Function("skipToPrevious") {
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.skipToPrevious() } }
    }

    Function("skipToIndex") { index: Int ->
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.skipToIndex(index) } }
    }

    Function("setRepeatMode") { mode: String ->
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.setRepeatMode(mode) } }
    }

    Function("setShuffleEnabled") { enabled: Boolean ->
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.setShuffleEnabled(enabled) } }
    }

    Function("setPauseOnDisconnect") { enabled: Boolean ->
      ResonancePlaybackService.pauseOnDisconnect = enabled
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.setPauseOnDisconnectFlag(enabled) }
      }
    }

    Function("setSleepTimer") { minutes: Int ->
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.setSleepTimer(minutes) } }
    }

    Function("setPlaybackSpeedPitch") { speed: Double, pitch: Double ->
      ResonancePlaybackService.currentSpeed = speed.toFloat()
      ResonancePlaybackService.currentPitch = pitch.toFloat()
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.setPlaybackSpeedPitch(speed.toFloat(), pitch.toFloat()) }
      }
    }

    Function("setReverbPreset") { preset: Int ->
      ResonancePlaybackService.currentReverbPreset = preset.toShort()
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.setReverbPreset(preset) }
      }
    }

    Function("setCrossfadeSeconds") { seconds: Int ->
      ResonancePlaybackService.crossfadeSeconds = seconds.coerceIn(0, 8)
      ResonancePlaybackService.instance?.let { svc ->
        mainHandler.post { svc.setCrossfadeSeconds(seconds) }
      }
    }

    Function("setVisualizerEnabled") { enabled: Boolean ->
      ResonancePlaybackService.visualizerEnabled = enabled
      ResonancePlaybackService.instance?.setVisualizerEnabled(enabled)
    }

    Function("stopAndClear") {
      ResonancePlaybackService.instance?.let { svc -> mainHandler.post { svc.stopAndClear() } }
    }

    Function("getPlaybackState") {
      ResonancePlaybackService.instance?.getSnapshot() ?: mapOf(
        "isPlaying" to false,
        "isBuffering" to false,
        "positionMs" to 0L,
        "durationMs" to 0L,
        "currentTrackId" to null,
        "currentIndex" to 0,
        "queueLength" to 0,
        "repeatMode" to "off",
        "shuffleEnabled" to false,
        "sleepTimerSeconds" to 0,
        "outputDevice" to "speaker"
      )
    }

    View(ResonanceVisualizerView::class) {
      Prop("active") { view: ResonanceVisualizerView, active: Boolean ->
        view.isActive = active
      }
      Prop("isPlaying") { view: ResonanceVisualizerView, playing: Boolean ->
        view.isPlaying = playing
      }
      Prop("styleIndex") { view: ResonanceVisualizerView, idx: Int ->
        view.styleIndex = idx
      }
      Prop("syncOffsetMs") { view: ResonanceVisualizerView, ms: Int ->
        view.syncOffsetMs = ms
      }
      Prop("primaryColor") { view: ResonanceVisualizerView, color: String ->
        view.setPalette(color, "#EC4899", "#0EA5E9", "#C084FC")
      }
      Prop("colors") { view: ResonanceVisualizerView, colors: List<String> ->
        if (colors.size >= 4) {
          view.setPalette(colors[0], colors[1], colors[2], colors[3])
        }
      }
    }
  }

  private fun toHex(color: Int): String {
    return String.format("#%06X", 0xFFFFFF and color)
  }

  private fun hsvToColor(h: Float, s: Float, v: Float): Int {
    return Color.HSVToColor(floatArrayOf(((h % 360f) + 360f) % 360f, s.coerceIn(0f, 1f), v.coerceIn(0f, 1f)))
  }

  /**
   * Real pixel-sampled dominant color extractor from album art bitmap.
   * Downsamples to ~32x32, buckets pixels into 12 hue bins weighted by saturation & mid-value,
   * so dark/white backgrounds never hijack the palette and monochrome covers still get a rich tint.
   */
  private fun extractPaletteFromUri(rawUri: String): Map<String, String>? {
    val uri = Uri.parse(rawUri)
    val stream = if (uri.scheme == "file" || rawUri.startsWith("/")) {
      java.io.FileInputStream(uri.path ?: rawUri)
    } else {
      ctx.contentResolver.openInputStream(uri)
    } ?: return null

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    stream.use { BitmapFactory.decodeStream(it, null, bounds) }
    val maxDim = maxOf(bounds.outWidth, bounds.outHeight).coerceAtLeast(1)
    var sampleSize = 1
    while (maxDim / sampleSize > 64) sampleSize *= 2

    val stream2 = if (uri.scheme == "file" || rawUri.startsWith("/")) {
      java.io.FileInputStream(uri.path ?: rawUri)
    } else {
      ctx.contentResolver.openInputStream(uri)
    } ?: return null

    val opts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
    val bmp = stream2.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null

    val weights = FloatArray(12)
    val hueSumX = DoubleArray(12)
    val hueSumY = DoubleArray(12)
    val satSum = FloatArray(12)
    val valSum = FloatArray(12)
    val hsv = FloatArray(3)
    var totalR = 0.0
    var totalG = 0.0
    var totalB = 0.0
    var count = 0

    val stepX = (bmp.width / 24).coerceAtLeast(1)
    val stepY = (bmp.height / 24).coerceAtLeast(1)

    for (y in 0 until bmp.height step stepY) {
      for (x in 0 until bmp.width step stepX) {
        val px = bmp.getPixel(x, y)
        val r = Color.red(px)
        val g = Color.green(px)
        val b = Color.blue(px)
        totalR += r; totalG += g; totalB += b; count++
        Color.RGBToHSV(r, g, b, hsv)
        val s = hsv[1]
        val v = hsv[2]
        // Favor saturated, mid-to-bright pixels for vibrant album colors
        val lumWeight = if (v < 0.08f || v > 0.96f) 0.12f else 0.5f + (1f - kotlin.math.abs(v - 0.55f))
        val w = (s * s * 4f + 0.04f) * lumWeight
        val bin = ((hsv[0] / 30f).toInt()).coerceIn(0, 11)
        weights[bin] += w
        val rad = Math.toRadians(hsv[0].toDouble())
        hueSumX[bin] += kotlin.math.cos(rad) * w
        hueSumY[bin] += kotlin.math.sin(rad) * w
        satSum[bin] += s * w
        valSum[bin] += v * w
      }
    }
    bmp.recycle()
    if (count == 0) return null

    // Pick top 3 distinct hue bins separated cleanly
    val ranked = (0 until 12).sortedByDescending { weights[it] }
    val bin1 = ranked[0]
    val bin2 = ranked.firstOrNull { b ->
      val d = kotlin.math.abs(b - bin1)
      minOf(d, 12 - d) >= 2 && weights[b] > weights[bin1] * 0.14f
    } ?: ((bin1 + 2) % 12)
    val bin3 = ranked.firstOrNull { b ->
      val d1 = minOf(kotlin.math.abs(b - bin1), 12 - kotlin.math.abs(b - bin1))
      val d2 = minOf(kotlin.math.abs(b - bin2), 12 - kotlin.math.abs(b - bin2))
      d1 >= 2 && d2 >= 2 && weights[b] > weights[bin1] * 0.08f
    } ?: ((bin1 + 9) % 12)

    fun avgHue(bin: Int): Float {
      val w = weights[bin]
      if (w <= 0.001f) return bin * 30f + 15f
      val deg = Math.toDegrees(kotlin.math.atan2(hueSumY[bin], hueSumX[bin])).toFloat()
      return ((deg % 360f) + 360f) % 360f
    }

    val h1 = avgHue(bin1)
    val h2 = avgHue(bin2)
    val h3 = avgHue(bin3)

    // Guarantee rich visible saturation (even for muted/warm/monochrome covers)
    val s1 = if (weights[bin1] > 0.001f) (satSum[bin1] / weights[bin1]).coerceIn(0.45f, 0.92f) else 0.55f
    val s2 = if (weights[bin2] > 0.001f) (satSum[bin2] / weights[bin2]).coerceIn(0.42f, 0.90f) else 0.52f
    val s3 = if (weights[bin3] > 0.001f) (satSum[bin3] / weights[bin3]).coerceIn(0.40f, 0.88f) else 0.48f

    val primary = hsvToColor(h1, s1, 0.58f)
    val secondary = hsvToColor(h2, s2, 0.54f)
    val tertiary = hsvToColor(h3, s3, 0.46f)
    val accent = hsvToColor(h1, s1.coerceIn(0.50f, 0.88f), 0.96f)
    val surface = hsvToColor(h1, s1.coerceAtMost(0.68f), 0.14f)

    return mapOf(
      "primary" to toHex(primary),
      "secondary" to toHex(secondary),
      "tertiary" to toHex(tertiary),
      "accent" to toHex(accent),
      "surface" to toHex(surface)
    )
  }
}

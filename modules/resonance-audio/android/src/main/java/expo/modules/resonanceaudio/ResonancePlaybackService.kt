package expo.modules.resonanceaudio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.audiofx.PresetReverb
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.nio.ByteBuffer
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

data class QueueTrackData(
  val id: String,
  val title: String,
  val artist: String,
  val album: String,
  val contentUri: String,
  val artworkUri: String?,
  val durationMs: Long
)

interface PlaybackEventListener {
  fun onPlaybackStateChanged(snapshot: Map<String, Any?>)
  fun onTrackTransition(trackId: String?, index: Int, reason: Int)
  fun onSleepTimerTick(remainingSeconds: Int)
  fun onPlaybackError(trackId: String?, errorCode: String, message: String)
  fun onAudioSpectrum(bands: List<Double>, bass: Double, energy: Double)
}

@OptIn(UnstableApi::class)
class ResonancePlaybackService : MediaSessionService() {
  companion object {
    private const val CHANNEL_ID = "resonance_playback"
    private const val NOTIFICATION_ID = 1001

    @Volatile
    var instance: ResonancePlaybackService? = null
      private set

    @Volatile
    var eventListener: PlaybackEventListener? = null

    @Volatile
    var pendingEnhancementConfig: EnhancementConfig = EnhancementConfig()

    @Volatile
    var pauseOnDisconnect: Boolean = true

    @Volatile
    var currentSpeed: Float = 1.0f

    @Volatile
    var currentPitch: Float = 1.0f

    @Volatile
    var currentReverbPreset: Short = 0

    @Volatile
    var crossfadeSeconds: Int = 0

    @Volatile
    var visualizerEnabled: Boolean = false

    @Volatile
    var activeSpectrumProcessor: SpectrumAudioProcessor? = null
      private set

    fun buildMediaItem(track: QueueTrackData): MediaItem {
      val metaBuilder = MediaMetadata.Builder()
        .setTitle(track.title)
        .setArtist(track.artist)
        .setAlbumTitle(track.album)
      if (!track.artworkUri.isNullOrBlank()) {
        metaBuilder.setArtworkUri(Uri.parse(track.artworkUri))
      }
      return MediaItem.Builder()
        .setMediaId(track.id)
        .setUri(Uri.parse(track.contentUri))
        .setMediaMetadata(metaBuilder.build())
        .build()
    }
  }

  private var mediaSession: MediaSession? = null
  private var player: ExoPlayer? = null
  private var audioEngine: ResonanceAudioEngine? = null
  private var presetReverb: PresetReverb? = null
  private val spectrumProcessor = SpectrumAudioProcessor()

  private val mainHandler = Handler(Looper.getMainLooper())
  private var sleepTimerEndMs: Long = 0L

  @Volatile
  private var latestSnapshot: Map<String, Any?> = mapOf(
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

  private val positionTicker = object : Runnable {
    override fun run() {
      try {
        val exo = player
        // Gentle crossfade envelope when crossfadeSeconds > 0
        if (exo != null && exo.isPlaying && crossfadeSeconds > 0) {
          val fadeMs = crossfadeSeconds * 1000L
          val dur = exo.duration
          val pos = exo.currentPosition
          if (dur > fadeMs * 2 && pos >= 0) {
            val vol = when {
              pos < fadeMs -> (pos.toFloat() / fadeMs.toFloat()).coerceIn(0.12f, 1f)
              dur - pos < fadeMs -> ((dur - pos).toFloat() / fadeMs.toFloat()).coerceIn(0.12f, 1f)
              else -> 1f
            }
            exo.volume = vol
          } else {
            exo.volume = 1f
          }
        } else if (exo != null && exo.volume != 1f) {
          exo.volume = 1f
        }
        emitSnapshot()
        if (sleepTimerEndMs > 0L) {
          val remaining = ((sleepTimerEndMs - System.currentTimeMillis()) / 1000L).toInt()
          if (remaining <= 0) {
            sleepTimerEndMs = 0L
            player?.pause()
            safeNotify { eventListener?.onSleepTimerTick(0) }
          } else {
            safeNotify { eventListener?.onSleepTimerTick(remaining) }
          }
        }
      } catch (t: Throwable) {
        ResonanceLogger.e("Service", "positionTicker error", t)
      }
      val delay = if (player?.isPlaying == true) (if (crossfadeSeconds > 0) 200L else 500L) else 1200L
      mainHandler.postDelayed(this, delay)
    }
  }

  override fun onCreate() {
    super.onCreate()
    ResonanceLogger.init(this)
    ResonanceLogger.i("Service", "ResonancePlaybackService.onCreate()")
    instance = this

    val audioAttributes = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()

    spectrumProcessor.enabled = visualizerEnabled
    spectrumProcessor.playbackSpeed = currentSpeed
    activeSpectrumProcessor = spectrumProcessor

    val renderersFactory = object : DefaultRenderersFactory(this) {
      override fun buildAudioSink(
        context: android.content.Context,
        enableFloatOutput: Boolean,
        enableAudioOutputPlaybackParams: Boolean
      ): AudioSink {
        val baseSink = DefaultAudioSink.Builder(context)
          .setEnableFloatOutput(enableFloatOutput)
          .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams)
          .setAudioProcessors(arrayOf(spectrumProcessor))
          .build()
        return object : ForwardingAudioSink(baseSink) {
          override fun handleBuffer(
            buffer: ByteBuffer,
            presentationTimeUs: Long,
            encodedAccessUnitCount: Int
          ): Boolean {
            if (presentationTimeUs != C.TIME_UNSET) {
              spectrumProcessor.onIncomingBuffer(presentationTimeUs)
            }
            return super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
          }

          override fun getCurrentPositionUs(sourceEnded: Boolean): Long {
            val posUs = super.getCurrentPositionUs(sourceEnded)
            if (posUs != AudioSink.CURRENT_POSITION_NOT_SET) {
              spectrumProcessor.updatePlaybackClock(posUs, SystemClock.elapsedRealtimeNanos())
            }
            return posUs
          }

          override fun flush() {
            spectrumProcessor.onSinkFlush()
            super.flush()
          }

          override fun reset() {
            spectrumProcessor.onSinkFlush()
            super.reset()
          }
        }
      }
    }.setEnableDecoderFallback(true)
    val extractorsFactory = DefaultExtractorsFactory()
    val mediaSourceFactory = DefaultMediaSourceFactory(this, extractorsFactory)

    val exo = ExoPlayer.Builder(this, renderersFactory)
      .setMediaSourceFactory(mediaSourceFactory)
      .setAudioAttributes(audioAttributes, true)
      .setHandleAudioBecomingNoisy(pauseOnDisconnect)
      .setWakeMode(C.WAKE_MODE_LOCAL)
      .build()
    exo.setSeekParameters(SeekParameters.EXACT)

    audioEngine = ResonanceAudioEngine(this).also { engine ->
      engine.updateConfig(pendingEnhancementConfig)
      if (exo.audioSessionId != C.AUDIO_SESSION_ID_UNSET && exo.audioSessionId > 0) {
        engine.attachToSession(exo.audioSessionId)
      }
    }

    exo.addListener(object : Player.Listener {
      override fun onAudioSessionIdChanged(audioSessionId: Int) {
        ResonanceLogger.i("Service", "onAudioSessionIdChanged=$audioSessionId")
        if (audioSessionId > 0) {
          audioEngine?.attachToSession(audioSessionId)
          attachReverb(audioSessionId)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        ResonanceLogger.i("Service", "onIsPlayingChanged=$isPlaying pos=${exo.currentPosition}ms")
        emitSnapshot()
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        val stateName = when (playbackState) {
          Player.STATE_IDLE -> "IDLE"
          Player.STATE_BUFFERING -> "BUFFERING"
          Player.STATE_READY -> "READY"
          Player.STATE_ENDED -> "ENDED"
          else -> "UNKNOWN($playbackState)"
        }
        ResonanceLogger.i("Service", "onPlaybackStateChanged=$stateName")
        emitSnapshot()
      }

      override fun onRepeatModeChanged(repeatMode: Int) {
        emitSnapshot()
      }

      override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) {
        emitSnapshot()
      }

      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        ResonanceLogger.i("Service", "onMediaItemTransition id=${mediaItem?.mediaId} idx=${exo.currentMediaItemIndex} reason=$reason")
        val meta = mediaItem?.mediaMetadata
        if (meta != null) {
          promoteToForeground(
            meta.title?.toString() ?: "Resonance",
            meta.artist?.toString() ?: "Unknown Artist"
          )
        }
        safeNotify {
          eventListener?.onTrackTransition(mediaItem?.mediaId, exo.currentMediaItemIndex, reason)
        }
        emitSnapshot()
      }

      override fun onPlayerError(error: PlaybackException) {
        val codeName = error.errorCodeName
        ResonanceLogger.e("Service", "ExoPlayer error code=$codeName: ${error.message}", error)
        val friendlyMessage = when (error.errorCode) {
          PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
          PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
          PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE,
          PlaybackException.ERROR_CODE_IO_UNSPECIFIED,
          PlaybackException.ERROR_CODE_DECODING_FAILED,
          PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED ->
            "Couldn't play this file yet — it may still be downloading or corrupted."
          else -> error.message ?: "Playback error ($codeName)"
        }
        val trackId = exo.currentMediaItem?.mediaId
        safeNotify {
          eventListener?.onPlaybackError(trackId, codeName, friendlyMessage)
        }
        emitSnapshot()
      }
    })

    player = exo

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pendingIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else null

    val sessionBuilder = MediaSession.Builder(this, exo)
    if (pendingIntent != null) {
      sessionBuilder.setSessionActivity(pendingIntent)
    }
    mediaSession = sessionBuilder.build()

    ensureNotificationChannel()
    promoteToForeground("Resonance", "Ready to play")

    mainHandler.post(positionTicker)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val currentMeta = player?.currentMediaItem?.mediaMetadata
    promoteToForeground(
      currentMeta?.title?.toString() ?: "Resonance",
      currentMeta?.artist?.toString() ?: "Offline Music Player"
    )
    return super.onStartCommand(intent, flags, startId)
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      try {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
          val channel = NotificationChannel(
            CHANNEL_ID,
            "Music Playback",
            NotificationManager.IMPORTANCE_LOW
          ).apply {
            description = "Controls for Resonance offline playback"
            setShowBadge(false)
          }
          nm.createNotificationChannel(channel)
        }
      } catch (t: Throwable) {
        ResonanceLogger.w("Service", "Failed creating notification channel", t)
      }
    }
  }

  private fun buildNotification(title: String, artist: String): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else null

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(artist)
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setOngoing(player?.isPlaying == true)
      .setOnlyAlertOnce(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)

    if (contentIntent != null) {
      builder.setContentIntent(contentIntent)
    }
    return builder.build()
  }

  private fun promoteToForeground(title: String, artist: String) {
    try {
      ensureNotificationChannel()
      val notification = buildNotification(title, artist)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (t: Throwable) {
      ResonanceLogger.e("Service", "startForeground failed", t)
    }
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
    return mediaSession
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    ResonanceLogger.i("Service", "onTaskRemoved")
    val p = player
    if (p == null || !p.playWhenReady || p.mediaItemCount == 0) {
      stopSelf()
    }
  }

  override fun onDestroy() {
    ResonanceLogger.i("Service", "ResonancePlaybackService.onDestroy()")
    mainHandler.removeCallbacksAndMessages(null)
    try { presetReverb?.release() } catch (_: Throwable) {}
    presetReverb = null
    audioEngine?.releaseEffects()
    audioEngine = null
    mediaSession?.run {
      player.release()
      release()
    }
    mediaSession = null
    player = null
    if (instance === this) {
      activeSpectrumProcessor = null
      instance = null
    }
    super.onDestroy()
  }

  private fun attachReverb(sessionId: Int) {
    try {
      presetReverb?.release()
      presetReverb = PresetReverb(0, sessionId).apply {
        preset = currentReverbPreset
        enabled = currentReverbPreset > 0
      }
    } catch (t: Throwable) {
      ResonanceLogger.w("Service", "PresetReverb attach failed", t)
    }
  }

  fun setPlaybackSpeedPitch(speed: Float, pitch: Float) {
    currentSpeed = speed.coerceIn(0.5f, 2.0f)
    currentPitch = pitch.coerceIn(0.5f, 2.0f)
    spectrumProcessor.playbackSpeed = currentSpeed
    player?.playbackParameters = PlaybackParameters(currentSpeed, currentPitch)
    ResonanceLogger.i("Service", "PlaybackParameters speed=$currentSpeed pitch=$currentPitch")
  }

  fun setReverbPreset(preset: Int) {
    currentReverbPreset = preset.coerceIn(0, 6).toShort()
    try {
      presetReverb?.let { r ->
        r.preset = currentReverbPreset
        r.enabled = currentReverbPreset > 0
      }
    } catch (t: Throwable) {
      ResonanceLogger.w("Service", "setReverbPreset failed", t)
    }
  }

  fun setCrossfadeSeconds(seconds: Int) {
    crossfadeSeconds = seconds.coerceIn(0, 8)
    if (crossfadeSeconds == 0) player?.volume = 1f
  }

  fun setVisualizerEnabled(enabled: Boolean) {
    visualizerEnabled = enabled
    spectrumProcessor.enabled = enabled
  }

  private fun safeNotify(block: () -> Unit) {
    try {
      block()
    } catch (t: Throwable) {
      ResonanceLogger.w("Service", "Event listener error (UI likely detached)", t)
    }
  }

  private fun toMediaItem(track: QueueTrackData): MediaItem = buildMediaItem(track)

  fun setPreparedQueueAndPlay(
    items: List<MediaItem>,
    startIndex: Int,
    startPositionMs: Long,
    firstTitle: String,
    firstArtist: String
  ) {
    val exo = player ?: return
    val safeIndex = startIndex.coerceIn(0, (items.size - 1).coerceAtLeast(0))
    ResonanceLogger.i("Service", "setPreparedQueueAndPlay count=${items.size} startIndex=$safeIndex title='$firstTitle'")
    promoteToForeground(firstTitle, firstArtist)
    exo.setMediaItems(items, safeIndex, startPositionMs.coerceAtLeast(0L))
    exo.prepare()
    exo.play()
    emitSnapshot()
  }

  fun setQueueAndPlay(tracks: List<QueueTrackData>, startIndex: Int, startPositionMs: Long) {
    val exo = player ?: return
    val items = tracks.map(::toMediaItem)
    val safeIndex = startIndex.coerceIn(0, (items.size - 1).coerceAtLeast(0))
    val first = tracks.getOrNull(safeIndex)
    ResonanceLogger.i("Service", "setQueueAndPlay count=${items.size} startIndex=$safeIndex title='${first?.title}'")
    promoteToForeground(first?.title ?: "Resonance", first?.artist ?: "Unknown Artist")
    exo.setMediaItems(items, safeIndex, startPositionMs.coerceAtLeast(0L))
    exo.prepare()
    exo.play()
    emitSnapshot()
  }

  fun updateQueue(tracks: List<QueueTrackData>) {
    val exo = player ?: return
    val currentId = exo.currentMediaItem?.mediaId
    val currentPos = exo.currentPosition
    val wasPlaying = exo.playWhenReady
    val items = tracks.map(::toMediaItem)
    val newIdx = items.indexOfFirst { it.mediaId == currentId }.coerceAtLeast(0)
    exo.setMediaItems(items, newIdx, currentPos)
    exo.playWhenReady = wasPlaying
    emitSnapshot()
  }

  fun addToQueueNext(track: QueueTrackData) {
    val exo = player ?: return
    val insertIndex = (exo.currentMediaItemIndex + 1).coerceAtMost(exo.mediaItemCount)
    exo.addMediaItem(insertIndex, toMediaItem(track))
    emitSnapshot()
  }

  fun addToQueueEnd(track: QueueTrackData) {
    val exo = player ?: return
    exo.addMediaItem(toMediaItem(track))
    emitSnapshot()
  }

  fun play() {
    val exo = player ?: return
    if (exo.mediaItemCount == 0) {
      emitSnapshot()
      return
    }
    if (exo.playbackState == Player.STATE_IDLE) {
      ResonanceLogger.i("Service", "play() from STATE_IDLE -> prepare() + play()")
      exo.prepare()
    } else if (exo.playbackState == Player.STATE_ENDED) {
      ResonanceLogger.i("Service", "play() from STATE_ENDED -> seekTo(0) + prepare() + play()")
      exo.seekTo(0L)
      exo.prepare()
    }
    exo.playWhenReady = true
    exo.play()
    val meta = exo.currentMediaItem?.mediaMetadata
    if (meta != null) {
      promoteToForeground(
        meta.title?.toString() ?: "Resonance",
        meta.artist?.toString() ?: "Unknown Artist"
      )
    }
    emitSnapshot()
  }

  fun pause() {
    player?.pause()
    emitSnapshot()
  }

  fun togglePlayPause() {
    val exo = player ?: return
    if (exo.isPlaying && exo.playbackState == Player.STATE_READY) {
      exo.pause()
      emitSnapshot()
    } else {
      play()
    }
  }
  fun seekTo(positionMs: Long) {
    val exo = player ?: return
    val dur = exo.duration
    val target = if (dur > 0L) positionMs.coerceIn(0L, dur) else positionMs.coerceAtLeast(0L)
    if (exo.playbackState == Player.STATE_READY && !exo.isCurrentMediaItemSeekable) {
      ResonanceLogger.w("Service", "seekTo($target) called on non-seekable track id=${exo.currentMediaItem?.mediaId}")
      safeNotify {
        eventListener?.onPlaybackError(
          exo.currentMediaItem?.mediaId,
          "UNSEEKABLE",
          "This audio file doesn't contain seek info (missing duration/index)."
        )
      }
      emitSnapshot()
      return
    }
    exo.seekTo(target)
    emitSnapshot()
  }
  fun skipToNext() {
    val exo = player ?: return
    if (exo.hasNextMediaItem()) exo.seekToNextMediaItem()
    emitSnapshot()
  }
  fun skipToPrevious() {
    val exo = player ?: return
    if (exo.currentPosition > 3000L || !exo.hasPreviousMediaItem()) {
      exo.seekTo(0L)
    } else {
      exo.seekToPreviousMediaItem()
    }
    emitSnapshot()
  }
  fun skipToIndex(index: Int) {
    val exo = player ?: return
    if (index in 0 until exo.mediaItemCount) {
      exo.seekToDefaultPosition(index)
      exo.play()
      emitSnapshot()
    }
  }
  fun setRepeatMode(mode: String) {
    val exo = player ?: return
    exo.repeatMode = when (mode) {
      "one" -> Player.REPEAT_MODE_ONE
      "all" -> Player.REPEAT_MODE_ALL
      else -> Player.REPEAT_MODE_OFF
    }
    emitSnapshot()
  }
  fun setShuffleEnabled(enabled: Boolean) {
    player?.shuffleModeEnabled = enabled
    emitSnapshot()
  }
  fun setPauseOnDisconnectFlag(enabled: Boolean) {
    pauseOnDisconnect = enabled
    player?.setHandleAudioBecomingNoisy(enabled)
  }
  fun setSleepTimer(minutes: Int) {
    if (minutes <= 0) {
      sleepTimerEndMs = 0L
      safeNotify { eventListener?.onSleepTimerTick(0) }
    } else {
      sleepTimerEndMs = System.currentTimeMillis() + minutes * 60_000L
      safeNotify { eventListener?.onSleepTimerTick(minutes * 60) }
    }
  }
  fun stopAndClear() {
    val exo = player ?: return
    exo.stop()
    exo.clearMediaItems()
    sleepTimerEndMs = 0L
    emitSnapshot()
  }

  fun applyEnhancementConfig(cfg: EnhancementConfig): Boolean {
    pendingEnhancementConfig = cfg
    return audioEngine?.updateConfig(cfg) ?: false
  }

  fun getEnhancementSupport(): Map<String, Any> {
    return audioEngine?.getSupportInfo() ?: mapOf(
      "supportsDynamicsProcessing" to (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P),
      "usingDynamicsProcessing" to false,
      "apiLevel" to android.os.Build.VERSION.SDK_INT,
      "audioSessionId" to 0,
      "outputDevice" to "speaker"
    )
  }

  fun getSnapshot(): Map<String, Any?> {
    // Return thread-safe cached snapshot when called off main thread (e.g. from Expo JS thread)
    if (Looper.myLooper() != Looper.getMainLooper()) {
      return latestSnapshot
    }
    return buildSnapshotOnMain()
  }

  private fun buildSnapshotOnMain(): Map<String, Any?> {
    val exo = player
    val repeatStr = when (exo?.repeatMode) {
      Player.REPEAT_MODE_ONE -> "one"
      Player.REPEAT_MODE_ALL -> "all"
      else -> "off"
    }
    val remainingSleep = if (sleepTimerEndMs > 0L) {
      ((sleepTimerEndMs - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L).toInt()
    } else 0

    val snap = mapOf(
      "isPlaying" to (exo?.isPlaying ?: false),
      "isBuffering" to (exo?.playbackState == Player.STATE_BUFFERING),
      "positionMs" to (exo?.currentPosition ?: 0L),
      "durationMs" to (exo?.duration?.takeIf { it > 0 } ?: 0L),
      "currentTrackId" to exo?.currentMediaItem?.mediaId,
      "currentIndex" to (exo?.currentMediaItemIndex ?: 0),
      "queueLength" to (exo?.mediaItemCount ?: 0),
      "repeatMode" to repeatStr,
      "shuffleEnabled" to (exo?.shuffleModeEnabled ?: false),
      "sleepTimerSeconds" to remainingSleep,
      "outputDevice" to (audioEngine?.getOutputDeviceType() ?: "speaker")
    )
    latestSnapshot = snap
    // Keep home screen widget synced with current track & play state
    try {
      val meta = exo?.currentMediaItem?.mediaMetadata
      ResonanceWidgetProvider.pushState(
        this,
        meta?.title?.toString() ?: "Resonance",
        meta?.artist?.toString() ?: "Tap to play",
        exo?.isPlaying ?: false
      )
    } catch (_: Throwable) {}
    return snap
  }

  private fun emitSnapshot() {
    safeNotify {
      eventListener?.onPlaybackStateChanged(buildSnapshotOnMain())
    }
  }
}

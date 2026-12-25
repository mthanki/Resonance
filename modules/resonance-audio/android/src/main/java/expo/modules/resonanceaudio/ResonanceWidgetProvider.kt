package expo.modules.resonanceaudio

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

class ResonanceWidgetProvider : AppWidgetProvider() {
  companion object {
    const val ACTION_TOGGLE_PLAY = "com.resonance.musicplayer.WIDGET_TOGGLE_PLAY"
    const val ACTION_NEXT = "com.resonance.musicplayer.WIDGET_NEXT"
    const val ACTION_PREV = "com.resonance.musicplayer.WIDGET_PREV"

    @Volatile private var lastTitle: String = "Resonance"
    @Volatile private var lastArtist: String = "Tap to open player"
    @Volatile private var lastPlaying: Boolean = false

    fun pushState(context: Context, title: String, artist: String, isPlaying: Boolean) {
      lastTitle = title
      lastArtist = artist
      lastPlaying = isPlaying
      val mgr = AppWidgetManager.getInstance(context) ?: return
      val cn = ComponentName(context, ResonanceWidgetProvider::class.java)
      val ids = mgr.getAppWidgetIds(cn)
      if (ids == null || ids.isEmpty()) return
      for (id in ids) {
        updateSingleWidget(context, mgr, id)
      }
    }

    private fun pendingBroadcast(context: Context, action: String, reqCode: Int): PendingIntent {
      val intent = Intent(context, ResonanceWidgetProvider::class.java).apply {
        this.action = action
      }
      return PendingIntent.getBroadcast(
        context,
        reqCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    private fun updateSingleWidget(context: Context, mgr: AppWidgetManager, widgetId: Int) {
      val views = RemoteViews(context.packageName, R.layout.resonance_widget)
      views.setTextViewText(R.id.widget_title, lastTitle)
      views.setTextViewText(R.id.widget_artist, lastArtist)
      views.setImageViewResource(
        R.id.widget_play,
        if (lastPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
      )
      views.setOnClickPendingIntent(R.id.widget_prev, pendingBroadcast(context, ACTION_PREV, 10))
      views.setOnClickPendingIntent(R.id.widget_play, pendingBroadcast(context, ACTION_TOGGLE_PLAY, 11))
      views.setOnClickPendingIntent(R.id.widget_next, pendingBroadcast(context, ACTION_NEXT, 12))

      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      if (launch != null) {
        val openPi = PendingIntent.getActivity(
          context,
          13,
          launch,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_root, openPi)
      }
      mgr.updateAppWidget(widgetId, views)
    }
  }

  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) {
      updateSingleWidget(context, appWidgetManager, id)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    val svc = ResonancePlaybackService.instance
    when (intent.action) {
      ACTION_TOGGLE_PLAY -> {
        if (svc != null) {
          svc.togglePlayPause()
        } else {
          context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(it)
          }
        }
      }
      ACTION_NEXT -> svc?.skipToNext()
      ACTION_PREV -> svc?.skipToPrevious()
    }
  }
}

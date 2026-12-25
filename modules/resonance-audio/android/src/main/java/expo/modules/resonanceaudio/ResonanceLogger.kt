package expo.modules.resonanceaudio

import android.content.Context
import android.util.Log
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Centralized debug logger for Resonance native Android code.
 * Writes to both Logcat (tag: "Resonance") AND a persistent rotating file
 * (filesDir/resonance_debug.log) so crashes can be inspected even after restart.
 */
object ResonanceLogger {
  private const val TAG = "Resonance"
  private const val LOG_FILE_NAME = "resonance_debug.log"
  private const val MAX_BYTES = 256 * 1024 // 256 KB rolling cap

  @Volatile
  private var logFile: File? = null
  @Volatile
  private var crashHandlerInstalled = false

  private val dateFmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US)

  fun init(context: Context) {
    if (logFile == null) {
      logFile = File(context.applicationContext.filesDir, LOG_FILE_NAME)
    }
    if (!crashHandlerInstalled) {
      crashHandlerInstalled = true
      val previous = Thread.getDefaultUncaughtExceptionHandler()
      Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
        try {
          e("CRASH", "Uncaught exception on thread '${thread.name}'", throwable)
        } catch (_: Throwable) {}
        previous?.uncaughtException(thread, throwable)
      }
      i("Logger", "Initialized persistent log at ${logFile?.absolutePath}")
    }
  }

  fun i(component: String, message: String) {
    Log.i(TAG, "[$component] $message")
    appendToFile("I", component, message)
  }

  fun w(component: String, message: String, error: Throwable? = null) {
    Log.w(TAG, "[$component] $message", error)
    val extra = error?.let { "\n${stackTraceString(it)}" } ?: ""
    appendToFile("W", component, "$message$extra")
  }

  fun e(component: String, message: String, error: Throwable? = null) {
    Log.e(TAG, "[$component] $message", error)
    val extra = error?.let { "\n${stackTraceString(it)}" } ?: ""
    appendToFile("E", component, "$message$extra")
  }

  @Synchronized
  private fun appendToFile(level: String, component: String, message: String) {
    val file = logFile ?: return
    try {
      val ts = dateFmt.format(Date())
      val line = "$ts $level/$component: $message\n"
      if (file.exists() && file.length() > MAX_BYTES) {
        val text = file.readText()
        val keep = text.takeLast(MAX_BYTES / 2)
        file.writeText("--- log rotated ---\n$keep")
      }
      file.appendText(line)
    } catch (_: Throwable) {}
  }

  @Synchronized
  fun readLogs(): String {
    val file = logFile ?: return "Logger not initialized yet."
    return try {
      if (!file.exists()) "No logs recorded yet." else file.readText()
    } catch (t: Throwable) {
      "Failed reading logs: ${t.message}"
    }
  }

  @Synchronized
  fun clearLogs() {
    val file = logFile ?: return
    try {
      if (file.exists()) file.writeText("")
    } catch (_: Throwable) {}
  }

  private fun stackTraceString(t: Throwable): String {
    val sw = StringWriter()
    t.printStackTrace(PrintWriter(sw))
    return sw.toString()
  }
}

package expo.modules.resonanceaudio

import android.content.ContentUris
import android.content.Context
import android.database.ContentObserver
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Log
import android.util.Size
import androidx.documentfile.provider.DocumentFile
import java.io.File
import java.io.FileOutputStream

class MediaStoreScanner(private val context: Context) {
  companion object {
    private const val TAG = "MediaStoreScanner"
    private val AUDIO_EXTENSIONS = setOf(
      "mp3", "flac", "m4a", "aac", "ogg", "opus", "wav", "alac", "wma", "aiff", "mka"
    )
  }

  private var observer: ContentObserver? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private var debounceRunnable: Runnable? = null

  fun scanMediaStore(minDurationMs: Long, excludedFolders: Set<String>): List<Map<String, Any?>> {
    val results = mutableListOf<Map<String, Any?>>()
    val collection: Uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
    } else {
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    }

    val projection = mutableListOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.Media.TITLE,
      MediaStore.Audio.Media.ARTIST,
      MediaStore.Audio.Media.ALBUM,
      MediaStore.Audio.Media.ALBUM_ID,
      MediaStore.Audio.Media.DURATION,
      MediaStore.Audio.Media.DATE_ADDED,
      MediaStore.Audio.Media.DATE_MODIFIED,
      MediaStore.Audio.Media.SIZE,
      MediaStore.Audio.Media.MIME_TYPE,
      MediaStore.Audio.Media.TRACK,
      MediaStore.Audio.Media.YEAR,
      MediaStore.Audio.Media.DATA
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      projection.add(MediaStore.Audio.Media.RELATIVE_PATH)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      projection.add(MediaStore.Audio.Media.BITRATE)
    }

    val selection = "${MediaStore.Audio.Media.DURATION} >= ? AND (${MediaStore.Audio.Media.IS_MUSIC} != 0 OR ${MediaStore.Audio.Media.MIME_TYPE} LIKE 'audio/%')"
    val selectionArgs = arrayOf(minDurationMs.coerceAtLeast(0L).toString())
    val sortOrder = "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC"

    try {
      context.contentResolver.query(
        collection,
        projection.toTypedArray(),
        selection,
        selectionArgs,
        sortOrder
      )?.use { cursor ->
        val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
        val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
        val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
        val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
        val albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
        val durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
        val dateAddedCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED)
        val dateModCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED)
        val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
        val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
        val trackCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
        val yearCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR)
        val dataCol = cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
        val relPathCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          cursor.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH)
        } else -1
        val bitrateCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          cursor.getColumnIndex(MediaStore.Audio.Media.BITRATE)
        } else -1

        while (cursor.moveToNext()) {
          val id = cursor.getLong(idCol)
          val duration = cursor.getLong(durationCol)
          if (duration < minDurationMs) continue

          val dataPath = if (dataCol >= 0) cursor.getString(dataCol) ?: "" else ""
          val relPath = if (relPathCol >= 0) cursor.getString(relPathCol) ?: "" else ""
          val folderPath = when {
            dataPath.isNotBlank() -> File(dataPath).parent ?: ""
            relPath.isNotBlank() -> relPath.trimEnd('/')
            else -> ""
          }

          // Skip excluded folders (e.g. Ringtones, Notifications, WhatsApp Voice Notes)
          val normalizedFolder = folderPath.lowercase()
          if (excludedFolders.any { ex -> normalizedFolder.contains(ex.lowercase()) }) {
            continue
          }

          val folderName = folderPath.substringAfterLast('/').ifBlank { "Storage" }
          val rawTitle = cursor.getString(titleCol)?.trim().orEmpty()
          val fallbackName = dataPath.substringAfterLast('/').substringBeforeLast('.')
          val title = rawTitle.ifBlank { fallbackName.ifBlank { "Unknown Track" } }
          val artist = cleanMetadata(cursor.getString(artistCol), "Unknown Artist")
          val album = cleanMetadata(cursor.getString(albumCol), "Unknown Album")
          val albumId = cursor.getLong(albumIdCol)
          val contentUri = ContentUris.withAppendedId(collection, id).toString()
          val mimeType = cursor.getString(mimeCol) ?: "audio/*"
          val size = cursor.getLong(sizeCol)
          val dateAdded = cursor.getLong(dateAddedCol) * 1000L
          val dateModified = cursor.getLong(dateModCol) * 1000L
          val rawTrack = cursor.getInt(trackCol)
          val trackNumber = if (rawTrack >= 1000) rawTrack % 1000 else rawTrack
          val year = cursor.getInt(yearCol)
          val bitrate = if (bitrateCol >= 0) {
            val b = cursor.getInt(bitrateCol)
            if (b > 0) b / 1000 else estimateBitrateKbps(size, duration)
          } else {
            estimateBitrateKbps(size, duration)
          }

          results.add(
            mapOf(
              "id" to "ms_$id",
              "mediaStoreId" to id.toString(),
              "title" to title,
              "artist" to artist,
              "album" to album,
              "albumId" to albumId.toString(),
              "durationMs" to duration,
              "dateAdded" to dateAdded,
              "dateModified" to dateModified,
              "sizeBytes" to size,
              "mimeType" to mimeType,
              "format" to formatLabel(mimeType, dataPath),
              "bitrateKbps" to bitrate,
              "trackNumber" to trackNumber,
              "year" to year,
              "folderPath" to folderPath,
              "folderName" to folderName,
              "contentUri" to contentUri,
              "source" to "mediastore"
            )
          )
        }
      }
    } catch (e: Throwable) {
      Log.e(TAG, "Error scanning MediaStore", e)
      throw e
    }
    return results
  }

  /**
   * Scans a user-selected SAF directory tree (useful for folders hidden by .nomedia).
   */
  fun scanSafTree(treeUriString: String, minDurationMs: Long): List<Map<String, Any?>> {
    val results = mutableListOf<Map<String, Any?>>()
    val treeUri = Uri.parse(treeUriString)
    val root = DocumentFile.fromTreeUri(context, treeUri) ?: return results
    val rootName = root.name ?: "Custom Folder"
    walkDocumentTree(root, rootName, minDurationMs, results)
    return results
  }

  private fun walkDocumentTree(
    dir: DocumentFile,
    folderPath: String,
    minDurationMs: Long,
    out: MutableList<Map<String, Any?>>
  ) {
    val children = try { dir.listFiles() } catch (_: Throwable) { return }
    for (file in children) {
      if (file.isDirectory) {
        val nextName = file.name ?: "Subfolder"
        walkDocumentTree(file, "$folderPath/$nextName", minDurationMs, out)
      } else if (file.isFile) {
        val name = file.name ?: continue
        val ext = name.substringAfterLast('.', "").lowercase()
        val mime = file.type ?: ""
        if (!mime.startsWith("audio/") && ext !in AUDIO_EXTENSIONS) continue

        val uri = file.uri
        val retriever = MediaMetadataRetriever()
        try {
          retriever.setDataSource(context, uri)
          val durationMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
          if (durationMs < minDurationMs) continue
          val title = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)?.trim()
            ?.takeIf { it.isNotBlank() } ?: name.substringBeforeLast('.')
          val artist = cleanMetadata(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST), "Unknown Artist")
          val album = cleanMetadata(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM), "Unknown Album")
          val year = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR)?.toIntOrNull() ?: 0
          val trackNum = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER)
            ?.substringBefore('/')?.toIntOrNull() ?: 0
          val bitrate = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)
            ?.toIntOrNull()?.div(1000) ?: estimateBitrateKbps(file.length(), durationMs)
          val stableId = "saf_${uri.toString().hashCode().toUInt()}"
          val now = file.lastModified().takeIf { it > 0 } ?: System.currentTimeMillis()
          out.add(
            mapOf(
              "id" to stableId,
              "mediaStoreId" to stableId,
              "title" to title,
              "artist" to artist,
              "album" to album,
              "albumId" to "saf_${album.hashCode().toUInt()}",
              "durationMs" to durationMs,
              "dateAdded" to now,
              "dateModified" to now,
              "sizeBytes" to file.length(),
              "mimeType" to mime.ifBlank { "audio/$ext" },
              "format" to formatLabel(mime, name),
              "bitrateKbps" to bitrate,
              "trackNumber" to trackNum,
              "year" to year,
              "folderPath" to folderPath,
              "folderName" to folderPath.substringAfterLast('/'),
              "contentUri" to uri.toString(),
              "source" to "saf"
            )
          )
        } catch (e: Throwable) {
          Log.w(TAG, "Skipping unreadable SAF file: $name", e)
        } finally {
          try { retriever.release() } catch (_: Throwable) {}
        }
      }
    }
  }

  /**
   * Lazily extracts FULL-RESOLUTION embedded album art into cacheDir/album_art/<trackId>_hq.jpg
   * and returns a file:// URI string, or null if no artwork exists.
   * Prefers raw embeddedPicture bytes so high-res artwork is never downscaled to 512px.
   */
  fun getOrExtractAlbumArt(contentUriString: String, trackId: String): String? {
    val artDir = File(context.cacheDir, "album_art").apply { mkdirs() }
    val safeName = trackId.replace(Regex("[^a-zA-Z0-9_-]"), "_")
    val target = File(artDir, "${safeName}_hq.jpg")
    val emptyMarker = File(artDir, "${safeName}_hq.none")
    if (target.exists() && target.length() > 0) return Uri.fromFile(target).toString()
    if (emptyMarker.exists()) return null

    val uri = Uri.parse(contentUriString)
    // 1. Try full-resolution raw embedded picture bytes first (lossless quality, zero resize!)
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      val bytes = retriever.embeddedPicture
      if (bytes != null && bytes.isNotEmpty()) {
        FileOutputStream(target).use { it.write(bytes) }
        return Uri.fromFile(target).toString()
      }
    } catch (_: Throwable) {
      // Fall back to MediaStore thumbnail below
    } finally {
      try { retriever.release() } catch (_: Throwable) {}
    }

    // 2. Fallback: high-res MediaStore thumbnail (1024x1024 at quality 95)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && contentUriString.startsWith("content://media/")) {
      try {
        val bitmap: Bitmap = context.contentResolver.loadThumbnail(uri, Size(1024, 1024), null)
        FileOutputStream(target).use { out ->
          bitmap.compress(Bitmap.CompressFormat.JPEG, 95, out)
        }
        bitmap.recycle()
        return Uri.fromFile(target).toString()
      } catch (_: Throwable) {
        // No artwork available
      }
    }

    try { emptyMarker.createNewFile() } catch (_: Throwable) {}
    return null
  }

  fun startObserver(onChange: () -> Unit) {
    stopObserver()
    observer = object : ContentObserver(mainHandler) {
      override fun onChange(selfChange: Boolean) {
        debounceRunnable?.let { mainHandler.removeCallbacks(it) }
        val r = Runnable { onChange() }
        debounceRunnable = r
        mainHandler.postDelayed(r, 2000L)
      }
    }
    try {
      context.contentResolver.registerContentObserver(
        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
        true,
        observer!!
      )
    } catch (e: Throwable) {
      Log.w(TAG, "Failed registering MediaStore ContentObserver", e)
    }
  }

  fun stopObserver() {
    debounceRunnable?.let { mainHandler.removeCallbacks(it) }
    debounceRunnable = null
    observer?.let {
      try { context.contentResolver.unregisterContentObserver(it) } catch (_: Throwable) {}
    }
    observer = null
  }

  private fun cleanMetadata(raw: String?, fallback: String): String {
    val trimmed = raw?.trim().orEmpty()
    return if (trimmed.isBlank() || trimmed.equals("<unknown>", ignoreCase = true)) fallback else trimmed
  }

  private fun estimateBitrateKbps(sizeBytes: Long, durationMs: Long): Int {
    if (sizeBytes <= 0 || durationMs <= 0) return 0
    return ((sizeBytes * 8L) / durationMs).toInt()
  }

  private fun formatLabel(mime: String, pathOrName: String): String {
    val ext = pathOrName.substringAfterLast('.', "").uppercase()
    if (ext.length in 2..5 && ext.all { it.isLetterOrDigit() }) return ext
    return when {
      mime.contains("flac", true) -> "FLAC"
      mime.contains("mpeg", true) || mime.contains("mp3", true) -> "MP3"
      mime.contains("mp4", true) || mime.contains("aac", true) || mime.contains("m4a", true) -> "M4A"
      mime.contains("ogg", true) || mime.contains("opus", true) -> "OPUS"
      mime.contains("wav", true) -> "WAV"
      else -> "AUDIO"
    }
  }
}

package expo.modules.resonanceaudio

import android.content.ContentUris
import android.content.Context
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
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
import java.security.MessageDigest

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
      projection.add(MediaStore.Audio.Media.GENRE)
      projection.add(MediaStore.Audio.Media.ALBUM_ARTIST)
      projection.add(MediaStore.Audio.Media.COMPOSER)
    }

    val pendingClause = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      " AND (${MediaStore.Audio.Media.IS_PENDING} = 0 OR ${MediaStore.Audio.Media.IS_PENDING} IS NULL)"
    } else ""
    val selection = "(${MediaStore.Audio.Media.DURATION} >= ? OR ${MediaStore.Audio.Media.DURATION} IS NULL) AND (${MediaStore.Audio.Media.IS_MUSIC} != 0 OR ${MediaStore.Audio.Media.MIME_TYPE} LIKE 'audio/%')$pendingClause"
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
        val genreCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          cursor.getColumnIndex(MediaStore.Audio.Media.GENRE)
        } else -1
        val albumArtistCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM_ARTIST)
        } else -1
        val composerCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          cursor.getColumnIndex(MediaStore.Audio.Media.COMPOSER)
        } else -1

        while (cursor.moveToNext()) {
          val id = cursor.getLong(idCol)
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

          val mimeType = cursor.getString(mimeCol) ?: "audio/*"
          val contentUri = ContentUris.withAppendedId(collection, id).toString()
          var duration = if (cursor.isNull(durationCol)) 0L else cursor.getLong(durationCol)
          if (duration <= 0L) {
            // MediaStore leaves duration=NULL both for pre-allocated downloads (all zeros)
            // and for some valid Hi-Res FLAC files. Quickly skip zero-filled files and
            // probe real duration only for files with a valid audio header.
            val probed = probeDurationIfReady(contentUri, mimeType, dataPath)
            if (probed == null || probed < minDurationMs) continue
            duration = probed
          } else if (duration < minDurationMs) {
            continue
          }

          val folderName = folderPath.substringAfterLast('/').ifBlank { "Storage" }
          val rawTitle = cursor.getString(titleCol)?.trim().orEmpty()
          val fallbackName = dataPath.substringAfterLast('/').substringBeforeLast('.')
          val title = rawTitle.ifBlank { fallbackName.ifBlank { "Unknown Track" } }
          val artist = cleanMetadata(cursor.getString(artistCol), "Unknown Artist")
          val album = cleanMetadata(cursor.getString(albumCol), "Unknown Album")
          val albumId = cursor.getLong(albumIdCol)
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
          val genre = if (genreCol >= 0 && !cursor.isNull(genreCol)) cursor.getString(genreCol)?.trim().orEmpty() else ""
          val albumArtist = if (albumArtistCol >= 0 && !cursor.isNull(albumArtistCol)) cursor.getString(albumArtistCol)?.trim().orEmpty() else ""
          val composer = if (composerCol >= 0 && !cursor.isNull(composerCol)) cursor.getString(composerCol)?.trim().orEmpty() else ""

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
              "genre" to genre,
              "albumArtist" to albumArtist,
              "composer" to composer,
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
          val genre = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE)?.trim().orEmpty()
          val albumArtist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST)?.trim().orEmpty()
          val composer = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_COMPOSER)?.trim().orEmpty()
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
              "genre" to genre,
              "albumArtist" to albumArtist,
              "composer" to composer,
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
   * Lazily extracts embedded album art into cacheDir/album_art/, deduplicated by SHA-256 hash
   * and resized to max 1024px JPEG (q86) so multi-MB album covers aren't duplicated per track.
   */
  fun getOrExtractAlbumArt(contentUriString: String, trackId: String): String? {
    val artDir = File(context.cacheDir, "album_art").apply { mkdirs() }
    val safeName = trackId.replace(Regex("[^a-zA-Z0-9_-]"), "_")
    val target = File(artDir, "${safeName}_hq.jpg")
    val emptyMarker = File(artDir, "${safeName}_hq.none")
    if (target.exists() && target.length() > 0) return Uri.fromFile(target).toString()
    if (emptyMarker.exists()) return null

    val uri = Uri.parse(contentUriString)
    // 1. Extract embedded picture, hash-dedupe & cap at 1024px JPEG q86
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      val bytes = retriever.embeddedPicture
      if (bytes != null && bytes.isNotEmpty()) {
        val saved = saveOptimizedArtwork(bytes, artDir)
        if (saved != null && saved.exists() && saved.length() > 0) {
          return Uri.fromFile(saved).toString()
        }
      }
    } catch (_: Throwable) {
      // Fall back to MediaStore thumbnail below
    } finally {
      try { retriever.release() } catch (_: Throwable) {}
    }

    // 2. Fallback: high-res MediaStore thumbnail (1024x1024 JPEG q86)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && contentUriString.startsWith("content://media/")) {
      try {
        val bitmap: Bitmap = context.contentResolver.loadThumbnail(uri, Size(1024, 1024), null)
        writeScaledJpeg(bitmap, target, 1024, 86)
        bitmap.recycle()
        return Uri.fromFile(target).toString()
      } catch (_: Throwable) {
        // No artwork available
      }
    }

    try { emptyMarker.createNewFile() } catch (_: Throwable) {}
    return null
  }

  /**
   * One-time in-place compression of legacy oversized (>300KB) cached cover art files.
   * Preserves all existing SQLite artwork_uri paths while reclaiming hundreds of MB.
   */
  fun optimizeExistingArtworkCache() {
    val artDir = File(context.cacheDir, "album_art")
    if (!artDir.exists()) return
    val marker = File(artDir, ".opt_v1")
    if (marker.exists()) return
    val files = artDir.listFiles() ?: return
    var reclaimedBytes = 0L
    var optimizedCount = 0
    for (file in files) {
      if (!file.isFile || !file.name.endsWith("_hq.jpg")) continue
      if (file.name.startsWith("shared_") || file.length() <= 300_000L) continue
      val before = file.length()
      try {
        val optsBounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, optsBounds)
        if (optsBounds.outWidth <= 0 || optsBounds.outHeight <= 0) continue
        val sample = computeInSampleSize(optsBounds.outWidth, optsBounds.outHeight, 1024)
        val bmp = BitmapFactory.decodeFile(
          file.absolutePath,
          BitmapFactory.Options().apply { inSampleSize = sample }
        ) ?: continue
        val tmp = File(artDir, "${file.name}.tmp")
        writeScaledJpeg(bmp, tmp, 1024, 86)
        bmp.recycle()
        if (tmp.exists() && tmp.length() in 1 until before) {
          if (tmp.renameTo(file)) {
            reclaimedBytes += (before - file.length())
            optimizedCount++
          } else {
            tmp.delete()
          }
        } else {
          tmp.delete()
        }
      } catch (_: Throwable) {
        // Leave file intact if unreadable
      }
    }
    try { marker.createNewFile() } catch (_: Throwable) {}
    if (optimizedCount > 0) {
      Log.i(TAG, "Optimized $optimizedCount cached artworks, reclaimed ${reclaimedBytes / 1024 / 1024} MB")
    }
  }

  private fun saveOptimizedArtwork(bytes: ByteArray, artDir: File): File? {
    val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
    val hash16 = digest.take(8).joinToString("") { "%02x".format(it) }
    val shared = File(artDir, "shared_${hash16}_hq.jpg")
    if (shared.exists() && shared.length() > 0) return shared

    val tmp = File(artDir, "shared_${hash16}_hq.jpg.tmp")
    return try {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
      if (bounds.outWidth > 0 && bounds.outHeight > 0) {
        val sample = computeInSampleSize(bounds.outWidth, bounds.outHeight, 1024)
        val bmp = BitmapFactory.decodeByteArray(
          bytes,
          0,
          bytes.size,
          BitmapFactory.Options().apply { inSampleSize = sample }
        )
        if (bmp != null) {
          writeScaledJpeg(bmp, tmp, 1024, 86)
          bmp.recycle()
          if (tmp.exists() && tmp.length() > 0 && tmp.renameTo(shared)) {
            return shared
          }
          tmp.delete()
        }
      }
      if (bytes.size <= 300_000) {
        FileOutputStream(shared).use { it.write(bytes) }
        shared
      } else {
        null
      }
    } catch (_: Throwable) {
      tmp.delete()
      null
    }
  }

  private fun computeInSampleSize(width: Int, height: Int, maxDim: Int): Int {
    var sample = 1
    var longest = maxOf(width, height)
    while (longest / 2 >= maxDim) {
      sample *= 2
      longest /= 2
    }
    return sample
  }

  private fun writeScaledJpeg(bitmap: Bitmap, dest: File, maxDim: Int, quality: Int) {
    val w = bitmap.width
    val h = bitmap.height
    val longest = maxOf(w, h)
    val scaled = if (longest > maxDim) {
      val ratio = maxDim.toFloat() / longest.toFloat()
      Bitmap.createScaledBitmap(
        bitmap,
        (w * ratio).toInt().coerceAtLeast(1),
        (h * ratio).toInt().coerceAtLeast(1),
        true
      )
    } else bitmap
    FileOutputStream(dest).use { out ->
      scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
    }
    if (scaled !== bitmap) scaled.recycle()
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

  private fun probeDurationIfReady(contentUri: String, mimeType: String, path: String): Long? {
    val uri = try { Uri.parse(contentUri) } catch (_: Throwable) { return null }
    val header = ByteArray(16)
    val bytesRead = try {
      context.contentResolver.openInputStream(uri)?.use { stream ->
        stream.read(header)
      } ?: return null
    } catch (_: Throwable) {
      return null
    }
    if (bytesRead < 4) return null
    // Pre-allocated torrent/downloader files start with all zero bytes — skip in <1ms
    if (header.take(bytesRead).all { it == 0.toByte() }) return null
    val isFlac = mimeType.contains("flac", true) || path.endsWith(".flac", true)
    if (isFlac) {
      val hasFlacMagic = header[0] == 'f'.code.toByte() && header[1] == 'L'.code.toByte() &&
        header[2] == 'a'.code.toByte() && header[3] == 'C'.code.toByte()
      val hasId3Header = header[0] == 'I'.code.toByte() && header[1] == 'D'.code.toByte() &&
        header[2] == '3'.code.toByte()
      if (!hasFlacMagic && !hasId3Header) return null
    }
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(context, uri)
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
    } catch (_: Throwable) {
      null
    } finally {
      try { retriever.release() } catch (_: Throwable) {}
    }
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

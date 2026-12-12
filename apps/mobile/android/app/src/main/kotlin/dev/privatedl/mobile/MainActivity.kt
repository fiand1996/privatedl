package dev.privatedl.mobile

import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.IOException

class MainActivity : FlutterActivity() {
    companion object {
        private const val MEDIA_SAVE_CHANNEL = "dev.privatedl.mobile/media_save"
        private const val APP_INFO_CHANNEL = "dev.privatedl.mobile/app_info"
        private const val SHARE_INTENT_CHANNEL = "dev.privatedl.mobile/share_intent"
    }

    private var shareChannel: MethodChannel? = null
    private var pendingSharedText: String? = null

    private fun extractSharedText(intent: Intent?): String? {
        if (intent?.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            return intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()?.takeIf { it.isNotEmpty() }
        }
        return null
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val shared = extractSharedText(intent) ?: return
        if (shareChannel != null) {
            shareChannel?.invokeMethod("onSharedText", shared)
        } else {
            pendingSharedText = shared
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        if (pendingSharedText == null) {
            pendingSharedText = extractSharedText(intent)
        }
        shareChannel = MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            SHARE_INTENT_CHANNEL
        ).also { channel ->
            channel.setMethodCallHandler { call, result ->
                when (call.method) {
                    "getInitialSharedText" -> {
                        val text = pendingSharedText
                        pendingSharedText = null
                        result.success(text)
                    }
                    else -> result.notImplemented()
                }
            }
        }
        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            APP_INFO_CHANNEL
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "getAppVersion" -> {
                    try {
                        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            packageManager.getPackageInfo(
                                packageName,
                                PackageManager.PackageInfoFlags.of(0)
                            )
                        } else {
                            @Suppress("DEPRECATION")
                            packageManager.getPackageInfo(packageName, 0)
                        }
                        val buildCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            info.longVersionCode
                        } else {
                            @Suppress("DEPRECATION")
                            info.versionCode.toLong()
                        }
                        result.success(
                            mapOf(
                                "version" to (info.versionName ?: ""),
                                "buildNumber" to buildCode.toString()
                            )
                        )
                    } catch (_: Exception) {
                        result.success(null)
                    }
                }
                "openExternalUrl" -> {
                    val rawUrl = call.argument<String>("url")?.trim()
                    if (rawUrl.isNullOrEmpty() ||
                        (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))
                    ) {
                        result.success(false)
                        return@setMethodCallHandler
                    }
                    try {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl)).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                        result.success(true)
                    } catch (_: Exception) {
                        result.success(false)
                    }
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            MEDIA_SAVE_CHANNEL
        ).setMethodCallHandler { call, result ->
            if (call.method != "saveToDownloads" && call.method != "saveToPublicGallery") {
                result.notImplemented()
                return@setMethodCallHandler
            }

            val filePath = call.argument<String>("filePath")
            val fileName = call.argument<String>("fileName")
            val mimeType = call.argument<String>("mimeType") ?: "application/octet-stream"

            if (filePath.isNullOrBlank() || fileName.isNullOrBlank()) {
                result.error("INVALID_ARGS", "filePath and fileName are required", null)
                return@setMethodCallHandler
            }

            val mainHandler = Handler(Looper.getMainLooper())
            Thread {
                try {
                    val savedLocation = saveFileToDownloads(
                        sourceFile = File(filePath),
                        fileName = fileName,
                        mimeType = mimeType
                    )
                    mainHandler.post { result.success(savedLocation) }
                } catch (e: Exception) {
                    mainHandler.post {
                        result.error(
                            "SAVE_FAILED",
                            e.message ?: "Failed to save file",
                            null
                        )
                    }
                }
            }.start()
        }
    }

    private fun sanitizeFileName(rawName: String): String {
        val cleaned = rawName
            .trim()
            .replace(Regex("[/\\\\\\u0000:*?\"<>|]"), "_")
            .trim('.')
        return cleaned.ifBlank { "download" }
    }

    private fun saveFileToDownloads(
        sourceFile: File,
        fileName: String,
        mimeType: String
    ): String {
        if (!sourceFile.exists()) {
            throw IOException("Downloaded temp file not found")
        }

        val safeName = sanitizeFileName(fileName)
        val normalizedMime = mimeType.trim().ifEmpty { "application/octet-stream" }
        val relativeDir = "${Environment.DIRECTORY_DOWNLOADS}/PrivateDL"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = applicationContext.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                put(MediaStore.MediaColumns.MIME_TYPE, normalizedMime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            var itemUri = try {
                resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            } catch (_: IllegalArgumentException) {
                null
            }

            if (itemUri == null && normalizedMime != "application/octet-stream") {
                values.put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream")
                itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            }

            val uri = itemUri ?: throw IOException("Failed to create MediaStore entry")

            try {
                resolver.openOutputStream(uri)?.use { output ->
                    sourceFile.inputStream().use { input ->
                        input.copyTo(output)
                    }
                } ?: throw IOException("Failed to open MediaStore output stream")

                val doneValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)

                val actualName = resolver.query(
                    uri,
                    arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    if (cursor.moveToFirst()) cursor.getString(0) else null
                }?.takeIf { it.isNotBlank() } ?: safeName

                return "$relativeDir/$actualName"
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
        }

        @Suppress("DEPRECATION")
        val baseDir = Environment.getExternalStoragePublicDirectory(
            Environment.DIRECTORY_DOWNLOADS
        )
        val outDir = File(baseDir, "PrivateDL").apply { mkdirs() }
        val targetFile = resolveUniqueFile(outDir, safeName)
        sourceFile.inputStream().use { input ->
            targetFile.outputStream().use { output ->
                input.copyTo(output)
            }
        }
        MediaScannerConnection.scanFile(
            applicationContext,
            arrayOf(targetFile.absolutePath),
            arrayOf(normalizedMime),
            null
        )
        return "$relativeDir/${targetFile.name}"
    }

    private fun resolveUniqueFile(dir: File, fileName: String): File {
        var candidate = File(dir, fileName)
        if (!candidate.exists()) return candidate
        val dotIdx = fileName.lastIndexOf('.')
        val stem = if (dotIdx > 0) fileName.substring(0, dotIdx) else fileName
        val ext = if (dotIdx > 0) fileName.substring(dotIdx) else ""
        var counter = 1
        while (candidate.exists()) {
            candidate = File(dir, "$stem ($counter)$ext")
            counter++
        }
        return candidate
    }
}

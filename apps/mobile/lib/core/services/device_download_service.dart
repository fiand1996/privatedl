import 'package:flutter/services.dart';

class DeviceDownloadService {
  const DeviceDownloadService();

  static const _channel = MethodChannel('dev.privatedl.mobile/media_save');

  /// Saves a downloaded temporary file directly into Android public
  /// `Download/PrivateDL` (renaming automatically if a file with the same name
  /// already exists).
  ///
  /// Returns the saved display path (e.g. `Download/PrivateDL/video.mp4`), or
  /// `null` if native public-Downloads saving is unavailable on this platform.
  Future<String?> saveFileToDownloads({
    required String filePath,
    required String fileName,
    String? mimeType,
  }) async {
    final resolvedMime = (mimeType != null && mimeType.trim().isNotEmpty)
        ? mimeType.trim()
        : inferMimeType(fileName);

    try {
      final savedPath = await _channel.invokeMethod<String>(
        'saveToDownloads',
        <String, dynamic>{
          'filePath': filePath,
          'fileName': fileName,
          'mimeType': resolvedMime,
        },
      );
      return savedPath ?? 'Download/PrivateDL/$fileName';
    } on MissingPluginException {
      return null;
    } on PlatformException catch (e) {
      throw Exception(e.message ?? 'Failed to save file to Download/PrivateDL');
    }
  }

  static String inferMimeType(String fileName) {
    final dotIdx = fileName.lastIndexOf('.');
    if (dotIdx <= 0 || dotIdx == fileName.length - 1) {
      return 'application/octet-stream';
    }
    final ext = fileName.substring(dotIdx + 1).toLowerCase();
    return switch (ext) {
      'mp4' || 'm4v' => 'video/mp4',
      'mkv' => 'video/x-matroska',
      'webm' => 'video/webm',
      'mov' => 'video/quicktime',
      'avi' => 'video/x-msvideo',
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'webp' => 'image/webp',
      'gif' => 'image/gif',
      'avif' => 'image/avif',
      'heic' => 'image/heic',
      'mp3' => 'audio/mpeg',
      'm4a' => 'audio/mp4',
      'flac' => 'audio/flac',
      'ogg' || 'opus' => 'audio/ogg',
      'wav' => 'audio/wav',
      'pdf' => 'application/pdf',
      'zip' || 'cbz' => 'application/zip',
      'rar' || 'cbr' => 'application/vnd.rar',
      '7z' => 'application/x-7z-compressed',
      'txt' || 'log' => 'text/plain',
      'json' => 'application/json',
      _ => 'application/octet-stream',
    };
  }
}

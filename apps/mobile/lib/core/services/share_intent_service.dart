import 'package:flutter/services.dart';

class ShareIntentService {
  ShareIntentService._();

  static const _channel = MethodChannel('dev.privatedl.mobile/share_intent');
  static final _urlRegex = RegExp("https?://[^\\s<>\"']+");

  static Future<String?> getInitialSharedText() async {
    try {
      final raw = await _channel.invokeMethod<String>('getInitialSharedText');
      final trimmed = raw?.trim();
      return (trimmed != null && trimmed.isNotEmpty) ? trimmed : null;
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  static void setOnSharedTextHandler(void Function(String text)? handler) {
    if (handler == null) {
      _channel.setMethodCallHandler(null);
      return;
    }
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onSharedText') {
        final raw = (call.arguments as String?)?.trim();
        if (raw != null && raw.isNotEmpty) {
          handler(raw);
        }
      }
    });
  }

  /// Extracts one or more http/https URLs from a shared text payload
  /// (e.g. YouTube shares "Title https://youtu.be/...").
  static String extractUrls(String rawText) {
    final matches = _urlRegex
        .allMatches(rawText)
        .map((m) => m.group(0)!)
        .toSet()
        .toList();
    if (matches.isNotEmpty) {
      return matches.join('\n');
    }
    return rawText.trim();
  }
}

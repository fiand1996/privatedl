import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

String _generateRandomDeviceId() {
  final rand = Random.secure();
  final bytes = List<int>.generate(16, (_) => rand.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  String hex(int b) => b.toRadixString(16).padLeft(2, '0');
  return '${bytes.sublist(0, 4).map(hex).join()}-'
      '${bytes.sublist(4, 6).map(hex).join()}-'
      '${bytes.sublist(6, 8).map(hex).join()}-'
      '${bytes.sublist(8, 10).map(hex).join()}-'
      '${bytes.sublist(10, 16).map(hex).join()}';
}

class AuthSessionCredentials {
  const AuthSessionCredentials({
    this.serverUrl,
    this.accessToken,
    this.refreshToken,
    this.apiKey,
    required this.deviceId,
  });

  final String? serverUrl;
  final String? accessToken;
  final String? refreshToken;
  final String? apiKey;
  final String deviceId;

  bool get hasServerUrl => serverUrl != null && serverUrl!.isNotEmpty;
  bool get hasCredentials =>
      (accessToken != null && accessToken!.isNotEmpty) ||
      (apiKey != null && apiKey!.isNotEmpty);
}

class SecureTokenStorage {
  SecureTokenStorage({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  static const _kServerUrl = 'privatedl_server_url';
  static const _kAccessToken = 'privatedl_access_token';
  static const _kRefreshToken = 'privatedl_refresh_token';
  static const _kApiKey = 'privatedl_api_key';
  static const _kDeviceId = 'privatedl_device_id';
  static const _kAppearance = 'privatedl_appearance';
  static const _kIgnoredMobileVersion = 'privatedl_update_ignored_version';
  static const _kMobileRemindUntil = 'privatedl_update_remind_until';
  static const _kMobileUpdateCache = 'privatedl_update_cache';

  Future<String> getOrCreateDeviceId() async {
    final existing = await _storage.read(key: _kDeviceId);
    if (existing != null && existing.isNotEmpty) return existing;
    final generated = _generateRandomDeviceId();
    await _storage.write(key: _kDeviceId, value: generated);
    return generated;
  }

  Future<AuthSessionCredentials> readAll() async {
    final values = await Future.wait([
      _storage.read(key: _kServerUrl),
      _storage.read(key: _kAccessToken),
      _storage.read(key: _kRefreshToken),
      _storage.read(key: _kApiKey),
      getOrCreateDeviceId(),
    ]);
    return AuthSessionCredentials(
      serverUrl: values[0],
      accessToken: values[1],
      refreshToken: values[2],
      apiKey: values[3],
      deviceId: values[4]!,
    );
  }

  Future<void> saveServerUrl(String url) =>
      _storage.write(key: _kServerUrl, value: url);

  Future<void> saveTokens({
    required String accessToken,
    String? refreshToken,
  }) async {
    await _storage.write(key: _kAccessToken, value: accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) {
      await _storage.write(key: _kRefreshToken, value: refreshToken);
    }
    await _storage.delete(key: _kApiKey);
  }

  Future<void> saveApiKey(String apiKey) async {
    await _storage.write(key: _kApiKey, value: apiKey);
    await _storage.delete(key: _kAccessToken);
    await _storage.delete(key: _kRefreshToken);
  }

  Future<String?> readAppearanceJson() async {
    return _storage.read(key: _kAppearance);
  }

  Future<void> saveAppearanceJson(String json) async {
    await _storage.write(key: _kAppearance, value: json);
  }

  Future<String?> readIgnoredMobileUpdateVersion() =>
      _storage.read(key: _kIgnoredMobileVersion);

  Future<void> saveIgnoredMobileUpdateVersion(String? version) async {
    if (version == null || version.isEmpty) {
      await _storage.delete(key: _kIgnoredMobileVersion);
    } else {
      await _storage.write(key: _kIgnoredMobileVersion, value: version);
    }
  }

  Future<int?> readMobileUpdateRemindUntilMs() async {
    final raw = await _storage.read(key: _kMobileRemindUntil);
    return raw == null ? null : int.tryParse(raw);
  }

  Future<void> saveMobileUpdateRemindUntilMs(int? timestampMs) async {
    if (timestampMs == null) {
      await _storage.delete(key: _kMobileRemindUntil);
    } else {
      await _storage.write(
        key: _kMobileRemindUntil,
        value: timestampMs.toString(),
      );
    }
  }

  Future<String?> readMobileUpdateCacheJson() =>
      _storage.read(key: _kMobileUpdateCache);

  Future<void> saveMobileUpdateCacheJson(String json) =>
      _storage.write(key: _kMobileUpdateCache, value: json);

  Future<void> clearAuth() async {
    await Future.wait([
      _storage.delete(key: _kAccessToken),
      _storage.delete(key: _kRefreshToken),
      _storage.delete(key: _kApiKey),
    ]);
  }

  Future<void> clearAll() async {
    await Future.wait([
      _storage.delete(key: _kServerUrl),
      clearAuth(),
    ]);
  }
}

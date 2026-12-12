import 'enums.dart';

class SiteProfileOptions {
  const SiteProfileOptions({
    this.proxyPolicy = SiteProxyPolicy.inherit,
    this.defaultSubPath = '',
    this.requestDelaySeconds,
    this.videoQuality = VideoQualityPreset.best,
    this.browserProfile = BrowserProfile.auto,
  });

  final SiteProxyPolicy proxyPolicy;
  final String defaultSubPath;
  final int? requestDelaySeconds;
  final VideoQualityPreset videoQuality;
  final BrowserProfile browserProfile;

  factory SiteProfileOptions.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const SiteProfileOptions();
    return SiteProfileOptions(
      proxyPolicy: SiteProxyPolicy.fromValue(json['proxyPolicy'] as String?),
      defaultSubPath: json['defaultSubPath'] as String? ?? '',
      requestDelaySeconds: (json['requestDelaySeconds'] as num?)?.toInt(),
      videoQuality:
          VideoQualityPreset.fromValue(json['videoQuality'] as String?),
      browserProfile:
          BrowserProfile.fromValue(json['browserProfile'] as String?),
    );
  }

  Map<String, dynamic> toJson() => {
        'proxyPolicy': proxyPolicy.value,
        'defaultSubPath': defaultSubPath,
        'requestDelaySeconds': requestDelaySeconds,
        'videoQuality': videoQuality.value,
        'browserProfile': browserProfile.value,
      };
}

class SiteProfileRecord {
  const SiteProfileRecord({
    required this.id,
    required this.userId,
    required this.name,
    required this.domains,
    this.defaultEngine = DownloadEngine.auto,
    this.authMethod = SiteAuthMethod.none,
    this.extractor,
    this.options = const SiteProfileOptions(),
    required this.enabled,
    required this.configuredAuthFields,
    this.lastUsedAt,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String userId;
  final String name;
  final List<String> domains;
  final DownloadEngine defaultEngine;
  final SiteAuthMethod authMethod;
  final String? extractor;
  final SiteProfileOptions options;
  final bool enabled;
  final List<String> configuredAuthFields;
  final String? lastUsedAt;
  final String createdAt;
  final String updatedAt;

  factory SiteProfileRecord.fromJson(Map<String, dynamic> json) {
    return SiteProfileRecord(
      id: json['id'] as String? ?? '',
      userId: json['userId'] as String? ?? '',
      name: json['name'] as String? ?? '',
      domains: (json['domains'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      defaultEngine:
          DownloadEngine.fromValue(json['defaultEngine'] as String?),
      authMethod: SiteAuthMethod.fromValue(json['authMethod'] as String?),
      extractor: json['extractor'] as String?,
      options: SiteProfileOptions.fromJson(
        json['options'] as Map<String, dynamic>?,
      ),
      enabled: json['enabled'] as bool? ?? true,
      configuredAuthFields:
          (json['configuredAuthFields'] as List<dynamic>? ?? const [])
              .whereType<String>()
              .toList(),
      lastUsedAt: json['lastUsedAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }
}

class PixivOAuthStartResult {
  const PixivOAuthStartResult({
    required this.stateId,
    required this.authUrl,
    required this.expiresInSeconds,
  });

  final String stateId;
  final String authUrl;
  final int expiresInSeconds;

  factory PixivOAuthStartResult.fromJson(Map<String, dynamic> json) {
    return PixivOAuthStartResult(
      stateId: json['stateId'] as String? ?? '',
      authUrl: json['authUrl'] as String? ?? '',
      expiresInSeconds: (json['expiresInSeconds'] as num?)?.toInt() ?? 300,
    );
  }
}

class PixivOAuthExchangeResult {
  const PixivOAuthExchangeResult({
    required this.refreshToken,
    this.accountName,
  });

  final String refreshToken;
  final String? accountName;

  factory PixivOAuthExchangeResult.fromJson(Map<String, dynamic> json) {
    return PixivOAuthExchangeResult(
      refreshToken: json['refreshToken'] as String? ?? '',
      accountName: json['accountName'] as String?,
    );
  }
}

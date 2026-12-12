import 'enums.dart';

class ProxyRecord {
  const ProxyRecord({
    required this.id,
    this.name,
    required this.url,
    required this.hasCredentials,
    required this.enabled,
    required this.status,
    this.lastExitIp,
    this.lastLatencyMs,
    this.lastError,
    this.lastCheckedAt,
    this.lastUsedAt,
    required this.consecutiveFailures,
    this.cooldownUntil,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String? name;
  final String url;
  final bool hasCredentials;
  final bool enabled;
  final ProxyHealthStatus status;
  final String? lastExitIp;
  final int? lastLatencyMs;
  final String? lastError;
  final String? lastCheckedAt;
  final String? lastUsedAt;
  final int consecutiveFailures;
  final String? cooldownUntil;
  final String createdAt;
  final String updatedAt;

  bool get isInCooldown {
    final raw = cooldownUntil;
    if (raw == null || raw.isEmpty) return false;
    final dt = DateTime.tryParse(raw);
    if (dt == null) return false;
    return dt.isAfter(DateTime.now().toUtc());
  }

  factory ProxyRecord.fromJson(Map<String, dynamic> json) {
    return ProxyRecord(
      id: json['id'] as String? ?? '',
      name: json['name'] as String?,
      url: json['url'] as String? ?? '',
      hasCredentials: json['hasCredentials'] as bool? ?? false,
      enabled: json['enabled'] as bool? ?? true,
      status: ProxyHealthStatus.fromValue(json['status'] as String?),
      lastExitIp: json['lastExitIp'] as String?,
      lastLatencyMs: (json['lastLatencyMs'] as num?)?.toInt(),
      lastError: json['lastError'] as String?,
      lastCheckedAt: json['lastCheckedAt'] as String?,
      lastUsedAt: json['lastUsedAt'] as String?,
      consecutiveFailures:
          (json['consecutiveFailures'] as num?)?.toInt() ?? 0,
      cooldownUntil: json['cooldownUntil'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }
}

class ProxyRoutingConfig {
  const ProxyRoutingConfig({
    required this.enabled,
    required this.rotationStrategy,
    required this.cooldownMinutes,
  });

  final bool enabled;
  final ProxyRotationStrategy rotationStrategy;
  final int cooldownMinutes;

  static const defaults = ProxyRoutingConfig(
    enabled: false,
    rotationStrategy: ProxyRotationStrategy.roundRobin,
    cooldownMinutes: 5,
  );

  ProxyRoutingConfig copyWith({
    bool? enabled,
    ProxyRotationStrategy? rotationStrategy,
    int? cooldownMinutes,
  }) {
    return ProxyRoutingConfig(
      enabled: enabled ?? this.enabled,
      rotationStrategy: rotationStrategy ?? this.rotationStrategy,
      cooldownMinutes: cooldownMinutes ?? this.cooldownMinutes,
    );
  }

  factory ProxyRoutingConfig.fromJson(Map<String, dynamic> json) {
    return ProxyRoutingConfig(
      enabled: json['enabled'] as bool? ?? false,
      rotationStrategy: ProxyRotationStrategy.fromValue(
        json['rotationStrategy'] as String?,
      ),
      cooldownMinutes: (json['cooldownMinutes'] as num?)?.toInt() ?? 5,
    );
  }
}

class ProxyListResponse {
  const ProxyListResponse({
    required this.config,
    required this.proxies,
  });

  final ProxyRoutingConfig config;
  final List<ProxyRecord> proxies;

  static const empty = ProxyListResponse(
    config: ProxyRoutingConfig.defaults,
    proxies: [],
  );

  factory ProxyListResponse.fromJson(Map<String, dynamic> json) {
    final rawProxies = json['proxies'] as List<dynamic>? ?? const [];
    final rawConfig = json['config'] as Map<String, dynamic>?;
    return ProxyListResponse(
      config: rawConfig != null
          ? ProxyRoutingConfig.fromJson(rawConfig)
          : ProxyRoutingConfig.defaults,
      proxies: rawProxies
          .whereType<Map<String, dynamic>>()
          .map(ProxyRecord.fromJson)
          .toList(),
    );
  }
}

class BulkCreateProxiesResult {
  const BulkCreateProxiesResult({
    required this.createdCount,
    required this.skippedCount,
    required this.proxies,
  });

  final int createdCount;
  final int skippedCount;
  final List<ProxyRecord> proxies;

  factory BulkCreateProxiesResult.fromJson(Map<String, dynamic> json) {
    final rawProxies = json['proxies'] as List<dynamic>? ?? const [];
    return BulkCreateProxiesResult(
      createdCount: (json['createdCount'] as num?)?.toInt() ?? 0,
      skippedCount: (json['skippedCount'] as num?)?.toInt() ?? 0,
      proxies: rawProxies
          .whereType<Map<String, dynamic>>()
          .map(ProxyRecord.fromJson)
          .toList(),
    );
  }
}

class ProxyTestResult {
  const ProxyTestResult({
    required this.proxy,
    required this.ok,
    this.exitIp,
    this.latencyMs,
    this.error,
  });

  final ProxyRecord proxy;
  final bool ok;
  final String? exitIp;
  final int? latencyMs;
  final String? error;

  factory ProxyTestResult.fromJson(Map<String, dynamic> json) {
    return ProxyTestResult(
      proxy: ProxyRecord.fromJson(
        json['proxy'] as Map<String, dynamic>? ?? const {},
      ),
      ok: json['ok'] as bool? ?? false,
      exitIp: json['exitIp'] as String?,
      latencyMs: (json['latencyMs'] as num?)?.toInt(),
      error: json['error'] as String?,
    );
  }
}

class ProxyTestAllResult {
  const ProxyTestAllResult({
    required this.testedCount,
    required this.healthyCount,
    required this.unhealthyCount,
  });

  final int testedCount;
  final int healthyCount;
  final int unhealthyCount;

  factory ProxyTestAllResult.fromJson(Map<String, dynamic> json) {
    return ProxyTestAllResult(
      testedCount: (json['testedCount'] as num?)?.toInt() ?? 0,
      healthyCount: (json['healthyCount'] as num?)?.toInt() ?? 0,
      unhealthyCount: (json['unhealthyCount'] as num?)?.toInt() ?? 0,
    );
  }
}

import 'enums.dart';

class DownloadWatchRecord {
  const DownloadWatchRecord({
    required this.id,
    required this.userId,
    required this.name,
    required this.url,
    required this.engine,
    required this.targetSubPath,
    required this.intervalMinutes,
    required this.enabled,
    this.lastRunAt,
    this.nextRunAt,
    this.lastJobId,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String userId;
  final String name;
  final String url;
  final DownloadEngine engine;
  final String targetSubPath;
  final int intervalMinutes;
  final bool enabled;
  final String? lastRunAt;
  final String? nextRunAt;
  final String? lastJobId;
  final String createdAt;
  final String updatedAt;

  factory DownloadWatchRecord.fromJson(Map<String, dynamic> json) {
    return DownloadWatchRecord(
      id: json['id'] as String? ?? '',
      userId: json['userId'] as String? ?? '',
      name: json['name'] as String? ?? '',
      url: json['url'] as String? ?? '',
      engine: DownloadEngine.fromValue(json['engine'] as String?),
      targetSubPath: json['targetSubPath'] as String? ?? '',
      intervalMinutes: (json['intervalMinutes'] as num?)?.toInt() ?? 360,
      enabled: json['enabled'] as bool? ?? true,
      lastRunAt: json['lastRunAt'] as String?,
      nextRunAt: json['nextRunAt'] as String?,
      lastJobId: json['lastJobId'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }
}

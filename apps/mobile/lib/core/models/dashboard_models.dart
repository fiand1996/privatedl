import 'enums.dart';

class DownloadStats {
  const DownloadStats({
    required this.queued,
    required this.running,
    required this.completed,
    required this.failed,
    required this.cancelled,
    required this.total,
  });

  final int queued;
  final int running;
  final int completed;
  final int failed;
  final int cancelled;
  final int total;

  static const empty = DownloadStats(
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    total: 0,
  );

  int get active => running + queued;

  factory DownloadStats.fromJson(Map<String, dynamic> json) {
    return DownloadStats(
      queued: (json['queued'] as num?)?.toInt() ?? 0,
      running: (json['running'] as num?)?.toInt() ?? 0,
      completed: (json['completed'] as num?)?.toInt() ?? 0,
      failed: (json['failed'] as num?)?.toInt() ?? 0,
      cancelled: (json['cancelled'] as num?)?.toInt() ?? 0,
      total: (json['total'] as num?)?.toInt() ?? 0,
    );
  }
}

class DownloadActivityDay {
  const DownloadActivityDay({
    required this.date,
    required this.completed,
    required this.failed,
    required this.other,
    required this.total,
  });

  final String date;
  final int completed;
  final int failed;
  final int other;
  final int total;

  factory DownloadActivityDay.fromJson(Map<String, dynamic> json) {
    return DownloadActivityDay(
      date: json['date'] as String? ?? '',
      completed: (json['completed'] as num?)?.toInt() ?? 0,
      failed: (json['failed'] as num?)?.toInt() ?? 0,
      other: (json['other'] as num?)?.toInt() ?? 0,
      total: (json['total'] as num?)?.toInt() ?? 0,
    );
  }
}

class DownloadActivityResponse {
  const DownloadActivityResponse({
    required this.days,
    required this.series,
  });

  final int days;
  final List<DownloadActivityDay> series;

  static const empty = DownloadActivityResponse(days: 14, series: []);

  factory DownloadActivityResponse.fromJson(Map<String, dynamic> json) {
    final rawSeries = json['series'] as List<dynamic>? ?? const [];
    return DownloadActivityResponse(
      days: (json['days'] as num?)?.toInt() ?? 14,
      series: rawSeries
          .whereType<Map<String, dynamic>>()
          .map(DownloadActivityDay.fromJson)
          .toList(),
    );
  }
}

class FileCategoryStorage {
  const FileCategoryStorage({
    required this.category,
    required this.bytes,
    required this.fileCount,
  });

  final FileCategory category;
  final int bytes;
  final int fileCount;

  factory FileCategoryStorage.fromJson(Map<String, dynamic> json) {
    return FileCategoryStorage(
      category:
          FileCategory.fromValue(json['category'] as String?) ??
          FileCategory.other,
      bytes: (json['bytes'] as num?)?.toInt() ?? 0,
      fileCount: (json['fileCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class FileStorageStats {
  const FileStorageStats({
    required this.totalBytes,
    required this.fileCount,
    required this.folderCount,
    required this.byCategory,
  });

  final int totalBytes;
  final int fileCount;
  final int folderCount;
  final List<FileCategoryStorage> byCategory;

  static const empty = FileStorageStats(
    totalBytes: 0,
    fileCount: 0,
    folderCount: 0,
    byCategory: [],
  );

  factory FileStorageStats.fromJson(Map<String, dynamic> json) {
    final rawCategories = json['byCategory'] as List<dynamic>? ?? const [];
    return FileStorageStats(
      totalBytes: (json['totalBytes'] as num?)?.toInt() ?? 0,
      fileCount: (json['fileCount'] as num?)?.toInt() ?? 0,
      folderCount: (json['folderCount'] as num?)?.toInt() ?? 0,
      byCategory: rawCategories
          .whereType<Map<String, dynamic>>()
          .map(FileCategoryStorage.fromJson)
          .toList(),
    );
  }
}

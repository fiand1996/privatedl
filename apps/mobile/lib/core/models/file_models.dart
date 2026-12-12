import 'enums.dart';

class FileBreadcrumb {
  const FileBreadcrumb({
    required this.name,
    required this.path,
  });

  final String name;
  final String path;

  factory FileBreadcrumb.fromJson(Map<String, dynamic> json) {
    return FileBreadcrumb(
      name: json['name'] as String? ?? 'Downloads',
      path: json['path'] as String? ?? '',
    );
  }
}

class FileEntry {
  const FileEntry({
    required this.name,
    required this.path,
    required this.kind,
    required this.sizeBytes,
    required this.modifiedAt,
    this.extension,
    this.mimeType,
    this.category,
    this.childCount,
  });

  final String name;
  final String path;
  final FileEntryKind kind;
  final int sizeBytes;
  final String modifiedAt;
  final String? extension;
  final String? mimeType;
  final FileCategory? category;
  final int? childCount;

  bool get isDirectory => kind == FileEntryKind.directory;

  factory FileEntry.fromJson(Map<String, dynamic> json) {
    return FileEntry(
      name: json['name'] as String? ?? '',
      path: json['path'] as String? ?? '',
      kind: FileEntryKind.fromValue(json['kind'] as String?),
      sizeBytes: (json['sizeBytes'] as num?)?.toInt() ?? 0,
      modifiedAt: json['modifiedAt'] as String? ?? '',
      extension: json['extension'] as String?,
      mimeType: json['mimeType'] as String?,
      category: FileCategory.fromValue(json['category'] as String?),
      childCount: (json['childCount'] as num?)?.toInt(),
    );
  }
}

class FileBrowseResponse {
  const FileBrowseResponse({
    required this.currentPath,
    this.parentPath,
    required this.breadcrumbs,
    required this.directories,
    required this.files,
    required this.totalDirectories,
    required this.totalFiles,
    required this.totalSizeBytes,
  });

  final String currentPath;
  final String? parentPath;
  final List<FileBreadcrumb> breadcrumbs;
  final List<FileEntry> directories;
  final List<FileEntry> files;
  final int totalDirectories;
  final int totalFiles;
  final int totalSizeBytes;

  List<FileEntry> get allEntries => [...directories, ...files];

  factory FileBrowseResponse.fromJson(Map<String, dynamic> json) {
    return FileBrowseResponse(
      currentPath: json['currentPath'] as String? ?? '',
      parentPath: json['parentPath'] as String?,
      breadcrumbs: (json['breadcrumbs'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FileBreadcrumb.fromJson)
          .toList(),
      directories: (json['directories'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FileEntry.fromJson)
          .toList(),
      files: (json['files'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FileEntry.fromJson)
          .toList(),
      totalDirectories: (json['totalDirectories'] as num?)?.toInt() ?? 0,
      totalFiles: (json['totalFiles'] as num?)?.toInt() ?? 0,
      totalSizeBytes: (json['totalSizeBytes'] as num?)?.toInt() ?? 0,
    );
  }
}

class BatchFileTransferResult {
  const BatchFileTransferResult({
    required this.movedCount,
    required this.copiedCount,
    required this.skippedCount,
    required this.failedCount,
    required this.targetPath,
  });

  final int movedCount;
  final int copiedCount;
  final int skippedCount;
  final int failedCount;
  final String targetPath;

  factory BatchFileTransferResult.fromJson(Map<String, dynamic> json) {
    return BatchFileTransferResult(
      movedCount: (json['movedCount'] as num?)?.toInt() ?? 0,
      copiedCount: (json['copiedCount'] as num?)?.toInt() ?? 0,
      skippedCount: (json['skippedCount'] as num?)?.toInt() ?? 0,
      failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
      targetPath: json['targetPath'] as String? ?? '',
    );
  }
}

class BatchFileDeleteResult {
  const BatchFileDeleteResult({
    required this.deletedCount,
    required this.failedCount,
  });

  final int deletedCount;
  final int failedCount;

  factory BatchFileDeleteResult.fromJson(Map<String, dynamic> json) {
    return BatchFileDeleteResult(
      deletedCount: (json['deletedCount'] as num?)?.toInt() ?? 0,
      failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class DownloadJobRecord {
  const DownloadJobRecord({
    required this.id,
    required this.userId,
    required this.url,
    required this.engine,
    required this.status,
    this.title,
    required this.targetSubPath,
    this.outputPath,
    this.progressPercent,
    required this.downloadedItems,
    this.totalItems,
    this.errorMessage,
    required this.createdAt,
    required this.updatedAt,
    this.completedAt,
  });

  final String id;
  final String userId;
  final String url;
  final DownloadEngine engine;
  final DownloadStatus status;
  final String? title;
  final String targetSubPath;
  final String? outputPath;
  final double? progressPercent;
  final int downloadedItems;
  final int? totalItems;
  final String? errorMessage;
  final String createdAt;
  final String updatedAt;
  final String? completedAt;

  factory DownloadJobRecord.fromJson(Map<String, dynamic> json) {
    return DownloadJobRecord(
      id: json['id'] as String? ?? '',
      userId: json['userId'] as String? ?? '',
      url: json['url'] as String? ?? '',
      engine: DownloadEngine.fromValue(json['engine'] as String?),
      status: DownloadStatus.fromValue(json['status'] as String?),
      title: json['title'] as String?,
      targetSubPath: json['targetSubPath'] as String? ?? '',
      outputPath: json['outputPath'] as String?,
      progressPercent: (json['progressPercent'] as num?)?.toDouble(),
      downloadedItems: (json['downloadedItems'] as num?)?.toInt() ?? 0,
      totalItems: (json['totalItems'] as num?)?.toInt(),
      errorMessage: json['errorMessage'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
      completedAt: json['completedAt'] as String?,
    );
  }
}

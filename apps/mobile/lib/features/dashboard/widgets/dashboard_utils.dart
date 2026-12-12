import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/file_models.dart';
import '../../../core/theme/app_tokens.dart';

String formatBytes(int bytes) {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  final idx = math.min(
    units.length - 1,
    (math.log(bytes) / math.log(1024)).floor(),
  );
  final value = bytes / math.pow(1024, idx);
  final decimals = value >= 10 || idx == 0 ? 0 : 1;
  return '${value.toStringAsFixed(decimals)} ${units[idx]}';
}

String? formatDownloadedFiles(DownloadJobRecord job) {
  final total = job.totalItems;
  if (total != null && total > 0) {
    return '${job.downloadedItems} / $total ${total == 1 ? 'file' : 'files'}';
  }
  if (job.downloadedItems > 0) {
    return '${job.downloadedItems} ${job.downloadedItems == 1 ? 'file' : 'files'}';
  }
  return null;
}

String resolveLocateFolderPath(DownloadJobRecord job) {
  final output = job.outputPath;
  if (output != null && output.isNotEmpty) {
    final normalized = output.replaceAll(RegExp(r'^/+|/+$'), '');
    final lastSlash = normalized.lastIndexOf('/');
    if (lastSlash > 0) {
      return normalized.substring(0, lastSlash);
    }
    return '';
  }
  return job.targetSubPath.replaceAll(RegExp(r'^/+|/+$'), '');
}

String formatShortDate(String isoDate) {
  final parts = isoDate.split('-');
  if (parts.length != 3) return isoDate;
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  final monthIdx = (int.tryParse(parts[1]) ?? 1) - 1;
  final day = int.tryParse(parts[2]) ?? 1;
  final monthLabel = (monthIdx >= 0 && monthIdx < monthNames.length)
      ? monthNames[monthIdx]
      : parts[1];
  return '$monthLabel $day';
}

Color downloadStatusColor(AppPalette p, DownloadStatus status) {
  switch (status) {
    case DownloadStatus.completed:
      return p.success;
    case DownloadStatus.running:
      return p.info;
    case DownloadStatus.failed:
      return p.danger;
    case DownloadStatus.cancelled:
      return p.warning;
    case DownloadStatus.queued:
      return p.contentMuted;
  }
}

String categoryLabel(FileCategory category) {
  switch (category) {
    case FileCategory.video:
      return 'Video';
    case FileCategory.image:
      return 'Images';
    case FileCategory.audio:
      return 'Audio';
    case FileCategory.archive:
      return 'Archives';
    case FileCategory.document:
      return 'Documents';
    case FileCategory.other:
      return 'Other';
  }
}

Color categoryColor(AppPalette p, FileCategory category) {
  switch (category) {
    case FileCategory.video:
      return p.accent;
    case FileCategory.image:
      return p.success;
    case FileCategory.audio:
      return p.info;
    case FileCategory.archive:
      return p.warning;
    case FileCategory.document:
      return p.contentSecondary;
    case FileCategory.other:
      return p.contentMuted;
  }
}

import 'package:material_ui/material_ui.dart';

import '../../../core/models/dashboard_models.dart';
import '../../../core/theme/app_tokens.dart';
import 'dashboard_utils.dart';

class DashboardSummaryCards extends StatelessWidget {
  const DashboardSummaryCards({
    super.key,
    required this.downloadStats,
    required this.storageStats,
    required this.onOpenDownloads,
    required this.onOpenFiles,
  });

  final DownloadStats downloadStats;
  final FileStorageStats storageStats;
  final VoidCallback onOpenDownloads;
  final VoidCallback onOpenFiles;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Row(
      children: [
        Expanded(
          child: _SummaryCard(
            title: 'Downloads',
            value: '${downloadStats.active}',
            unit: 'active',
            subtitle:
                '${downloadStats.completed} done · ${downloadStats.failed} failed',
            icon: Icons.download_rounded,
            iconColor: p.accent,
            iconBg: p.accent.withValues(alpha: 0.14),
            onTap: onOpenDownloads,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _SummaryCard(
            title: 'Storage',
            value: formatBytes(storageStats.totalBytes),
            subtitle:
                '${storageStats.fileCount} ${storageStats.fileCount == 1 ? 'file' : 'files'} · ${storageStats.folderCount} ${storageStats.folderCount == 1 ? 'folder' : 'folders'}',
            icon: Icons.storage_rounded,
            iconColor: p.info,
            iconBg: p.info.withValues(alpha: 0.14),
            onTap: onOpenFiles,
          ),
        ),
      ],
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({
    required this.title,
    required this.value,
    this.unit,
    required this.subtitle,
    required this.icon,
    required this.iconColor,
    required this.iconBg,
    required this.onTap,
  });

  final String title;
  final String value;
  final String? unit;
  final String subtitle;
  final IconData icon;
  final Color iconColor;
  final Color iconBg;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    title.toUpperCase(),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.6,
                      color: p.contentMuted,
                    ),
                  ),
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: iconBg,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Icon(icon, size: 17, color: iconColor),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Flexible(
                    child: Text(
                      value,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                        color: p.contentPrimary,
                      ),
                    ),
                  ),
                  if (unit != null) ...[
                    const SizedBox(width: 5),
                    Text(
                      unit!,
                      style: TextStyle(
                        fontSize: 12,
                        color: p.contentMuted,
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11.5,
                  color: p.contentMuted,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

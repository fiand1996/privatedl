import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/file_models.dart';
import '../../../core/theme/app_tokens.dart';
import 'dashboard_utils.dart';

class RecentDownloadsList extends StatelessWidget {
  const RecentDownloadsList({
    super.key,
    required this.jobs,
    required this.onViewAll,
    required this.onLocateInFiles,
    required this.onCancel,
    required this.onRetry,
  });

  final List<DownloadJobRecord> jobs;
  final VoidCallback onViewAll;
  final void Function(String folderPath) onLocateInFiles;
  final void Function(String jobId) onCancel;
  final void Function(String jobId) onRetry;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'RECENT DOWNLOADS',
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.6,
                color: p.contentMuted,
              ),
            ),
            TextButton.icon(
              onPressed: onViewAll,
              icon: const Icon(Icons.arrow_forward_rounded, size: 16),
              iconAlignment: IconAlignment.end,
              label: const Text('View all'),
            ),
          ],
        ),
        const SizedBox(height: 6),
        if (jobs.isEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
              child: Center(
                child: Column(
                  children: [
                    Icon(
                      Icons.download_for_offline_outlined,
                      size: 40,
                      color: p.contentMuted,
                    ),
                    const SizedBox(height: 10),
                    Text(
                      'No downloads yet',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: p.contentPrimary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Tap "Add Links" to queue yt-dlp or gallery-dl jobs.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: p.contentMuted),
                    ),
                  ],
                ),
              ),
            ),
          )
        else
          Column(
            children: jobs.map((job) {
              final tone = downloadStatusColor(p, job.status);
              final filesLabel = formatDownloadedFiles(job);

              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: ListTile(
                    title: Text(
                      job.title ?? job.url,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        color: p.contentPrimary,
                      ),
                    ),
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: tone.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                job.status.label,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  color: tone,
                                ),
                              ),
                            ),
                            Text(
                              job.engine.label,
                              style: TextStyle(
                                fontSize: 11,
                                color: p.contentMuted,
                              ),
                            ),
                            if (filesLabel != null)
                              Text(
                                filesLabel,
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w600,
                                  color: p.info,
                                ),
                              ),
                            if (job.status == DownloadStatus.running &&
                                job.progressPercent != null)
                              Text(
                                '${job.progressPercent!.round()}%',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: p.contentMuted,
                                ),
                              ),
                          ],
                        ),
                        if (job.status == DownloadStatus.running &&
                            job.progressPercent != null) ...[
                          const SizedBox(height: 6),
                          LinearProgressIndicator(
                            value: (job.progressPercent! / 100).clamp(0.0, 1.0),
                          ),
                        ],
                      ],
                    ),
                    trailing: job.status == DownloadStatus.completed
                        ? IconButton(
                            tooltip: 'Locate in File Manager',
                            icon: Icon(
                              Icons.folder_open_rounded,
                              color: p.accent,
                            ),
                            onPressed: () =>
                                onLocateInFiles(resolveLocateFolderPath(job)),
                          )
                        : (job.status == DownloadStatus.queued ||
                                job.status == DownloadStatus.running)
                            ? IconButton(
                                tooltip: 'Cancel',
                                icon: Icon(
                                  Icons.cancel_outlined,
                                  color: p.warning,
                                ),
                                onPressed: () => onCancel(job.id),
                              )
                            : (job.status == DownloadStatus.failed ||
                                    job.status == DownloadStatus.cancelled)
                                ? IconButton(
                                    tooltip: 'Retry',
                                    icon: Icon(
                                      Icons.refresh_rounded,
                                      color: p.accent,
                                    ),
                                    onPressed: () => onRetry(job.id),
                                  )
                                : null,
                  ),
                ),
              );
            }).toList(),
          ),
      ],
    );
  }
}

import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/models/dashboard_models.dart';
import '../../core/models/file_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../auth/auth_provider.dart';
import 'widgets/dashboard_summary_cards.dart';
import 'widgets/download_activity_chart.dart';
import 'widgets/quick_add_links_sheet.dart';
import 'widgets/recent_downloads_list.dart';
import 'widgets/storage_breakdown_chart.dart';

class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({
    super.key,
    required this.onOpenDownloads,
    required this.onOpenFiles,
    required this.onLocateInFiles,
  });

  final VoidCallback onOpenDownloads;
  final VoidCallback onOpenFiles;
  final void Function(String folderPath) onLocateInFiles;

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  static const int _activityDays = 14;

  DownloadStats _downloadStats = DownloadStats.empty;
  DownloadActivityResponse _activity = DownloadActivityResponse.empty;
  FileStorageStats _storageStats = FileStorageStats.empty;
  List<DownloadJobRecord> _recentJobs = const [];
  bool _loading = true;
  String? _error;
  StreamSubscription<SseEvent>? _sseSub;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _loadDashboard(silent: false));
    _sseSub = ref.read(sseProvider.notifier).events.listen((event) {
      if (event.event == SseEventType.downloadQueued ||
          event.event == SseEventType.downloadProgress ||
          event.event == SseEventType.downloadCompleted ||
          event.event == SseEventType.downloadFailed ||
          event.event == SseEventType.downloadCancelled ||
          event.event == SseEventType.filesChanged) {
        _loadDashboard(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    super.dispose();
  }

  Future<void> _loadDashboard({bool silent = false}) async {
    if (!silent && mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final api = ref.read(apiClientProvider);
      final results = await Future.wait([
        api.getDashboardDownloads(),
        api.getDashboardActivity(days: _activityDays),
        api.getDashboardStorage(),
        api.listDownloads(page: 1, limit: 5),
      ]);
      if (!mounted) return;
      setState(() {
        _downloadStats = results[0] as DownloadStats;
        _activity = results[1] as DownloadActivityResponse;
        _storageStats = results[2] as FileStorageStats;
        _recentJobs = results[3] as List<DownloadJobRecord>;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (!silent) _error = e.toString();
      });
    }
  }

  Future<void> _cancelJob(String jobId) async {
    try {
      await ref.read(apiClientProvider).cancelDownload(jobId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Download cancelled')),
      );
      _loadDashboard(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Cancel failed: $e')),
      );
    }
  }

  Future<void> _retryJob(String jobId) async {
    try {
      await ref.read(apiClientProvider).retryDownload(jobId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Download re-queued to resume')),
      );
      _loadDashboard(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Retry failed: $e')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final username = ref.watch(authProvider).user?.username.trim() ?? '';

    return Scaffold(
      floatingActionButton: FloatingActionButton(
        shape: const CircleBorder(),
        tooltip: 'Add Links',
        onPressed: () => showQuickAddLinksSheet(
          context: context,
          ref: ref,
          onQueued: () => _loadDashboard(silent: true),
        ),
        child: const Icon(Icons.add),
      ),
      body: RefreshIndicator(
        onRefresh: () => _loadDashboard(silent: false),
        child: _loading && _recentJobs.isEmpty && _downloadStats.total == 0
            ? const Center(child: CircularProgressIndicator())
            : _error != null && _downloadStats.total == 0
                ? ListView(
                    padding: const EdgeInsets.all(24),
                    children: [
                      Center(
                        child: Text(
                          _error!,
                          style: TextStyle(color: p.danger),
                        ),
                      ),
                    ],
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(14, 14, 14, 92),
                    children: [
                      Text(
                        username.isNotEmpty
                            ? 'Welcome back, $username'
                            : 'Dashboard',
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: p.contentPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Overview of your downloads and personal storage.',
                        style: TextStyle(
                          fontSize: 12.5,
                          color: p.contentMuted,
                        ),
                      ),
                      const SizedBox(height: 14),
                      DashboardSummaryCards(
                        downloadStats: _downloadStats,
                        storageStats: _storageStats,
                        onOpenDownloads: widget.onOpenDownloads,
                        onOpenFiles: widget.onOpenFiles,
                      ),
                      const SizedBox(height: 12),
                      DownloadActivityChart(
                        days: _activity.days,
                        series: _activity.series,
                      ),
                      const SizedBox(height: 12),
                      StorageBreakdownChart(
                        storageStats: _storageStats,
                      ),
                      const SizedBox(height: 16),
                      RecentDownloadsList(
                        jobs: _recentJobs,
                        onViewAll: widget.onOpenDownloads,
                        onLocateInFiles: widget.onLocateInFiles,
                        onCancel: _cancelJob,
                        onRetry: _retryJob,
                      ),
                    ],
                  ),
      ),
    );
  }
}

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/watch_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';
import 'widgets/watch_form_sheet.dart';

class WatchesTab extends ConsumerStatefulWidget {
  const WatchesTab({super.key});

  @override
  ConsumerState<WatchesTab> createState() => _WatchesTabState();
}

class _WatchesTabState extends ConsumerState<WatchesTab> {
  List<DownloadWatchRecord> _watches = const [];
  bool _loading = true;
  String? _runningId;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _loadWatches(silent: false));
  }

  Future<void> _loadWatches({bool silent = false}) async {
    if (!silent && mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final list = await ref.read(apiClientProvider).listWatches();
      if (!mounted) return;
      setState(() {
        _watches = list;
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

  Future<void> _runNow(DownloadWatchRecord watch) async {
    setState(() => _runningId = watch.id);
    try {
      final updated = await ref.read(apiClientProvider).runWatchNow(watch.id);
      if (!mounted) return;
      setState(() {
        _watches = _watches
            .map((w) => w.id == watch.id ? updated : w)
            .toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Queued sync for "${watch.name}"')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Run failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _runningId = null);
    }
  }

  Future<void> _toggleEnabled(DownloadWatchRecord watch) async {
    try {
      final updated = await ref
          .read(apiClientProvider)
          .updateWatch(watch.id, enabled: !watch.enabled);
      if (!mounted) return;
      setState(() {
        _watches = _watches
            .map((w) => w.id == watch.id ? updated : w)
            .toList();
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Update failed: $e')),
      );
    }
  }

  Future<void> _deleteWatch(DownloadWatchRecord watch) async {
    try {
      await ref.read(apiClientProvider).deleteWatch(watch.id);
      if (!mounted) return;
      setState(() {
        _watches = _watches.where((w) => w.id != watch.id).toList();
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Delete failed: $e')),
      );
    }
  }

  String _formatInterval(int minutes) {
    if (minutes >= 1440 && minutes % 1440 == 0) {
      return '${minutes ~/ 1440}d';
    }
    if (minutes >= 60 && minutes % 60 == 0) {
      return '${minutes ~/ 60}h';
    }
    return '${minutes}m';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      floatingActionButton: FloatingActionButton(
        shape: const CircleBorder(),
        tooltip: 'Add Watch',
        onPressed: () => showWatchFormSheet(
          context: context,
          ref: ref,
          onSaved: () => _loadWatches(silent: true),
        ),
        child: const Icon(Icons.add),
      ),
      body: RefreshIndicator(
        onRefresh: () => _loadWatches(silent: false),
        child: _loading && _watches.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : _error != null && _watches.isEmpty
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
                : _watches.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(32),
                        children: [
                          const SizedBox(height: 56),
                          Icon(
                            Icons.visibility_outlined,
                            size: 56,
                            color: p.contentMuted,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            'No scheduled watches yet',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Tap + to monitor playlists, channels, or artist pages automatically.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 13,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
                        itemCount: _watches.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (ctx, idx) {
                          final watch = _watches[idx];
                          final isRunning = _runningId == watch.id;
                          return Card(
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 7,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: (watch.enabled
                                                  ? p.success
                                                  : p.contentMuted)
                                              .withValues(alpha: 0.14),
                                          borderRadius:
                                              BorderRadius.circular(999),
                                        ),
                                        child: Text(
                                          watch.enabled ? 'Active' : 'Paused',
                                          style: TextStyle(
                                            fontSize: 10.5,
                                            fontWeight: FontWeight.w700,
                                            color: watch.enabled
                                                ? p.success
                                                : p.contentMuted,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 6),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 7,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.info.withValues(alpha: 0.14),
                                          borderRadius:
                                              BorderRadius.circular(999),
                                        ),
                                        child: Text(
                                          'Every ${_formatInterval(watch.intervalMinutes)}',
                                          style: TextStyle(
                                            fontSize: 10.5,
                                            fontWeight: FontWeight.w700,
                                            color: p.info,
                                          ),
                                        ),
                                      ),
                                      const Spacer(),
                                      IconButton(
                                        tooltip: 'Run now',
                                        icon: isRunning
                                            ? const SizedBox(
                                                width: 16,
                                                height: 16,
                                                child:
                                                    CircularProgressIndicator(
                                                  strokeWidth: 2,
                                                ),
                                              )
                                            : Icon(
                                                Icons.play_arrow_rounded,
                                                color: p.accent,
                                                size: 22,
                                              ),
                                        onPressed: isRunning
                                            ? null
                                            : () => _runNow(watch),
                                      ),
                                      IconButton(
                                        tooltip: watch.enabled
                                            ? 'Pause'
                                            : 'Resume',
                                        icon: Icon(
                                          watch.enabled
                                              ? Icons.pause_circle_outline
                                              : Icons.play_circle_outline,
                                          color: p.contentSecondary,
                                          size: 20,
                                        ),
                                        onPressed: () => _toggleEnabled(watch),
                                      ),
                                      IconButton(
                                        tooltip: 'Edit',
                                        icon: Icon(
                                          Icons.edit_outlined,
                                          color: p.contentMuted,
                                          size: 20,
                                        ),
                                        onPressed: () => showWatchFormSheet(
                                          context: context,
                                          ref: ref,
                                          existing: watch,
                                          onSaved: () =>
                                              _loadWatches(silent: true),
                                        ),
                                      ),
                                      IconButton(
                                        tooltip: 'Delete',
                                        icon: Icon(
                                          Icons.delete_outline,
                                          color: p.danger,
                                          size: 20,
                                        ),
                                        onPressed: () => _deleteWatch(watch),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    watch.name,
                                    style: TextStyle(
                                      fontSize: 14.5,
                                      fontWeight: FontWeight.w700,
                                      color: p.contentPrimary,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    watch.url,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: p.contentMuted,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
      ),
    );
  }
}

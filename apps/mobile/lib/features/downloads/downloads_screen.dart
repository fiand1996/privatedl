import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/web_underline_tab_bar.dart';
import '../../core/models/enums.dart';
import '../../core/models/file_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../dashboard/widgets/dashboard_utils.dart';
import '../watches/watches_tab.dart';

enum _DownloadsSubTab { queue, watchlist }

class DownloadsScreen extends ConsumerStatefulWidget {
  const DownloadsScreen({
    super.key,
    this.onLocateInFiles,
  });

  final void Function(String folderPath)? onLocateInFiles;

  @override
  ConsumerState<DownloadsScreen> createState() => _DownloadsScreenState();
}

class _DownloadsScreenState extends ConsumerState<DownloadsScreen> {
  _DownloadsSubTab _subTab = _DownloadsSubTab.queue;
  bool _watchlistActivated = false;
  List<DownloadJobRecord> _jobs = const [];
  bool _loading = true;
  String? _error;
  StreamSubscription<SseEvent>? _sseSub;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _loadJobs(silent: false));
    _sseSub = ref.read(sseProvider.notifier).events.listen((event) {
      if (event.event == SseEventType.downloadQueued ||
          event.event == SseEventType.downloadProgress ||
          event.event == SseEventType.downloadCompleted ||
          event.event == SseEventType.downloadFailed ||
          event.event == SseEventType.downloadCancelled) {
        _loadJobs(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    super.dispose();
  }

  Future<void> _loadJobs({bool silent = false}) async {
    if (!silent && mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final list = await ref.read(apiClientProvider).listDownloads();
      if (!mounted) return;
      setState(() {
        _jobs = list;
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

  Future<void> _showLogsSheet(DownloadJobRecord job) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _DownloadLogsSheet(
        apiClient: ref.read(apiClientProvider),
        job: job,
      ),
    );
  }

  Future<void> _retryJob(String jobId) async {
    try {
      await ref.read(apiClientProvider).retryDownload(jobId);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Download re-queued to resume')),
      );
      _loadJobs(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Retry failed: $e')),
      );
    }
  }

  Future<void> _showEnqueueSheet() async {
    final urlsCtrl = TextEditingController();
    final subPathCtrl = TextEditingController();
    var selectedEngine = DownloadEngine.auto;
    var submitting = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (sheetCtx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final p = ctx.palette;
            return Padding(
              padding: EdgeInsets.only(
                left: 16,
                right: 16,
                top: 16,
                bottom: MediaQuery.viewInsetsOf(ctx).bottom + 20,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Queue Downloads',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: urlsCtrl,
                    minLines: 3,
                    maxLines: 5,
                    decoration: const InputDecoration(
                      labelText: 'URLs (one per line)',
                      hintText: 'https://...',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<DownloadEngine>(
                    initialValue: selectedEngine,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Engine',
                      border: OutlineInputBorder(),
                    ),
                    items: DownloadEngine.values
                        .map(
                          (e) => DropdownMenuItem(
                            value: e,
                            child: Text(e.label),
                          ),
                        )
                        .toList(),
                    onChanged: (val) {
                      if (val != null) {
                        setSheetState(() => selectedEngine = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: subPathCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Target Subfolder (Optional)',
                      hintText: 'e.g. youtube/music',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: submitting
                        ? null
                        : () async {
                            final urls = urlsCtrl.text
                                .split(RegExp(r'\r?\n'))
                                .map((s) => s.trim())
                                .where((s) => s.isNotEmpty)
                                .toList();
                            if (urls.isEmpty) return;
                            setSheetState(() => submitting = true);
                            try {
                              final count = await ref
                                  .read(apiClientProvider)
                                  .enqueueDownloads(
                                    urls: urls,
                                    engine: selectedEngine,
                                    targetSubPath: subPathCtrl.text.trim(),
                                  );
                              if (!ctx.mounted) return;
                              Navigator.of(ctx).pop();
                              if (mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text('Queued $count download(s)'),
                                  ),
                                );
                                _loadJobs(silent: true);
                              }
                            } catch (e) {
                              setSheetState(() => submitting = false);
                              if (mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text('Failed: $e')),
                                );
                              }
                            }
                          },
                    icon: const Icon(Icons.download_rounded),
                    label: Text(submitting ? 'Queueing...' : 'Queue Downloads'),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  String? _formatDownloadedFiles(DownloadJobRecord job) {
    if (job.totalItems != null && job.totalItems! > 0) {
      final label = job.totalItems == 1 ? 'file' : 'files';
      return '${job.downloadedItems} / ${job.totalItems} $label';
    }
    if (job.downloadedItems > 0) {
      final label = job.downloadedItems == 1 ? 'file' : 'files';
      return '${job.downloadedItems} $label';
    }
    return null;
  }

  Color _statusColor(AppPalette p, DownloadStatus status) {
    return switch (status) {
      DownloadStatus.completed => p.success,
      DownloadStatus.running => p.info,
      DownloadStatus.failed => p.danger,
      DownloadStatus.cancelled => p.warning,
      DownloadStatus.queued => p.contentMuted,
    };
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Column(
      children: [
        Container(
          color: p.surface.withValues(alpha: 0.5),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: WebUnderlineTabBar<_DownloadsSubTab>(
            selected: _subTab,
            onChanged: (next) => setState(() {
              _subTab = next;
              if (next == _DownloadsSubTab.watchlist) {
                _watchlistActivated = true;
              }
            }),
            items: const [
              WebUnderlineTabItem(
                value: _DownloadsSubTab.queue,
                label: 'Queue',
                icon: Icons.download_outlined,
              ),
              WebUnderlineTabItem(
                value: _DownloadsSubTab.watchlist,
                label: 'Watchlist',
                icon: Icons.visibility_outlined,
              ),
            ],
          ),
        ),
        Expanded(
          child: IndexedStack(
            index: _subTab.index,
            children: [
              Scaffold(
                floatingActionButton: FloatingActionButton(
                  shape: const CircleBorder(),
                  tooltip: 'Add URLs',
                  onPressed: _showEnqueueSheet,
                  child: const Icon(Icons.add),
                ),
                body: RefreshIndicator(
        onRefresh: () => _loadJobs(silent: false),
        child: _loading && _jobs.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : _error != null && _jobs.isEmpty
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
                : _jobs.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(32),
                        children: [
                          const SizedBox(height: 64),
                          Icon(
                            Icons.download_for_offline_outlined,
                            size: 56,
                            color: p.contentMuted,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            'No downloads yet',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Tap "Add URLs" to queue yt-dlp or gallery-dl jobs into your download folder.',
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
                        itemCount: _jobs.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (ctx, idx) {
                          final job = _jobs[idx];
                          final tone = _statusColor(p, job.status);
                          final filesLabel = _formatDownloadedFiles(job);
                          return Card(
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
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 7,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: tone.withValues(alpha: 0.14),
                                          borderRadius:
                                              BorderRadius.circular(999),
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
                                          '· $filesLabel',
                                          style: TextStyle(
                                            fontSize: 11,
                                            fontWeight: FontWeight.w600,
                                            color: p.info,
                                          ),
                                        ),
                                      if (job.status ==
                                              DownloadStatus.running &&
                                          job.progressPercent != null)
                                        Text(
                                          '· ${job.progressPercent!.round()}%',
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
                                    ClipRRect(
                                      borderRadius: BorderRadius.circular(999),
                                      child: LinearProgressIndicator(
                                        value: (job.progressPercent! / 100)
                                            .clamp(0.0, 1.0),
                                        minHeight: 4,
                                      ),
                                    ),
                                  ],
                                  if (job.errorMessage != null) ...[
                                    const SizedBox(height: 4),
                                    Text(
                                      job.errorMessage!,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 11,
                                        color: p.danger,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (job.status == DownloadStatus.completed &&
                                      widget.onLocateInFiles != null)
                                    IconButton(
                                      tooltip: 'Locate in File Manager',
                                      icon: Icon(
                                        Icons.folder_open_rounded,
                                        color: p.accent,
                                        size: 20,
                                      ),
                                      onPressed: () => widget.onLocateInFiles!(
                                        resolveLocateFolderPath(job),
                                      ),
                                    ),
                                  IconButton(
                                    tooltip: 'CLI Logs',
                                    icon: Icon(
                                      Icons.terminal_rounded,
                                      color: p.contentMuted,
                                      size: 20,
                                    ),
                                    onPressed: () => _showLogsSheet(job),
                                  ),
                                  if (job.status == DownloadStatus.failed ||
                                      job.status == DownloadStatus.cancelled)
                                    IconButton(
                                      tooltip: 'Retry / Resume',
                                      icon: Icon(
                                        Icons.refresh_rounded,
                                        color: p.accent,
                                        size: 20,
                                      ),
                                      onPressed: () => _retryJob(job.id),
                                    ),
                                  if (job.status == DownloadStatus.queued ||
                                      job.status == DownloadStatus.running)
                                    IconButton(
                                      tooltip: 'Cancel',
                                      icon: Icon(
                                        Icons.cancel_outlined,
                                        color: p.warning,
                                        size: 20,
                                      ),
                                      onPressed: () async {
                                        await ref
                                            .read(apiClientProvider)
                                            .cancelDownload(job.id);
                                        _loadJobs(silent: true);
                                      },
                                    ),
                                  IconButton(
                                    tooltip: 'Remove',
                                    icon: Icon(
                                      Icons.delete_outline,
                                      color: p.danger,
                                      size: 20,
                                    ),
                                    onPressed: () async {
                                      await ref
                                          .read(apiClientProvider)
                                          .deleteDownload(job.id);
                                      _loadJobs(silent: true);
                                    },
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
              ),
              ),
              if (_watchlistActivated)
                const WatchesTab()
              else
                const SizedBox.shrink(),
            ],
          ),
        ),
      ],
    );
  }
}

class _DownloadLogLine {
  const _DownloadLogLine({
    required this.seq,
    required this.stream,
    required this.text,
  });

  final int seq;
  final String stream;
  final String text;
}

class _DownloadLogsSheet extends StatefulWidget {
  const _DownloadLogsSheet({required this.apiClient, required this.job});

  final PrivateDlApiClient apiClient;
  final DownloadJobRecord job;

  @override
  State<_DownloadLogsSheet> createState() => _DownloadLogsSheetState();
}

class _DownloadLogsSheetState extends State<_DownloadLogsSheet> {
  final _scrollCtrl = ScrollController();
  final _cancelToken = CancelToken();
  final List<_DownloadLogLine> _entries = [];
  StreamSubscription<String>? _lineSub;
  String _statusLabel = 'Connecting';

  @override
  void initState() {
    super.initState();
    Future.microtask(_startStream);
  }

  @override
  void dispose() {
    _lineSub?.cancel();
    if (!_cancelToken.isCancelled) {
      _cancelToken.cancel('sheet closed');
    }
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scrollCtrl.hasClients) return;
      _scrollCtrl.jumpTo(_scrollCtrl.position.maxScrollExtent);
    });
  }

  Future<void> _startStream() async {
    try {
      final response = await widget.apiClient.openDownloadLogStream(
        widget.job.id,
        cancelToken: _cancelToken,
      );
      final body = response.data;
      if (body == null || !mounted) return;

      String currentEvent = '';
      final dataLines = <String>[];

      void dispatchFrame() {
        if (dataLines.isEmpty) {
          currentEvent = '';
          return;
        }
        final rawData = dataLines.join('\n');
        dataLines.clear();
        final eventName = currentEvent;
        currentEvent = '';

        try {
          final parsed = jsonDecode(rawData);
          if (parsed is! Map<String, dynamic>) return;

          if (eventName == 'snapshot') {
            final rawEntries = parsed['entries'] as List<dynamic>? ?? const [];
            final status = parsed['status'] as String?;
            final next = rawEntries
                .whereType<Map<String, dynamic>>()
                .map(
                  (e) => _DownloadLogLine(
                    seq: (e['seq'] as num?)?.toInt() ?? 0,
                    stream: (e['stream'] as String?) ?? 'stdout',
                    text: (e['text'] as String?) ?? '',
                  ),
                )
                .toList();
            if (!mounted) return;
            setState(() {
              _entries
                ..clear()
                ..addAll(next);
              _statusLabel = (status == 'queued' || status == 'running')
                  ? 'Live'
                  : 'Snapshot';
            });
            _scrollToBottom();
          } else if (eventName == 'log') {
            final rawEntries = parsed['entries'] as List<dynamic>? ?? const [];
            final added = rawEntries
                .whereType<Map<String, dynamic>>()
                .map(
                  (e) => _DownloadLogLine(
                    seq: (e['seq'] as num?)?.toInt() ?? 0,
                    stream: (e['stream'] as String?) ?? 'stdout',
                    text: (e['text'] as String?) ?? '',
                  ),
                )
                .toList();
            if (added.isEmpty || !mounted) return;
            setState(() {
              _statusLabel = 'Live';
              _entries.addAll(added);
              if (_entries.length > 500) {
                _entries.removeRange(0, _entries.length - 500);
              }
            });
            _scrollToBottom();
          } else if (eventName == 'end') {
            if (mounted) setState(() => _statusLabel = 'Snapshot');
          }
        } catch (_) {
          // ignore malformed frame
        }
      }

      _lineSub = body.stream
          .cast<List<int>>()
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .listen(
            (line) {
              if (line.isEmpty) {
                dispatchFrame();
                return;
              }
              if (line.startsWith(':')) return;
              if (line.startsWith('event:')) {
                currentEvent = line.substring(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.add(line.substring(5).trimLeft());
              }
            },
            onDone: () {
              dispatchFrame();
              if (mounted) setState(() => _statusLabel = 'Snapshot');
            },
            onError: (_) {
              if (mounted) setState(() => _statusLabel = 'Disconnected');
            },
            cancelOnError: true,
          );
    } catch (_) {
      if (mounted) setState(() => _statusLabel = 'Disconnected');
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final height = MediaQuery.sizeOf(context).height * 0.72;

    return SizedBox(
      height: height,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
            child: Row(
              children: [
                Icon(Icons.terminal_rounded, color: p.accent, size: 20),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'CLI Logs · ${widget.job.engine.label} ($_statusLabel)',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                      Text(
                        widget.job.title ?? widget.job.url,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 11, color: p.contentMuted),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Copy',
                  icon: Icon(Icons.copy_rounded, size: 18, color: p.contentMuted),
                  onPressed: _entries.isEmpty
                      ? null
                      : () async {
                          await Clipboard.setData(
                            ClipboardData(
                              text: _entries.map((e) => e.text).join('\n'),
                            ),
                          );
                          if (!context.mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Logs copied')),
                          );
                        },
                ),
                IconButton(
                  tooltip: 'Close',
                  icon: Icon(Icons.close, size: 20, color: p.contentMuted),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),
          Divider(height: 1, color: p.borderSubtle),
          Expanded(
            child: Container(
              width: double.infinity,
              color: p.canvas,
              child: _entries.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          _statusLabel == 'Live' || _statusLabel == 'Connecting'
                              ? 'Waiting for CLI output...'
                              : 'No buffered CLI logs available for this job.',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 12, color: p.contentMuted),
                        ),
                      ),
                    )
                  : ListView.builder(
                      controller: _scrollCtrl,
                      padding: const EdgeInsets.all(12),
                      itemCount: _entries.length,
                      itemBuilder: (_, i) {
                        final entry = _entries[i];
                        final color = switch (entry.stream) {
                          'stderr' => p.danger,
                          'system' => p.accent,
                          _ => p.contentPrimary,
                        };
                        return SelectableText(
                          entry.text,
                          style: TextStyle(
                            fontFamily: 'monospace',
                            fontSize: 11.5,
                            height: 1.4,
                            color: color,
                          ),
                        );
                      },
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

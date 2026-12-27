import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';
import 'package:video_player/video_player.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../core/models/enums.dart';
import '../../core/models/file_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';

enum FilePreviewKind { image, video, audio, pdf, text, unsupported }

const int _maxTextPreviewBytes = 2 * 1024 * 1024; // 2 MB

const Set<String> _textExtensions = {
  'txt',
  'md',
  'markdown',
  'json',
  'srt',
  'vtt',
  'ass',
  'ssa',
  'nfo',
  'csv',
  'xml',
  'log',
  'yaml',
  'yml',
  'ini',
  'conf',
  'toml',
  'm3u',
  'm3u8',
};

FilePreviewKind resolveFilePreviewKind(FileEntry entry) {
  final ext = (entry.extension ?? '').toLowerCase();
  final mime = (entry.mimeType ?? '').toLowerCase();

  if (entry.category == FileCategory.image || mime.startsWith('image/')) {
    return FilePreviewKind.image;
  }
  if (entry.category == FileCategory.video || mime.startsWith('video/')) {
    return FilePreviewKind.video;
  }
  if (entry.category == FileCategory.audio || mime.startsWith('audio/')) {
    return FilePreviewKind.audio;
  }
  if (ext == 'pdf' || mime == 'application/pdf') {
    return FilePreviewKind.pdf;
  }
  if (_textExtensions.contains(ext) ||
      mime.startsWith('text/') ||
      mime.startsWith('application/json')) {
    return FilePreviewKind.text;
  }
  return FilePreviewKind.unsupported;
}

String _formatBytes(int bytes) {
  if (bytes < 1024) return '$bytes B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  var val = bytes / 1024;
  var idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return '${val >= 100 ? val.toStringAsFixed(0) : val.toStringAsFixed(1)} ${units[idx]}';
}

String _formatDuration(Duration d) {
  final totalSeconds = d.inSeconds.clamp(0, 359999);
  final hours = totalSeconds ~/ 3600;
  final minutes = (totalSeconds % 3600) ~/ 60;
  final seconds = totalSeconds % 60;
  final mm = minutes.toString().padLeft(2, '0');
  final ss = seconds.toString().padLeft(2, '0');
  if (hours > 0) {
    return '$hours:$mm:$ss';
  }
  return '$mm:$ss';
}

IconData _iconForEntry(FileEntry entry) {
  return switch (entry.category) {
    FileCategory.video => Icons.movie_outlined,
    FileCategory.image => Icons.image_outlined,
    FileCategory.audio => Icons.audiotrack_outlined,
    FileCategory.archive => Icons.folder_zip_outlined,
    FileCategory.document => Icons.description_outlined,
    _ => Icons.insert_drive_file_outlined,
  };
}

Color _colorForEntry(AppPalette p, FileEntry entry) {
  return switch (entry.category) {
    FileCategory.video => p.info,
    FileCategory.image => p.success,
    FileCategory.audio => p.warning,
    FileCategory.archive => p.accent,
    _ => p.contentMuted,
  };
}

class FilePreviewScreen extends ConsumerStatefulWidget {
  const FilePreviewScreen({
    super.key,
    required this.files,
    required this.initialIndex,
  });

  final List<FileEntry> files;
  final int initialIndex;

  @override
  ConsumerState<FilePreviewScreen> createState() => _FilePreviewScreenState();
}

class _FilePreviewScreenState extends ConsumerState<FilePreviewScreen> {
  late final List<FileEntry> _files;
  late int _currentIndex;
  late final PageController _pageController;

  bool _zoomLocked = false;
  bool _actionBusy = false;
  bool _deletedAny = false;

  @override
  void initState() {
    super.initState();
    _files = List<FileEntry>.from(widget.files);
    _currentIndex = widget.initialIndex.clamp(
      0,
      _files.isEmpty ? 0 : _files.length - 1,
    );
    _pageController = PageController(initialPage: _currentIndex);
  }

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  FileEntry get _activeEntry => _files[_currentIndex];

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _cleanupTempFile(File file) async {
    try {
      final parent = file.parent;
      if (await file.exists()) await file.delete();
      if (await parent.exists() && parent.path.contains('pdl_')) {
        await parent.delete(recursive: true);
      }
    } catch (_) {
      // Ignore temporary file cleanup errors
    }
  }

  Future<void> _downloadActive() async {
    if (_actionBusy || _files.isEmpty) return;
    final entry = _activeEntry;
    final api = ref.read(apiClientProvider);
    final deviceDownloads = ref.read(deviceDownloadServiceProvider);

    setState(() => _actionBusy = true);
    File? tempFile;
    var keepTemp = false;
    try {
      tempFile = await api.downloadFileToTemp(entry.path, entry.name);
      final savedPath = await deviceDownloads.saveFileToDownloads(
        filePath: tempFile.path,
        fileName: entry.name,
        mimeType: entry.mimeType,
      );
      if (savedPath == null) {
        keepTemp = true;
        await SharePlus.instance.share(
          ShareParams(
            files: [
              XFile(
                tempFile.path,
                name: entry.name,
                mimeType: entry.mimeType,
              ),
            ],
          ),
        );
      } else {
        _showSnack('Saved to $savedPath');
      }
    } catch (e) {
      _showSnack('Download failed: $e');
    } finally {
      if (tempFile != null && !keepTemp) {
        await _cleanupTempFile(tempFile);
      }
      if (mounted) {
        setState(() => _actionBusy = false);
      }
    }
  }

  Future<void> _shareActive() async {
    if (_actionBusy || _files.isEmpty) return;
    final entry = _activeEntry;
    final api = ref.read(apiClientProvider);

    setState(() => _actionBusy = true);
    try {
      final tempFile = await api.downloadFileToTemp(entry.path, entry.name);
      await SharePlus.instance.share(
        ShareParams(
          files: [
            XFile(
              tempFile.path,
              name: entry.name,
              mimeType: entry.mimeType,
            ),
          ],
        ),
      );
    } catch (e) {
      _showSnack('Share failed: $e');
    } finally {
      if (mounted) {
        setState(() => _actionBusy = false);
      }
    }
  }

  Future<void> _deleteActive() async {
    if (_actionBusy || _files.isEmpty) return;
    final entry = _activeEntry;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Permanently?'),
        content: Text(
          'Permanently delete "${entry.name}" from disk? This cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: context.palette.danger,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _actionBusy = true);
    try {
      await ref.read(apiClientProvider).deleteFileEntries(paths: [entry.path]);
      _deletedAny = true;
      _files.removeAt(_currentIndex);
      if (!mounted) return;

      if (_files.isEmpty) {
        Navigator.of(context).pop(true);
        return;
      }

      final nextIdx = _currentIndex.clamp(0, _files.length - 1);
      setState(() {
        _currentIndex = nextIdx;
        _zoomLocked = false;
        _actionBusy = false;
      });
      _pageController.jumpToPage(nextIdx);
      _showSnack('Deleted "${entry.name}"');
    } catch (e) {
      if (mounted) {
        setState(() => _actionBusy = false);
        _showSnack('Delete failed: $e');
      }
    }
  }

  void _goToPage(int index) {
    if (index < 0 || index >= _files.length || index == _currentIndex) return;
    setState(() => _zoomLocked = false);
    _pageController.animateToPage(
      index,
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    if (_files.isEmpty) {
      return Scaffold(
        backgroundColor: p.canvas,
        appBar: AppBar(title: const Text('Preview')),
        body: const Center(child: Text('No file to preview')),
      );
    }

    final entry = _activeEntry;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          Navigator.of(context).pop(_deletedAny);
        }
      },
      child: Scaffold(
        backgroundColor: p.canvas,
        appBar: AppBar(
          backgroundColor: p.surface,
          surfaceTintColor: Colors.transparent,
          leading: IconButton(
            tooltip: 'Close',
            icon: const Icon(Icons.close_rounded),
            onPressed: () => Navigator.of(context).pop(_deletedAny),
          ),
          titleSpacing: 0,
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                entry.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                  color: p.contentPrimary,
                ),
              ),
              Text(
                '${_currentIndex + 1} / ${_files.length} · ${_formatBytes(entry.sizeBytes)}',
                style: TextStyle(
                  fontSize: 11.5,
                  color: p.contentMuted,
                ),
              ),
            ],
          ),
          actions: [
            if (_actionBusy)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: p.accent,
                  ),
                ),
              )
            else ...[
              IconButton(
                tooltip: 'Download',
                icon: const Icon(Icons.download_outlined),
                onPressed: _downloadActive,
              ),
              IconButton(
                tooltip: 'Share',
                icon: const Icon(Icons.share_outlined),
                onPressed: _shareActive,
              ),
              IconButton(
                tooltip: 'Delete',
                icon: Icon(Icons.delete_outline, color: p.danger),
                onPressed: _deleteActive,
              ),
            ],
          ],
        ),
        body: Column(
          children: [
            Expanded(
              child: PageView.builder(
                controller: _pageController,
                physics: _zoomLocked
                    ? const NeverScrollableScrollPhysics()
                    : const BouncingScrollPhysics(),
                itemCount: _files.length,
                onPageChanged: (idx) {
                  setState(() {
                    _currentIndex = idx;
                    _zoomLocked = false;
                  });
                },
                itemBuilder: (ctx, idx) {
                  final item = _files[idx];
                  final kind = resolveFilePreviewKind(item);
                  final isActive = idx == _currentIndex;

                  return switch (kind) {
                    FilePreviewKind.image => _ImagePreviewPage(
                        key: ValueKey('img:${item.path}'),
                        entry: item,
                        onZoomChanged: (zoomed) {
                          if (isActive && _zoomLocked != zoomed) {
                            setState(() => _zoomLocked = zoomed);
                          }
                        },
                        onDownload: _downloadActive,
                        onShare: _shareActive,
                      ),
                    FilePreviewKind.video => _MediaPlayerPage(
                        key: ValueKey('vid:${item.path}'),
                        entry: item,
                        isAudioOnly: false,
                        isActive: isActive,
                        onDownload: _downloadActive,
                        onShare: _shareActive,
                      ),
                    FilePreviewKind.audio => _MediaPlayerPage(
                        key: ValueKey('aud:${item.path}'),
                        entry: item,
                        isAudioOnly: true,
                        isActive: isActive,
                        onDownload: _downloadActive,
                        onShare: _shareActive,
                      ),
                    FilePreviewKind.text => _TextPreviewPage(
                        key: ValueKey('txt:${item.path}'),
                        entry: item,
                        onDownload: _downloadActive,
                        onShare: _shareActive,
                      ),
                    FilePreviewKind.pdf => _PdfPreviewPage(
                        key: ValueKey('pdf:${item.path}'),
                        entry: item,
                        onDownload: _downloadActive,
                        onShare: _shareActive,
                      ),
                    FilePreviewKind.unsupported => _UnsupportedPreviewPage(
                        key: ValueKey('raw:${item.path}'),
                        entry: item,
                        onDownload: _downloadActive,
                        onShare: _shareActive,
                      ),
                  };
                },
              ),
            ),
            if (_files.length > 1)
              Container(
                decoration: BoxDecoration(
                  color: p.surface,
                  border: Border(top: BorderSide(color: p.borderSubtle)),
                ),
                padding: EdgeInsets.fromLTRB(
                  12,
                  6,
                  12,
                  6 + MediaQuery.of(context).padding.bottom,
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton.icon(
                      onPressed: _currentIndex > 0
                          ? () => _goToPage(_currentIndex - 1)
                          : null,
                      icon: const Icon(Icons.chevron_left_rounded, size: 20),
                      label: const Text('Prev'),
                    ),
                    Text(
                      '${_currentIndex + 1} / ${_files.length}',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: p.contentSecondary,
                      ),
                    ),
                    TextButton.icon(
                      iconAlignment: IconAlignment.end,
                      onPressed: _currentIndex < _files.length - 1
                          ? () => _goToPage(_currentIndex + 1)
                          : null,
                      icon: const Icon(Icons.chevron_right_rounded, size: 20),
                      label: const Text('Next'),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _UnsupportedPreviewPage extends StatelessWidget {
  const _UnsupportedPreviewPage({
    super.key,
    required this.entry,
    required this.onDownload,
    required this.onShare,
    this.reason,
  });

  final FileEntry entry;
  final VoidCallback onDownload;
  final VoidCallback onShare;
  final String? reason;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Container(
          constraints: const BoxConstraints(maxWidth: 380),
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            color: p.elevated,
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: p.borderDefault),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 60,
                height: 60,
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.borderSubtle),
                ),
                child: Icon(
                  _iconForEntry(entry),
                  size: 30,
                  color: _colorForEntry(p, entry),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                entry.name,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: p.contentPrimary,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                reason ?? 'Preview is not available for this file type.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 12.5,
                  height: 1.4,
                  color: p.contentMuted,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                '${_formatBytes(entry.sizeBytes)}'
                '${entry.mimeType != null ? ' · ${entry.mimeType}' : ''}',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 11.5,
                  color: p.contentSubtle,
                ),
              ),
              const SizedBox(height: 20),
              Wrap(
                spacing: 10,
                runSpacing: 8,
                alignment: WrapAlignment.center,
                children: [
                  FilledButton.icon(
                    onPressed: onDownload,
                    icon: const Icon(Icons.download_outlined, size: 18),
                    label: const Text('Download'),
                  ),
                  OutlinedButton.icon(
                    onPressed: onShare,
                    icon: const Icon(Icons.share_outlined, size: 18),
                    label: const Text('Share'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ImagePreviewPage extends ConsumerStatefulWidget {
  const _ImagePreviewPage({
    super.key,
    required this.entry,
    required this.onZoomChanged,
    required this.onDownload,
    required this.onShare,
  });

  final FileEntry entry;
  final ValueChanged<bool> onZoomChanged;
  final VoidCallback onDownload;
  final VoidCallback onShare;

  @override
  ConsumerState<_ImagePreviewPage> createState() => _ImagePreviewPageState();
}

class _ImagePreviewPageState extends ConsumerState<_ImagePreviewPage> {
  final TransformationController _transformCtrl = TransformationController();
  bool _isZoomed = false;

  @override
  void initState() {
    super.initState();
    _transformCtrl.addListener(_handleTransformChanged);
  }

  @override
  void dispose() {
    _transformCtrl.removeListener(_handleTransformChanged);
    _transformCtrl.dispose();
    super.dispose();
  }

  void _handleTransformChanged() {
    final scale = _transformCtrl.value.getMaxScaleOnAxis();
    final nextZoomed = scale > 1.05;
    if (nextZoomed != _isZoomed) {
      _isZoomed = nextZoomed;
      widget.onZoomChanged(nextZoomed);
    }
  }

  void _toggleDoubleTapZoom() {
    if (_isZoomed) {
      _transformCtrl.value = Matrix4.identity();
    } else {
      _transformCtrl.value = Matrix4.diagonal3Values(2.2, 2.2, 1.0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final url = api.buildFileInlineUrl(widget.entry.path);

    if (url == null) {
      return _UnsupportedPreviewPage(
        entry: widget.entry,
        onDownload: widget.onDownload,
        onShare: widget.onShare,
        reason: 'Server URL is not configured.',
      );
    }

    return GestureDetector(
      onDoubleTap: _toggleDoubleTapZoom,
      child: InteractiveViewer(
        transformationController: _transformCtrl,
        minScale: 1.0,
        maxScale: 4.0,
        panEnabled: _isZoomed,
        child: Center(
          child: Image.network(
            url,
            headers: api.authHeaders,
            fit: BoxFit.contain,
            loadingBuilder: (ctx, child, progress) {
              if (progress == null) return child;
              final expected = progress.expectedTotalBytes;
              final value = expected != null && expected > 0
                  ? progress.cumulativeBytesLoaded / expected
                  : null;
              return Center(
                child: CircularProgressIndicator(
                  value: value,
                  color: p.accent,
                ),
              );
            },
            errorBuilder: (_, _, _) => _UnsupportedPreviewPage(
              entry: widget.entry,
              onDownload: widget.onDownload,
              onShare: widget.onShare,
              reason: 'Could not render this image format.',
            ),
          ),
        ),
      ),
    );
  }
}

class _MediaPlayerPage extends ConsumerStatefulWidget {
  const _MediaPlayerPage({
    super.key,
    required this.entry,
    required this.isAudioOnly,
    required this.isActive,
    required this.onDownload,
    required this.onShare,
  });

  final FileEntry entry;
  final bool isAudioOnly;
  final bool isActive;
  final VoidCallback onDownload;
  final VoidCallback onShare;

  @override
  ConsumerState<_MediaPlayerPage> createState() => _MediaPlayerPageState();
}

class _MediaPlayerPageState extends ConsumerState<_MediaPlayerPage> {
  VideoPlayerController? _controller;
  bool _initializing = true;
  bool _showControls = true;
  bool _muted = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _initPlayer();
  }

  @override
  void didUpdateWidget(covariant _MediaPlayerPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.isActive && !widget.isActive) {
      _controller?.pause();
    }
  }

  @override
  void dispose() {
    _controller?.removeListener(_onControllerTick);
    _controller?.dispose();
    super.dispose();
  }

  void _onControllerTick() {
    if (mounted) {
      setState(() {});
    }
  }

  Future<void> _initPlayer() async {
    final api = ref.read(apiClientProvider);
    final url = api.buildFileInlineUrl(widget.entry.path);
    if (url == null) {
      if (mounted) {
        setState(() {
          _initializing = false;
          _error = 'Server URL is not configured.';
        });
      }
      return;
    }

    if (Platform.environment['FLUTTER_TEST'] == 'true') {
      if (mounted) {
        setState(() {
          _initializing = false;
          _error = 'Native media playback is unavailable in widget tests.';
        });
      }
      return;
    }

    try {
      final controller = VideoPlayerController.networkUrl(
        Uri.parse(url),
        httpHeaders: api.authHeaders,
      );
      _controller = controller;
      await controller.initialize();
      controller.addListener(_onControllerTick);
      if (widget.isActive) {
        await controller.play();
      }
      if (mounted) {
        setState(() {
          _initializing = false;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _initializing = false;
          _error =
              'Unable to play this ${widget.isAudioOnly ? 'audio' : 'video'} stream natively.';
        });
      }
    }
  }

  void _togglePlayPause() {
    final ctrl = _controller;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    if (ctrl.value.isPlaying) {
      ctrl.pause();
    } else {
      if (ctrl.value.position >= ctrl.value.duration &&
          ctrl.value.duration > Duration.zero) {
        ctrl.seekTo(Duration.zero);
      }
      ctrl.play();
    }
  }

  void _seekRelative(int deltaSeconds) {
    final ctrl = _controller;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    final dur = ctrl.value.duration;
    final nextMs = (ctrl.value.position.inMilliseconds + deltaSeconds * 1000)
        .clamp(0, dur.inMilliseconds);
    ctrl.seekTo(Duration(milliseconds: nextMs));
  }

  void _toggleMute() {
    final ctrl = _controller;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    final nextMuted = !_muted;
    ctrl.setVolume(nextMuted ? 0.0 : 1.0);
    setState(() => _muted = nextMuted);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    if (_initializing) {
      return Center(
        child: CircularProgressIndicator(color: p.accent),
      );
    }

    final ctrl = _controller;
    if (_error != null || ctrl == null || !ctrl.value.isInitialized) {
      return _UnsupportedPreviewPage(
        entry: widget.entry,
        onDownload: widget.onDownload,
        onShare: widget.onShare,
        reason: _error ?? 'Could not initialize media player.',
      );
    }

    final value = ctrl.value;
    final durationMs = value.duration.inMilliseconds;
    final positionMs = value.position.inMilliseconds.clamp(
      0,
      durationMs > 0 ? durationMs : 1,
    );

    if (widget.isAudioOnly) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Container(
            constraints: const BoxConstraints(maxWidth: 420),
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: p.elevated,
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: p.borderDefault),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 72,
                  height: 72,
                  decoration: BoxDecoration(
                    color: p.surface,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: p.borderSubtle),
                  ),
                  child: Icon(
                    Icons.audiotrack_outlined,
                    size: 36,
                    color: p.warning,
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  widget.entry.name,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  _formatBytes(widget.entry.sizeBytes),
                  style: TextStyle(fontSize: 12, color: p.contentMuted),
                ),
                const SizedBox(height: 20),
                Slider(
                  value: durationMs > 0 ? positionMs.toDouble() : 0.0,
                  max: durationMs > 0 ? durationMs.toDouble() : 1.0,
                  onChanged: durationMs > 0
                      ? (v) => ctrl.seekTo(Duration(milliseconds: v.round()))
                      : null,
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        _formatDuration(value.position),
                        style: TextStyle(fontSize: 11.5, color: p.contentMuted),
                      ),
                      Text(
                        _formatDuration(value.duration),
                        style: TextStyle(fontSize: 11.5, color: p.contentMuted),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    IconButton(
                      tooltip: 'Rewind 10s',
                      onPressed: () => _seekRelative(-10),
                      icon: const Icon(Icons.replay_10_rounded, size: 26),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        shape: const CircleBorder(),
                        padding: const EdgeInsets.all(14),
                      ),
                      onPressed: _togglePlayPause,
                      child: Icon(
                        value.isPlaying
                            ? Icons.pause_rounded
                            : Icons.play_arrow_rounded,
                        size: 28,
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton(
                      tooltip: 'Forward 10s',
                      onPressed: () => _seekRelative(10),
                      icon: const Icon(Icons.forward_10_rounded, size: 26),
                    ),
                    const SizedBox(width: 4),
                    IconButton(
                      tooltip: _muted ? 'Unmute' : 'Mute',
                      onPressed: _toggleMute,
                      icon: Icon(
                        _muted
                            ? Icons.volume_off_rounded
                            : Icons.volume_up_rounded,
                        size: 22,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    }

    final aspectRatio =
        value.aspectRatio > 0 ? value.aspectRatio : (16 / 9);

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => setState(() => _showControls = !_showControls),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Center(
            child: AspectRatio(
              aspectRatio: aspectRatio,
              child: VideoPlayer(ctrl),
            ),
          ),
          if (value.isBuffering)
            CircularProgressIndicator(color: p.accent),
          if (_showControls)
            Positioned.fill(
              child: Container(
                color: p.canvas.withValues(alpha: 0.35),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        IconButton.filledTonal(
                          tooltip: 'Rewind 10s',
                          onPressed: () => _seekRelative(-10),
                          icon: const Icon(Icons.replay_10_rounded, size: 26),
                        ),
                        const SizedBox(width: 16),
                        IconButton.filled(
                          tooltip: value.isPlaying ? 'Pause' : 'Play',
                          iconSize: 34,
                          padding: const EdgeInsets.all(14),
                          onPressed: _togglePlayPause,
                          icon: Icon(
                            value.isPlaying
                                ? Icons.pause_rounded
                                : Icons.play_arrow_rounded,
                          ),
                        ),
                        const SizedBox(width: 16),
                        IconButton.filledTonal(
                          tooltip: 'Forward 10s',
                          onPressed: () => _seekRelative(10),
                          icon: const Icon(Icons.forward_10_rounded, size: 26),
                        ),
                      ],
                    ),
                    Container(
                      margin: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: p.elevated.withValues(alpha: 0.92),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Row(
                        children: [
                          Text(
                            _formatDuration(value.position),
                            style: TextStyle(
                              fontSize: 11.5,
                              color: p.contentSecondary,
                            ),
                          ),
                          Expanded(
                            child: Slider(
                              value:
                                  durationMs > 0 ? positionMs.toDouble() : 0.0,
                              max: durationMs > 0 ? durationMs.toDouble() : 1.0,
                              onChanged: durationMs > 0
                                  ? (v) => ctrl.seekTo(
                                        Duration(milliseconds: v.round()),
                                      )
                                  : null,
                            ),
                          ),
                          Text(
                            _formatDuration(value.duration),
                            style: TextStyle(
                              fontSize: 11.5,
                              color: p.contentSecondary,
                            ),
                          ),
                          IconButton(
                            tooltip: _muted ? 'Unmute' : 'Mute',
                            visualDensity: VisualDensity.compact,
                            onPressed: _toggleMute,
                            icon: Icon(
                              _muted
                                  ? Icons.volume_off_rounded
                                  : Icons.volume_up_rounded,
                              size: 20,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _TextPreviewPage extends ConsumerStatefulWidget {
  const _TextPreviewPage({
    super.key,
    required this.entry,
    required this.onDownload,
    required this.onShare,
  });

  final FileEntry entry;
  final VoidCallback onDownload;
  final VoidCallback onShare;

  @override
  ConsumerState<_TextPreviewPage> createState() => _TextPreviewPageState();
}

class _TextPreviewPageState extends ConsumerState<_TextPreviewPage> {
  final CancelToken _cancelToken = CancelToken();
  String? _content;
  String? _error;
  bool _loading = true;
  bool _wrapLines = true;

  @override
  void initState() {
    super.initState();
    _loadText();
  }

  @override
  void dispose() {
    _cancelToken.cancel('Preview disposed');
    super.dispose();
  }

  Future<void> _loadText() async {
    if (widget.entry.sizeBytes > _maxTextPreviewBytes) {
      setState(() {
        _loading = false;
        _error =
            'File is too large for inline text preview (${_formatBytes(widget.entry.sizeBytes)}).';
      });
      return;
    }

    try {
      var raw = await ref.read(apiClientProvider).fetchFileText(
            widget.entry.path,
            cancelToken: _cancelToken,
          );
      if ((widget.entry.extension ?? '').toLowerCase() == 'json' &&
          raw.length <= 512 * 1024) {
        try {
          raw = const JsonEncoder.withIndent('  ').convert(jsonDecode(raw));
        } catch (_) {
          // Keep original text if JSON is malformed
        }
      }
      if (!mounted) return;
      setState(() {
        _content = raw;
        _loading = false;
        _error = null;
      });
    } on DioException catch (e) {
      if (CancelToken.isCancel(e)) return;
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load text preview: ${e.message ?? e}';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load text preview: $e';
      });
    }
  }

  Future<void> _copyAll() async {
    final text = _content;
    if (text == null) return;
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Copied text to clipboard')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    if (_loading) {
      return Center(child: CircularProgressIndicator(color: p.accent));
    }

    if (_error != null) {
      return _UnsupportedPreviewPage(
        entry: widget.entry,
        onDownload: widget.onDownload,
        onShare: widget.onShare,
        reason: _error,
      );
    }

    final text = _content ?? '';
    final lineCount = text.isEmpty ? 0 : text.split(RegExp(r'\r?\n')).length;

    return Column(
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
          decoration: BoxDecoration(
            color: p.surface,
            border: Border(bottom: BorderSide(color: p.borderSubtle)),
          ),
          child: Row(
            children: [
              Text(
                '$lineCount lines · ${_formatBytes(widget.entry.sizeBytes)}',
                style: TextStyle(fontSize: 12, color: p.contentMuted),
              ),
              const Spacer(),
              TextButton.icon(
                onPressed: () => setState(() => _wrapLines = !_wrapLines),
                icon: Icon(
                  Icons.wrap_text_rounded,
                  size: 16,
                  color: _wrapLines ? p.accent : p.contentMuted,
                ),
                label: Text(
                  'Wrap',
                  style: TextStyle(
                    fontSize: 12,
                    color: _wrapLines ? p.accent : p.contentMuted,
                  ),
                ),
              ),
              TextButton.icon(
                onPressed: _copyAll,
                icon: const Icon(Icons.copy_rounded, size: 16),
                label: const Text('Copy', style: TextStyle(fontSize: 12)),
              ),
            ],
          ),
        ),
        Expanded(
          child: Scrollbar(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: _wrapLines
                  ? SelectableText(
                      text.isEmpty ? '(Empty file)' : text,
                      style: TextStyle(
                        fontFamily: 'monospace',
                        fontSize: 12.5,
                        height: 1.5,
                        color: p.contentPrimary,
                      ),
                    )
                  : SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: SelectableText(
                        text.isEmpty ? '(Empty file)' : text,
                        style: TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 12.5,
                          height: 1.5,
                          color: p.contentPrimary,
                        ),
                      ),
                    ),
            ),
          ),
        ),
      ],
    );
  }
}

class _PdfPreviewPage extends ConsumerStatefulWidget {
  const _PdfPreviewPage({
    super.key,
    required this.entry,
    required this.onDownload,
    required this.onShare,
  });

  final FileEntry entry;
  final VoidCallback onDownload;
  final VoidCallback onShare;

  @override
  ConsumerState<_PdfPreviewPage> createState() => _PdfPreviewPageState();
}

class _PdfPreviewPageState extends ConsumerState<_PdfPreviewPage> {
  WebViewController? _webController;
  bool _loading = true;

  bool get _canInlineWebView =>
      Platform.isIOS && Platform.environment['FLUTTER_TEST'] != 'true';

  @override
  void initState() {
    super.initState();
    if (_canInlineWebView) {
      final api = ref.read(apiClientProvider);
      final url = api.buildFileInlineUrl(widget.entry.path);
      if (url != null) {
        _webController = WebViewController()
          ..setJavaScriptMode(JavaScriptMode.unrestricted)
          ..setNavigationDelegate(
            NavigationDelegate(
              onPageFinished: (_) {
                if (mounted) setState(() => _loading = false);
              },
            ),
          )
          ..loadRequest(Uri.parse(url), headers: api.authHeaders);
      } else {
        _loading = false;
      }
    } else {
      _loading = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    if (!_canInlineWebView || _webController == null) {
      return _UnsupportedPreviewPage(
        entry: widget.entry,
        onDownload: widget.onDownload,
        onShare: widget.onShare,
        reason:
            'Tap Download to save this PDF, or Share to open it in your PDF reader.',
      );
    }

    return Stack(
      children: [
        WebViewWidget(controller: _webController!),
        if (_loading)
          Center(child: CircularProgressIndicator(color: p.accent)),
      ],
    );
  }
}

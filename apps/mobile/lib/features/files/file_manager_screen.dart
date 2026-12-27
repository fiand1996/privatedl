import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/models/enums.dart';
import '../../core/models/file_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import 'file_preview_screen.dart';

enum _TransferMode { download, share }

enum _FileRowAction { download, share, rename, delete }

enum _FileViewMode { list, grid }

class _FileTransferState {
  const _FileTransferState({
    required this.mode,
    required this.scanning,
    this.completed = 0,
    this.total = 0,
    this.currentFileName,
    this.receivedBytes = 0,
    this.totalBytes = -1,
  });

  final _TransferMode mode;
  final bool scanning;
  final int completed;
  final int total;
  final String? currentFileName;
  final int receivedBytes;
  final int totalBytes;

  double? get progress {
    if (scanning || total <= 0) return null;
    final fileFraction =
        totalBytes > 0 ? (receivedBytes / totalBytes).clamp(0.0, 1.0) : 0.0;
    return ((completed + fileFraction) / total).clamp(0.0, 1.0);
  }
}

class FileManagerScreen extends ConsumerStatefulWidget {
  const FileManagerScreen({super.key});

  @override
  ConsumerState<FileManagerScreen> createState() => FileManagerScreenState();
}

class FileManagerScreenState extends ConsumerState<FileManagerScreen> {
  static const int _maxCacheEntries = 24;

  final Map<String, FileBrowseResponse> _cache = {};
  final Set<String> _selectedPaths = {};

  String _currentPath = '';
  FileSortOption _sort = FileSortOption.nameAsc;
  _FileViewMode _viewMode = _FileViewMode.list;
  FileBrowseResponse? _data;
  bool _loading = true;
  String? _error;
  StreamSubscription<SseEvent>? _sseSub;
  _FileTransferState? _transferState;
  CancelToken? _transferCancelToken;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _loadPath('', silent: false));
    _sseSub = ref.read(sseProvider.notifier).events.listen((event) {
      if (event.event == SseEventType.filesChanged) {
        _cache.clear();
        _loadPath(_currentPath, silent: true);
      }
    });
  }

  @override
  void dispose() {
    _transferCancelToken?.cancel('Screen disposed');
    _sseSub?.cancel();
    super.dispose();
  }

  /// Called by HomeShellScreen hardware Back button.
  /// Returns true if handled (exited selection or navigated up a directory).
  bool handleBackPress() {
    if (_selectedPaths.isNotEmpty) {
      setState(() => _selectedPaths.clear());
      return true;
    }
    if (_currentPath.isNotEmpty) {
      final parent = _data?.parentPath ??
          (_currentPath.contains('/')
              ? _currentPath.substring(0, _currentPath.lastIndexOf('/'))
              : '');
      _navigateTo(parent);
      return true;
    }
    return false;
  }

  String _cacheKey(String path) => '${_sort.value}::$path';

  void _putCache(String path, FileBrowseResponse response) {
    final key = _cacheKey(path);
    _cache.remove(key);
    _cache[key] = response;
    while (_cache.length > _maxCacheEntries) {
      _cache.remove(_cache.keys.first);
    }
  }

  void openPath(String path) => _navigateTo(path);

  Future<void> _openPreview(FileEntry entry) async {
    final files = _data?.files ?? const <FileEntry>[];
    if (files.isEmpty) return;
    final idx = files.indexWhere((f) => f.path == entry.path);
    if (idx < 0) return;

    final deletedAny = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (_) => FilePreviewScreen(
          files: files,
          initialIndex: idx,
        ),
      ),
    );
    if (deletedAny == true && mounted) {
      _cache.clear();
      _loadPath(_currentPath, silent: true);
    }
  }

  void _toggleEntrySelection(String path) {
    setState(() {
      if (_selectedPaths.contains(path)) {
        _selectedPaths.remove(path);
      } else {
        _selectedPaths.add(path);
      }
    });
  }

  void _handleEntryTap(FileEntry entry) {
    if (_selectedPaths.isNotEmpty) {
      _toggleEntrySelection(entry.path);
      return;
    }
    if (entry.isDirectory) {
      _navigateTo(entry.path);
    } else {
      _openPreview(entry);
    }
  }

  void _navigateTo(String nextPath) {
    final cached = _cache[_cacheKey(nextPath)];
    setState(() {
      _currentPath = nextPath;
      _selectedPaths.clear();
      if (cached != null) {
        _data = cached;
        _loading = false;
        _error = null;
      }
    });
    _loadPath(nextPath, silent: cached != null);
  }

  Future<void> _loadPath(String path, {bool silent = false}) async {
    if (!silent && mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final res = await ref.read(apiClientProvider).browseFiles(
            path: path,
            sort: _sort,
          );
      _putCache(path, res);
      if (!mounted || path != _currentPath) return;
      setState(() {
        _data = res;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted || path != _currentPath) return;
      setState(() {
        _loading = false;
        if (!silent) _error = e.toString();
      });
    }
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

  IconData _iconForEntry(FileEntry entry) {
    if (entry.isDirectory) return Icons.folder_rounded;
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
    if (entry.isDirectory) return p.accent;
    return switch (entry.category) {
      FileCategory.video => p.info,
      FileCategory.image => p.success,
      FileCategory.audio => p.warning,
      FileCategory.archive => p.accent,
      _ => p.contentMuted,
    };
  }

  Widget _buildEntryLeading(AppPalette p, FileEntry entry) {
    final fallback = Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Icon(
        _iconForEntry(entry),
        color: _colorForEntry(p, entry),
        size: 20,
      ),
    );

    final isPreviewable = !entry.isDirectory &&
        (entry.category == FileCategory.image ||
            entry.category == FileCategory.video);
    if (!isPreviewable) return fallback;

    final thumbUrl =
        ref.read(apiClientProvider).buildFileThumbnailUrl(entry.path, size: 160);
    if (thumbUrl == null) return fallback;
    final isVideo = entry.category == FileCategory.video;

    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: SizedBox(
        width: 40,
        height: 40,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Image.network(
              thumbUrl,
              fit: BoxFit.cover,
              cacheWidth: 160,
              errorBuilder: (_, _, _) => fallback,
            ),
            if (isVideo)
              Container(
                color: p.canvas.withValues(alpha: 0.4),
                alignment: Alignment.center,
                child: Icon(
                  Icons.play_arrow_rounded,
                  size: 18,
                  color: p.contentPrimary,
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildGridThumbnail(AppPalette p, FileEntry entry) {
    final fallback = Container(
      color: p.canvas.withValues(alpha: 0.45),
      alignment: Alignment.center,
      child: Icon(
        _iconForEntry(entry),
        color: _colorForEntry(p, entry),
        size: 36,
      ),
    );

    final isPreviewable = !entry.isDirectory &&
        (entry.category == FileCategory.image ||
            entry.category == FileCategory.video);
    if (!isPreviewable) return fallback;

    final api = ref.read(apiClientProvider);
    final thumbUrl = api.buildFileThumbnailUrl(entry.path, size: 320);
    if (thumbUrl == null) return fallback;
    final isVideo = entry.category == FileCategory.video;

    return Stack(
      fit: StackFit.expand,
      children: [
        Image.network(
          thumbUrl,
          headers: api.authHeaders,
          fit: BoxFit.cover,
          cacheWidth: 320,
          errorBuilder: (_, _, _) => fallback,
        ),
        if (isVideo)
          Positioned(
            right: 8,
            bottom: 8,
            child: Container(
              width: 28,
              height: 28,
              decoration: BoxDecoration(
                color: p.canvas.withValues(alpha: 0.72),
                shape: BoxShape.circle,
              ),
              alignment: Alignment.center,
              child: Icon(
                Icons.play_arrow_rounded,
                size: 18,
                color: p.contentPrimary,
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildGridCard(AppPalette p, FileEntry entry) {
    final selected = _selectedPaths.contains(entry.path);
    final inSelectionMode = _selectedPaths.isNotEmpty;

    return Material(
      color: selected ? p.accent.withValues(alpha: 0.14) : p.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: selected ? p.accent : p.borderSubtle,
          width: selected ? 1.5 : 1,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => _handleEntryTap(entry),
        onLongPress: () => _toggleEntrySelection(entry.path),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(6, 6, 6, 0),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      _buildGridThumbnail(p, entry),
                      if (inSelectionMode)
                        Positioned(
                          top: 6,
                          left: 6,
                          child: Container(
                            width: 22,
                            height: 22,
                            decoration: BoxDecoration(
                              color: selected
                                  ? p.accent
                                  : p.canvas.withValues(alpha: 0.72),
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: selected ? p.accent : p.contentMuted,
                                width: 1.5,
                              ),
                            ),
                            alignment: Alignment.center,
                            child: selected
                                ? Icon(
                                    Icons.check_rounded,
                                    size: 14,
                                    color: p.accentForeground,
                                  )
                                : null,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 6, 2, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          entry.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: p.contentPrimary,
                          ),
                        ),
                        const SizedBox(height: 1),
                        Text(
                          entry.isDirectory
                              ? '${entry.childCount ?? 0} items'
                              : _formatBytes(entry.sizeBytes),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 11,
                            color: p.contentMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (!inSelectionMode) _buildRowMenu(p, entry),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _createFolderDialog() async {
    final ctrl = TextEditingController();
    final created = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Folder'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'Folder name',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (created == null || created.isEmpty) return;
    try {
      await ref.read(apiClientProvider).createDirectory(
            parentPath: _currentPath,
            name: created,
          );
      _cache.clear();
      _loadPath(_currentPath, silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to create folder: $e')),
        );
      }
    }
  }

  Future<void> _renameDialog(FileEntry entry) async {
    final ctrl = TextEditingController(text: entry.name);
    final nextName = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Rename ${entry.isDirectory ? 'Folder' : 'File'}'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (nextName == null || nextName.isEmpty || nextName == entry.name) return;
    try {
      await ref.read(apiClientProvider).renameFileEntry(
            path: entry.path,
            newName: nextName,
          );
      _cache.clear();
      setState(() => _selectedPaths.clear());
      _loadPath(_currentPath, silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Rename failed: $e')),
        );
      }
    }
  }

  Future<void> _deleteSelected(List<String> paths) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Permanently?'),
        content: Text(
          'Permanently delete ${paths.length} item(s) from disk? This cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      final res =
          await ref.read(apiClientProvider).deleteFileEntries(paths: paths);
      _cache.clear();
      setState(() => _selectedPaths.clear());
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Deleted ${res.deletedCount} item(s)')),
        );
      }
      _loadPath(_currentPath, silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Delete failed: $e')),
        );
      }
    }
  }

  List<FileEntry> _selectedEntries(List<FileEntry> visibleEntries) {
    return visibleEntries
        .where((entry) => _selectedPaths.contains(entry.path))
        .toList();
  }

  Future<void> _cleanupTempFile(File file) async {
    try {
      final parent = file.parent;
      final parentName = parent.path.split(Platform.pathSeparator).last;
      if (parentName.startsWith('pdl_')) {
        await parent.delete(recursive: true);
      } else {
        await file.delete();
      }
    } catch (_) {}
  }

  Future<List<FileEntry>> _collectFiles(
    List<FileEntry> selected,
    CancelToken cancelToken,
  ) async {
    final api = ref.read(apiClientProvider);
    final collected = <FileEntry>[];
    final visitedDirs = <String>{};

    Future<void> walkDir(String dirPath) async {
      if (cancelToken.isCancelled || !visitedDirs.add(dirPath)) return;
      final res = await api.browseFiles(path: dirPath, sort: _sort);
      if (cancelToken.isCancelled) return;
      collected.addAll(res.files);
      for (final subDir in res.directories) {
        if (cancelToken.isCancelled) return;
        await walkDir(subDir.path);
      }
    }

    for (final entry in selected) {
      if (cancelToken.isCancelled) break;
      if (entry.isDirectory) {
        await walkDir(entry.path);
      } else {
        collected.add(entry);
      }
    }
    return collected;
  }

  void _cancelActiveTransfer() {
    _transferCancelToken?.cancel('Cancelled by user');
  }

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(content: Text(message)),
      );
  }

  Future<void> _downloadEntries(List<FileEntry> targets) async {
    if (targets.isEmpty) return;
    if (_transferState != null) {
      _showSnack('Another transfer is already in progress');
      return;
    }

    final cancelToken = CancelToken();
    final api = ref.read(apiClientProvider);
    final deviceDownloads = ref.read(deviceDownloadServiceProvider);
    final hasDirectory = targets.any((e) => e.isDirectory);

    setState(() {
      _transferCancelToken = cancelToken;
      _transferState = _FileTransferState(
        mode: _TransferMode.download,
        scanning: hasDirectory,
        total: hasDirectory ? 0 : targets.length,
        currentFileName: hasDirectory ? null : targets.first.name,
      );
    });

    var savedCount = 0;
    var failedCount = 0;
    String? lastSavedPath;
    String? lastError;
    final fallbackShareFiles = <XFile>[];

    try {
      final files = hasDirectory
          ? await _collectFiles(targets, cancelToken)
          : targets;

      if (cancelToken.isCancelled) {
        _showSnack('Download cancelled');
        return;
      }

      if (files.isEmpty) {
        _showSnack('No files to download');
        return;
      }

      for (var i = 0; i < files.length; i++) {
        if (cancelToken.isCancelled) break;
        final fileEntry = files[i];
        var lastUiTick = DateTime.fromMillisecondsSinceEpoch(0);

        if (mounted) {
          setState(() {
            _transferState = _FileTransferState(
              mode: _TransferMode.download,
              scanning: false,
              completed: i,
              total: files.length,
              currentFileName: fileEntry.name,
              receivedBytes: 0,
              totalBytes: fileEntry.sizeBytes > 0 ? fileEntry.sizeBytes : -1,
            );
          });
        }

        File? tempFile;
        var keepTempForFallback = false;
        try {
          tempFile = await api.downloadFileToTemp(
            fileEntry.path,
            fileEntry.name,
            cancelToken: cancelToken,
            onReceiveProgress: (received, total) {
              if (!mounted || cancelToken.isCancelled) return;
              final now = DateTime.now();
              final resolvedTotal =
                  total > 0 ? total : (fileEntry.sizeBytes > 0 ? fileEntry.sizeBytes : -1);
              if (now.difference(lastUiTick).inMilliseconds < 80 &&
                  (resolvedTotal <= 0 || received < resolvedTotal)) {
                return;
              }
              lastUiTick = now;
              setState(() {
                _transferState = _FileTransferState(
                  mode: _TransferMode.download,
                  scanning: false,
                  completed: i,
                  total: files.length,
                  currentFileName: fileEntry.name,
                  receivedBytes: received,
                  totalBytes: resolvedTotal,
                );
              });
            },
          );

          final savedPath = await deviceDownloads.saveFileToDownloads(
            filePath: tempFile.path,
            fileName: fileEntry.name,
            mimeType: fileEntry.mimeType,
          );

          if (savedPath == null) {
            keepTempForFallback = true;
            fallbackShareFiles.add(
              XFile(
                tempFile.path,
                name: fileEntry.name,
                mimeType: fileEntry.mimeType,
              ),
            );
          } else {
            savedCount++;
            lastSavedPath = savedPath;
          }
        } on DioException catch (e) {
          if (CancelToken.isCancel(e)) {
            break;
          }
          failedCount++;
          lastError = e.message ?? e.toString();
        } catch (e) {
          failedCount++;
          lastError = e.toString();
        } finally {
          if (tempFile != null && !keepTempForFallback) {
            await _cleanupTempFile(tempFile);
          }
        }
      }

      if (mounted) {
        setState(() {
          _transferState = null;
          _transferCancelToken = null;
          if (!cancelToken.isCancelled &&
              (savedCount > 0 || fallbackShareFiles.isNotEmpty)) {
            _selectedPaths.clear();
          }
        });
      }

      if (cancelToken.isCancelled) {
        _showSnack(
          savedCount > 0
              ? 'Download cancelled ($savedCount saved to Download/PrivateDL)'
              : 'Download cancelled',
        );
        return;
      }

      if (fallbackShareFiles.isNotEmpty) {
        await SharePlus.instance.share(
          ShareParams(files: fallbackShareFiles),
        );
        return;
      }

      if (savedCount == 1 && failedCount == 0 && files.length == 1) {
        _showSnack('Saved to ${lastSavedPath ?? 'Download/PrivateDL'}');
      } else if (savedCount > 0 && failedCount == 0) {
        _showSnack('Saved $savedCount files to Download/PrivateDL');
      } else if (savedCount > 0 && failedCount > 0) {
        _showSnack(
          'Saved $savedCount file(s) to Download/PrivateDL ($failedCount failed)',
        );
      } else if (failedCount > 0) {
        _showSnack('Download failed: ${lastError ?? 'Unknown error'}');
      }
    } catch (e) {
      if (!cancelToken.isCancelled) {
        _showSnack('Download failed: $e');
      }
    } finally {
      if (mounted && _transferState != null) {
        setState(() {
          _transferState = null;
          _transferCancelToken = null;
        });
      }
    }
  }

  Future<void> _shareEntries(List<FileEntry> targets) async {
    if (targets.isEmpty) return;
    if (_transferState != null) {
      _showSnack('Another transfer is already in progress');
      return;
    }

    final cancelToken = CancelToken();
    final api = ref.read(apiClientProvider);
    final hasDirectory = targets.any((e) => e.isDirectory);

    setState(() {
      _transferCancelToken = cancelToken;
      _transferState = _FileTransferState(
        mode: _TransferMode.share,
        scanning: hasDirectory,
        total: hasDirectory ? 0 : targets.length,
        currentFileName: hasDirectory ? null : targets.first.name,
      );
    });

    final stagedFiles = <File>[];
    final xFiles = <XFile>[];
    var failedCount = 0;
    String? lastError;

    try {
      final files = hasDirectory
          ? await _collectFiles(targets, cancelToken)
          : targets;

      if (cancelToken.isCancelled) {
        _showSnack('Share cancelled');
        return;
      }

      if (files.isEmpty) {
        _showSnack('No files to share');
        return;
      }

      for (var i = 0; i < files.length; i++) {
        if (cancelToken.isCancelled) break;
        final fileEntry = files[i];
        var lastUiTick = DateTime.fromMillisecondsSinceEpoch(0);

        if (mounted) {
          setState(() {
            _transferState = _FileTransferState(
              mode: _TransferMode.share,
              scanning: false,
              completed: i,
              total: files.length,
              currentFileName: fileEntry.name,
              receivedBytes: 0,
              totalBytes: fileEntry.sizeBytes > 0 ? fileEntry.sizeBytes : -1,
            );
          });
        }

        try {
          final tempFile = await api.downloadFileToTemp(
            fileEntry.path,
            fileEntry.name,
            cancelToken: cancelToken,
            onReceiveProgress: (received, total) {
              if (!mounted || cancelToken.isCancelled) return;
              final now = DateTime.now();
              final resolvedTotal =
                  total > 0 ? total : (fileEntry.sizeBytes > 0 ? fileEntry.sizeBytes : -1);
              if (now.difference(lastUiTick).inMilliseconds < 80 &&
                  (resolvedTotal <= 0 || received < resolvedTotal)) {
                return;
              }
              lastUiTick = now;
              setState(() {
                _transferState = _FileTransferState(
                  mode: _TransferMode.share,
                  scanning: false,
                  completed: i,
                  total: files.length,
                  currentFileName: fileEntry.name,
                  receivedBytes: received,
                  totalBytes: resolvedTotal,
                );
              });
            },
          );
          stagedFiles.add(tempFile);
          xFiles.add(
            XFile(
              tempFile.path,
              name: fileEntry.name,
              mimeType: fileEntry.mimeType,
            ),
          );
        } on DioException catch (e) {
          if (CancelToken.isCancel(e)) {
            break;
          }
          failedCount++;
          lastError = e.message ?? e.toString();
        } catch (e) {
          failedCount++;
          lastError = e.toString();
        }
      }

      if (mounted) {
        setState(() {
          _transferState = null;
          _transferCancelToken = null;
          if (!cancelToken.isCancelled && xFiles.isNotEmpty) {
            _selectedPaths.clear();
          }
        });
      }

      if (cancelToken.isCancelled) {
        for (final file in stagedFiles) {
          await _cleanupTempFile(file);
        }
        _showSnack('Share cancelled');
        return;
      }

      if (xFiles.isEmpty) {
        _showSnack('Share failed: ${lastError ?? 'No files could be prepared'}');
        return;
      }

      if (failedCount > 0) {
        _showSnack('Sharing ${xFiles.length} file(s) ($failedCount failed)');
      }

      await SharePlus.instance.share(
        ShareParams(files: xFiles),
      );
    } catch (e) {
      if (!cancelToken.isCancelled) {
        _showSnack('Share failed: $e');
      }
    } finally {
      if (mounted && _transferState != null) {
        setState(() {
          _transferState = null;
          _transferCancelToken = null;
        });
      }
    }
  }

  Widget _buildTransferBanner(AppPalette p, _FileTransferState state) {
    final actionLabel =
        state.mode == _TransferMode.download ? 'Downloading' : 'Preparing share';
    final title = state.scanning
        ? 'Scanning folders...'
        : state.total > 1
            ? '$actionLabel ${state.completed + 1}/${state.total}'
            : actionLabel;
    final pct = state.progress != null
        ? '${(state.progress! * 100).round()}%'
        : null;

    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      decoration: BoxDecoration(
        color: p.elevated,
        border: Border(bottom: BorderSide(color: p.borderDefault)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(
                state.mode == _TransferMode.download
                    ? Icons.downloading_rounded
                    : Icons.ios_share_rounded,
                size: 18,
                color: p.accent,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      pct != null ? '$title • $pct' : title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: p.contentPrimary,
                      ),
                    ),
                    if (state.currentFileName != null && !state.scanning)
                      Text(
                        state.currentFileName!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 11,
                          color: p.contentMuted,
                        ),
                      ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Cancel',
                visualDensity: VisualDensity.compact,
                icon: Icon(Icons.close, size: 18, color: p.contentMuted),
                onPressed: _cancelActiveTransfer,
              ),
            ],
          ),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: state.progress,
              minHeight: 4,
              color: p.accent,
              backgroundColor: p.borderSubtle,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildRowMenu(AppPalette p, FileEntry entry) {
    final isBusy = _transferState != null;
    return PopupMenuButton<_FileRowAction>(
      tooltip: 'More actions',
      icon: Icon(Icons.more_vert, size: 20, color: p.contentMuted),
      onSelected: (action) {
        switch (action) {
          case _FileRowAction.download:
            _downloadEntries([entry]);
          case _FileRowAction.share:
            _shareEntries([entry]);
          case _FileRowAction.rename:
            _renameDialog(entry);
          case _FileRowAction.delete:
            _deleteSelected([entry.path]);
        }
      },
      itemBuilder: (_) => [
        PopupMenuItem(
          value: _FileRowAction.download,
          enabled: !isBusy,
          child: Row(
            children: [
              const Icon(Icons.download_outlined, size: 18),
              const SizedBox(width: 10),
              Text(entry.isDirectory ? 'Download folder' : 'Download'),
            ],
          ),
        ),
        PopupMenuItem(
          value: _FileRowAction.share,
          enabled: !isBusy,
          child: Row(
            children: [
              const Icon(Icons.share_outlined, size: 18),
              const SizedBox(width: 10),
              Text(entry.isDirectory ? 'Share folder files' : 'Share'),
            ],
          ),
        ),
        const PopupMenuItem(
          value: _FileRowAction.rename,
          child: Row(
            children: [
              Icon(Icons.edit_outlined, size: 18),
              SizedBox(width: 10),
              Text('Rename'),
            ],
          ),
        ),
        PopupMenuItem(
          value: _FileRowAction.delete,
          child: Row(
            children: [
              Icon(Icons.delete_outline, size: 18, color: p.danger),
              const SizedBox(width: 10),
              Text('Delete', style: TextStyle(color: p.danger)),
            ],
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final entries = _data?.allEntries ?? const <FileEntry>[];
    final breadcrumbs = _data?.breadcrumbs ??
        const [FileBreadcrumb(name: 'Downloads', path: '')];

    return Scaffold(
      floatingActionButton: _selectedPaths.isEmpty
          ? FloatingActionButton(
              shape: const CircleBorder(),
              tooltip: 'New Folder',
              onPressed: _createFolderDialog,
              child: const Icon(Icons.create_new_folder_outlined),
            )
          : null,
      body: Column(
        children: [
          // Breadcrumbs + Sort toolbar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: p.surface,
              border: Border(bottom: BorderSide(color: p.borderSubtle)),
            ),
            child: Row(
              children: [
                if (_currentPath.isNotEmpty)
                  IconButton(
                    tooltip: 'Parent folder',
                    icon: const Icon(Icons.arrow_upward, size: 18),
                    onPressed: () => _navigateTo(_data?.parentPath ?? ''),
                  ),
                Expanded(
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (var i = 0; i < breadcrumbs.length; i++) ...[
                          if (i > 0)
                            Icon(
                              Icons.chevron_right,
                              size: 16,
                              color: p.contentSubtle,
                            ),
                          InkWell(
                            borderRadius: BorderRadius.circular(8),
                            onTap: () => _navigateTo(breadcrumbs[i].path),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 4,
                              ),
                              child: Text(
                                breadcrumbs[i].name,
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: i == breadcrumbs.length - 1
                                      ? FontWeight.w700
                                      : FontWeight.w500,
                                  color: i == breadcrumbs.length - 1
                                      ? p.contentPrimary
                                      : p.contentSecondary,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                IconButton(
                  tooltip: _viewMode == _FileViewMode.list
                      ? 'Grid view'
                      : 'List view',
                  visualDensity: VisualDensity.compact,
                  icon: Icon(
                    _viewMode == _FileViewMode.list
                        ? Icons.grid_view_rounded
                        : Icons.view_list_rounded,
                    size: 20,
                    color: p.contentSecondary,
                  ),
                  onPressed: () {
                    setState(() {
                      _viewMode = _viewMode == _FileViewMode.list
                          ? _FileViewMode.grid
                          : _FileViewMode.list;
                    });
                  },
                ),
                PopupMenuButton<FileSortOption>(
                  tooltip: 'Sort',
                  icon: Icon(Icons.sort, size: 20, color: p.contentSecondary),
                  initialValue: _sort,
                  onSelected: (next) {
                    setState(() => _sort = next);
                    _loadPath(_currentPath, silent: false);
                  },
                  itemBuilder: (_) => FileSortOption.values
                      .map(
                        (opt) => PopupMenuItem(
                          value: opt,
                          child: Text(opt.label),
                        ),
                      )
                      .toList(),
                ),
              ],
            ),
          ),

          // Selection Action Bar
          if (_selectedPaths.isNotEmpty)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(
                color: p.elevated,
                border: Border(bottom: BorderSide(color: p.borderDefault)),
              ),
              child: Row(
                children: [
                  Text(
                    '${_selectedPaths.length} selected',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: 'Download to Download/PrivateDL',
                    icon: const Icon(Icons.download_outlined, size: 20),
                    onPressed: _transferState != null
                        ? null
                        : () => _downloadEntries(_selectedEntries(entries)),
                  ),
                  IconButton(
                    tooltip: 'Share',
                    icon: const Icon(Icons.share_outlined, size: 20),
                    onPressed: _transferState != null
                        ? null
                        : () => _shareEntries(_selectedEntries(entries)),
                  ),
                  if (_selectedPaths.length == 1)
                    IconButton(
                      tooltip: 'Rename',
                      icon: const Icon(Icons.edit_outlined, size: 20),
                      onPressed: () {
                        final path = _selectedPaths.first;
                        final match = entries.where((e) => e.path == path);
                        if (match.isNotEmpty) _renameDialog(match.first);
                      },
                    ),
                  IconButton(
                    tooltip: 'Delete',
                    icon: Icon(Icons.delete_outline, size: 20, color: p.danger),
                    onPressed: () => _deleteSelected(_selectedPaths.toList()),
                  ),
                  IconButton(
                    tooltip: 'Clear selection',
                    icon: const Icon(Icons.close, size: 20),
                    onPressed: () => setState(() => _selectedPaths.clear()),
                  ),
                ],
              ),
            ),

          if (_transferState != null)
            _buildTransferBanner(p, _transferState!),

          // Directory Listing
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                _cache.clear();
                await _loadPath(_currentPath, silent: false);
              },
              child: _loading && _data == null
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null && _data == null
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
                      : entries.isEmpty
                          ? ListView(
                              padding: const EdgeInsets.all(32),
                              children: [
                                const SizedBox(height: 64),
                                Icon(
                                  Icons.folder_open_outlined,
                                  size: 56,
                                  color: p.contentMuted,
                                ),
                                const SizedBox(height: 16),
                                Text(
                                  'This folder is empty',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w700,
                                    color: p.contentPrimary,
                                  ),
                                ),
                              ],
                            )
                          : _viewMode == _FileViewMode.grid
                              ? GridView.builder(
                                  physics:
                                      const AlwaysScrollableScrollPhysics(),
                                  padding: const EdgeInsets.fromLTRB(
                                    12,
                                    12,
                                    12,
                                    88,
                                  ),
                                  gridDelegate:
                                      const SliverGridDelegateWithMaxCrossAxisExtent(
                                    maxCrossAxisExtent: 200,
                                    mainAxisSpacing: 10,
                                    crossAxisSpacing: 10,
                                    childAspectRatio: 0.88,
                                  ),
                                  itemCount: entries.length,
                                  itemBuilder: (ctx, idx) =>
                                      _buildGridCard(p, entries[idx]),
                                )
                              : ListView.separated(
                                  padding: const EdgeInsets.only(bottom: 80),
                                  itemCount: entries.length,
                                  separatorBuilder: (_, _) => Divider(
                                    height: 1,
                                    color: p.borderSubtle,
                                  ),
                                  itemBuilder: (ctx, idx) {
                                    final entry = entries[idx];
                                    final selected =
                                        _selectedPaths.contains(entry.path);
                                    return ListTile(
                                      selected: selected,
                                      selectedTileColor:
                                          p.accent.withValues(alpha: 0.12),
                                      leading: _buildEntryLeading(p, entry),
                                      title: Text(
                                        entry.name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      subtitle: Text(
                                        entry.isDirectory
                                            ? '${entry.childCount ?? 0} items'
                                            : _formatBytes(entry.sizeBytes),
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: p.contentMuted,
                                        ),
                                      ),
                                      trailing: _selectedPaths.isNotEmpty
                                          ? Checkbox(
                                              value: selected,
                                              onChanged: (_) =>
                                                  _toggleEntrySelection(
                                                entry.path,
                                              ),
                                            )
                                          : entry.isDirectory
                                              ? Row(
                                                  mainAxisSize:
                                                      MainAxisSize.min,
                                                  children: [
                                                    _buildRowMenu(p, entry),
                                                    Icon(
                                                      Icons.chevron_right,
                                                      color: p.contentSubtle,
                                                    ),
                                                  ],
                                                )
                                              : Row(
                                                  mainAxisSize:
                                                      MainAxisSize.min,
                                                  children: [
                                                    IconButton(
                                                      tooltip: 'Download',
                                                      visualDensity:
                                                          VisualDensity.compact,
                                                      icon: const Icon(
                                                        Icons.download_outlined,
                                                        size: 20,
                                                      ),
                                                      onPressed:
                                                          _transferState != null
                                                              ? null
                                                              : () =>
                                                                  _downloadEntries(
                                                                    [entry],
                                                                  ),
                                                    ),
                                                    _buildRowMenu(p, entry),
                                                  ],
                                                ),
                                      onLongPress: () =>
                                          _toggleEntrySelection(entry.path),
                                      onTap: () => _handleEntryTap(entry),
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

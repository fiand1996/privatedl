import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:privatedl/app.dart';
import 'package:privatedl/core/models/auth_models.dart';
import 'package:privatedl/core/models/site_profile_models.dart';
import 'package:privatedl/core/models/dashboard_models.dart';
import 'package:privatedl/core/models/enums.dart';
import 'package:privatedl/core/models/file_models.dart';
import 'package:privatedl/core/models/proxy_models.dart';
import 'package:privatedl/core/models/watch_models.dart';
import 'package:privatedl/core/network/api_client.dart';
import 'package:privatedl/core/providers.dart';
import 'package:privatedl/core/services/device_download_service.dart';
import 'package:privatedl/core/storage/secure_store.dart';
import 'package:privatedl/features/auth/auth_provider.dart';
import 'package:privatedl/features/files/file_manager_screen.dart';
import 'package:privatedl/features/files/file_preview_screen.dart';
import 'package:privatedl/features/shell/home_shell_screen.dart';

class _FakeStorage extends SecureTokenStorage {
  @override
  Future<AuthSessionCredentials> readAll() async {
    return const AuthSessionCredentials(deviceId: 'test-device');
  }
}

class _FakeApiClient extends PrivateDlApiClient {
  _FakeApiClient() : super(storage: _FakeStorage());

  @override
  Future<DownloadStats> getDashboardDownloads() async {
    return DownloadStats.empty;
  }

  @override
  Future<DownloadActivityResponse> getDashboardActivity({
    int days = 14,
  }) async {
    return DownloadActivityResponse.empty;
  }

  @override
  Future<FileStorageStats> getDashboardStorage() async {
    return FileStorageStats.empty;
  }

  @override
  Future<List<SiteProfileRecord>> listSiteProfiles() async {
    return const [];
  }

  @override
  Future<ProxyListResponse> listProxies() async {
    return ProxyListResponse.empty;
  }

  @override
  Future<List<DownloadWatchRecord>> listWatches() async {
    return const [];
  }

  @override
  Future<List<DownloadJobRecord>> listDownloads({
    int page = 1,
    int limit = 50,
  }) async {
    return const [];
  }

  final List<String> downloadedPaths = [];

  @override
  Future<String> fetchFileText(
    String relativePath, {
    CancelToken? cancelToken,
  }) async {
    return 'Hello from PrivateDL preview';
  }

  @override
  Future<File> downloadFileToTemp(
    String relativePath,
    String filename, {
    ProgressCallback? onReceiveProgress,
    CancelToken? cancelToken,
  }) async {
    downloadedPaths.add(relativePath);
    final dir = Directory.systemTemp.createTempSync('pdl_test_');
    final file = File('${dir.path}/$filename')..writeAsBytesSync(const [1, 2, 3, 4]);
    onReceiveProgress?.call(4, 4);
    return file;
  }

  @override
  Future<FileBrowseResponse> browseFiles({
    String path = '',
    FileSortOption sort = FileSortOption.nameAsc,
    String? q,
  }) async {
    if (path == 'YouTube') {
      return const FileBrowseResponse(
        currentPath: 'YouTube',
        parentPath: '',
        breadcrumbs: [
          FileBreadcrumb(name: 'Downloads', path: ''),
          FileBreadcrumb(name: 'YouTube', path: 'YouTube'),
        ],
        directories: [],
        files: [
          FileEntry(
            name: 'video.mp4',
            path: 'YouTube/video.mp4',
            kind: FileEntryKind.file,
            sizeBytes: 2048,
            modifiedAt: '2026-01-01T00:00:00Z',
            extension: 'mp4',
            mimeType: 'video/mp4',
            category: FileCategory.video,
          ),
        ],
        totalDirectories: 0,
        totalFiles: 1,
        totalSizeBytes: 2048,
      );
    }

    return const FileBrowseResponse(
      currentPath: '',
      parentPath: null,
      breadcrumbs: [FileBreadcrumb(name: 'Downloads', path: '')],
      directories: [
        FileEntry(
          name: 'YouTube',
          path: 'YouTube',
          kind: FileEntryKind.directory,
          sizeBytes: 0,
          modifiedAt: '2026-01-01T00:00:00Z',
          childCount: 1,
        ),
      ],
      files: [
        FileEntry(
          name: 'cover.jpg',
          path: 'cover.jpg',
          kind: FileEntryKind.file,
          sizeBytes: 512,
          modifiedAt: '2026-01-01T00:00:00Z',
          extension: 'jpg',
          mimeType: 'image/jpeg',
          category: FileCategory.image,
        ),
      ],
      totalDirectories: 1,
      totalFiles: 1,
      totalSizeBytes: 512,
    );
  }
}

class _FakeDeviceDownloadService extends DeviceDownloadService {
  final List<String> savedNames = [];

  @override
  Future<String?> saveFileToDownloads({
    required String filePath,
    required String fileName,
    String? mimeType,
  }) async {
    savedNames.add(fileName);
    return 'Download/PrivateDL/$fileName';
  }
}

class _AuthedNotifier extends AuthNotifier {
  @override
  AuthState build() {
    return const AuthState(
      phase: AuthPhase.authenticated,
      serverUrl: 'http://127.0.0.1:3312',
      user: AuthUser(
        id: 'u1',
        username: 'tester',
        role: UserRole.admin,
        status: UserStatus.active,
      ),
      deviceId: 'test-device',
    );
  }

  @override
  Future<void> refreshServerHealth() async {}
}

void main() {
  testWidgets('PrivateDL boots to Server Setup when unconfigured',
      (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(_FakeStorage()),
        ],
        child: const PrivateDlMobileApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Connect to PrivateDL'), findsOneWidget);
  });

  testWidgets('HomeShell switches to File Manager and navigates subfolder',
      (tester) async {
    final fakeApi = _FakeApiClient();

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(_FakeStorage()),
          apiClientProvider.overrideWithValue(fakeApi),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: const MaterialApp(home: HomeShellScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Welcome back, tester'), findsOneWidget);
    expect(find.text('Download Activity'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('Downloads'),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('No downloads yet'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('Files'),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('YouTube'), findsOneWidget);

    await tester.tap(find.text('YouTube'));
    await tester.pumpAndSettle();

    expect(find.text('video.mp4'), findsOneWidget);

    // Hardware back inside FileManagerScreen returns to root
    final state =
        tester.state<FileManagerScreenState>(find.byType(FileManagerScreen));
    expect(state.handleBackPress(), isTrue);
    await tester.pumpAndSettle();
    expect(find.text('YouTube'), findsOneWidget);
  });

  testWidgets('FileManager downloads single and flattened multi-select files',
      (tester) async {
    final fakeApi = _FakeApiClient();
    final fakeDeviceDownloads = _FakeDeviceDownloadService();

    Future<void> waitForFinder(Finder finder) async {
      for (var i = 0; i < 20; i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 20)),
        );
        await tester.pump(const Duration(milliseconds: 50));
        if (finder.evaluate().isNotEmpty) return;
      }
    }

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(_FakeStorage()),
          apiClientProvider.overrideWithValue(fakeApi),
          deviceDownloadServiceProvider.overrideWithValue(fakeDeviceDownloads),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: const MaterialApp(home: FileManagerScreen()),
      ),
    );
    await tester.pumpAndSettle();

    // Direct download button on file row saves directly to Download/PrivateDL
    await tester.tap(find.byTooltip('Download'));
    await waitForFinder(find.text('Saved to Download/PrivateDL/cover.jpg'));

    expect(fakeDeviceDownloads.savedNames, ['cover.jpg']);
    expect(find.text('Saved to Download/PrivateDL/cover.jpg'), findsOneWidget);

    fakeDeviceDownloads.savedNames.clear();

    // Multi-select folder + file flattens and saves each file individually (no ZIP)
    await tester.longPress(find.text('YouTube'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('cover.jpg'));
    await tester.pumpAndSettle();

    expect(find.text('2 selected'), findsOneWidget);

    await tester.tap(find.byTooltip('Download to Download/PrivateDL'));
    await waitForFinder(find.text('Saved 2 files to Download/PrivateDL'));

    expect(fakeDeviceDownloads.savedNames, ['video.mp4', 'cover.jpg']);
    expect(find.text('Saved 2 files to Download/PrivateDL'), findsOneWidget);
  });

  testWidgets('FileManager toggles List/Grid view and preserves selection & actions',
      (tester) async {
    final fakeApi = _FakeApiClient();
    final fakeDeviceDownloads = _FakeDeviceDownloadService();

    Future<void> waitForFinder(Finder finder) async {
      for (var i = 0; i < 20; i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 20)),
        );
        await tester.pump(const Duration(milliseconds: 50));
        if (finder.evaluate().isNotEmpty) return;
      }
    }

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(_FakeStorage()),
          apiClientProvider.overrideWithValue(fakeApi),
          deviceDownloadServiceProvider.overrideWithValue(fakeDeviceDownloads),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: const MaterialApp(home: FileManagerScreen()),
      ),
    );
    await tester.pumpAndSettle();

    // Switch from List to Grid view
    expect(find.byType(GridView), findsNothing);
    await tester.tap(find.byTooltip('Grid view'));
    await tester.pumpAndSettle();

    expect(find.byType(GridView), findsOneWidget);
    expect(find.text('YouTube'), findsOneWidget);
    expect(find.text('cover.jpg'), findsOneWidget);

    // Multi-select in Grid view, switch back to List (selection preserved), then download
    await tester.longPress(find.text('cover.jpg'));
    await tester.pumpAndSettle();
    expect(find.text('1 selected'), findsOneWidget);

    await tester.tap(find.byTooltip('List view'));
    await tester.pumpAndSettle();
    expect(find.byType(GridView), findsNothing);
    expect(find.text('1 selected'), findsOneWidget);

    await tester.tap(find.byTooltip('Download to Download/PrivateDL'));
    await waitForFinder(find.text('Saved to Download/PrivateDL/cover.jpg'));

    expect(fakeDeviceDownloads.savedNames, ['cover.jpg']);
  });

  testWidgets('FileManager opens preview lightbox for files and supports text preview',
      (tester) async {
    final fakeApi = _FakeApiClient();
    final fakeDeviceDownloads = _FakeDeviceDownloadService();

    const files = [
      FileEntry(
        name: 'notes.txt',
        path: 'notes.txt',
        kind: FileEntryKind.file,
        sizeBytes: 28,
        modifiedAt: '2026-01-01T00:00:00Z',
        extension: 'txt',
        mimeType: 'text/plain',
        category: FileCategory.document,
      ),
      FileEntry(
        name: 'archive.zip',
        path: 'archive.zip',
        kind: FileEntryKind.file,
        sizeBytes: 4096,
        modifiedAt: '2026-01-01T00:00:00Z',
        extension: 'zip',
        mimeType: 'application/zip',
        category: FileCategory.archive,
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(_FakeStorage()),
          apiClientProvider.overrideWithValue(fakeApi),
          deviceDownloadServiceProvider.overrideWithValue(fakeDeviceDownloads),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: const MaterialApp(
          home: FilePreviewScreen(files: files, initialIndex: 0),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('notes.txt'), findsOneWidget);
    expect(find.text('Hello from PrivateDL preview'), findsOneWidget);
    expect(find.text('1 / 2'), findsOneWidget);

    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();

    expect(find.text('archive.zip'), findsWidgets);
    expect(find.text('2 / 2'), findsOneWidget);
    expect(
      find.text('Preview is not available for this file type.'),
      findsOneWidget,
    );
  });

  test('resolveFilePreviewKind classifies supported file types accurately', () {
    FileEntry mk(String name, String ext, String mime, FileCategory cat) =>
        FileEntry(
          name: name,
          path: name,
          kind: FileEntryKind.file,
          sizeBytes: 100,
          modifiedAt: '2026-01-01T00:00:00Z',
          extension: ext,
          mimeType: mime,
          category: cat,
        );

    expect(
      resolveFilePreviewKind(mk('a.jpg', 'jpg', 'image/jpeg', FileCategory.image)),
      FilePreviewKind.image,
    );
    expect(
      resolveFilePreviewKind(mk('b.mp4', 'mp4', 'video/mp4', FileCategory.video)),
      FilePreviewKind.video,
    );
    expect(
      resolveFilePreviewKind(mk('c.mp3', 'mp3', 'audio/mpeg', FileCategory.audio)),
      FilePreviewKind.audio,
    );
    expect(
      resolveFilePreviewKind(
        mk('d.pdf', 'pdf', 'application/pdf', FileCategory.document),
      ),
      FilePreviewKind.pdf,
    );
    expect(
      resolveFilePreviewKind(
        mk('e.json', 'json', 'application/json', FileCategory.document),
      ),
      FilePreviewKind.text,
    );
    expect(
      resolveFilePreviewKind(
        mk('f.zip', 'zip', 'application/zip', FileCategory.archive),
      ),
      FilePreviewKind.unsupported,
    );
  });

  test('DeviceDownloadService infers MIME types accurately', () {
    expect(DeviceDownloadService.inferMimeType('clip.mp4'), 'video/mp4');
    expect(DeviceDownloadService.inferMimeType('photo.WEBP'), 'image/webp');
    expect(DeviceDownloadService.inferMimeType('archive.cbz'), 'application/zip');
    expect(
      DeviceDownloadService.inferMimeType('unknownfile'),
      'application/octet-stream',
    );
  });
}

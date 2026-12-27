import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../config/app_version.dart';
import '../models/auth_models.dart';
import '../models/site_profile_models.dart';
import '../models/dashboard_models.dart';
import '../models/enums.dart';
import '../models/file_models.dart';
import '../models/proxy_models.dart';
import '../models/watch_models.dart';
import '../storage/secure_store.dart';
import 'api_exception.dart';

class PrivateDlApiClient {
  PrivateDlApiClient({
    required this.storage,
    this.onAuthExpired,
  }) {
    _dio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 60),
        sendTimeout: const Duration(minutes: 5),
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Type': 'mobile',
          'User-Agent': _buildUserAgent(),
        },
      ),
    );
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: _handleRequest,
        onError: _handleError,
      ),
    );
  }

  final SecureTokenStorage storage;
  final void Function()? onAuthExpired;
  late final Dio _dio;

  String? _serverUrl;
  String? _accessToken;
  String? _refreshToken;
  String? _apiKey;
  Completer<bool>? _refreshCompleter;

  String? get serverUrl => _serverUrl;
  bool get hasAuth =>
      (_accessToken != null && _accessToken!.isNotEmpty) ||
      (_apiKey != null && _apiKey!.isNotEmpty);
  bool get supportsSse =>
      _serverUrl != null && _serverUrl!.isNotEmpty && hasAuth;

  void configure({
    String? serverUrl,
    String? accessToken,
    String? refreshToken,
    String? apiKey,
  }) {
    _serverUrl = serverUrl != null ? normalizeServerUrl(serverUrl) : null;
    _accessToken = accessToken;
    _refreshToken = refreshToken;
    _apiKey = apiKey;
  }

  static String _buildUserAgent() {
    if (Platform.isAndroid) return 'PrivateDL-Mobile/1.0 (Android)';
    if (Platform.isIOS) return 'PrivateDL-Mobile/1.0 (iOS)';
    return 'PrivateDL-Mobile/1.0 (${Platform.operatingSystem})';
  }

  static String normalizeServerUrl(String raw) {
    var trimmed = raw.trim();
    while (trimmed.endsWith('/')) {
      trimmed = trimmed.substring(0, trimmed.length - 1);
    }
    if (trimmed.endsWith('/api/v1')) {
      trimmed = trimmed.substring(0, trimmed.length - '/api/v1'.length);
    }
    return trimmed;
  }

  String get _apiBase {
    final base = serverUrl;
    if (base == null || base.isEmpty) {
      throw const ApiException(
        code: 'NO_SERVER',
        message: 'Server URL is not configured.',
      );
    }
    return '$base/api/v1';
  }

  Map<String, String> get authHeaders {
    final headers = <String, String>{};
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      headers['X-API-Key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    return headers;
  }

  String buildFileDownloadUrl(String relativePath, {bool inline = false}) {
    final params = <String, String>{'path': relativePath};
    if (inline) params['inline'] = '1';
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      params['api_key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      params['token'] = _accessToken!;
    }
    return Uri.parse('$_apiBase/files/download')
        .replace(queryParameters: params)
        .toString();
  }

  String? buildFileInlineUrl(String relativePath) {
    if (_serverUrl == null || _serverUrl!.isEmpty) return null;
    return buildFileDownloadUrl(relativePath, inline: true);
  }

  String? buildFileThumbnailUrl(String relativePath, {int size = 160}) {
    if (_serverUrl == null || _serverUrl!.isEmpty) return null;
    final params = <String, String>{
      'path': relativePath,
      'size': '$size',
    };
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      params['api_key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      params['token'] = _accessToken!;
    }
    return Uri.parse('$_apiBase/files/thumbnail')
        .replace(queryParameters: params)
        .toString();
  }

  Future<Response<ResponseBody>> openSseStream({CancelToken? cancelToken}) {
    final params = <String, String>{};
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      params['api_key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      params['token'] = _accessToken!;
    }
    final uri = Uri.parse('$_apiBase/events').replace(queryParameters: params);
    return _dio.get<ResponseBody>(
      uri.toString(),
      cancelToken: cancelToken,
      options: Options(
        responseType: ResponseType.stream,
        receiveTimeout: Duration.zero,
        headers: {
          'Accept': 'text/event-stream',
          'Cache-Control': 'no-cache',
          ...authHeaders,
        },
        extra: const {'skipAuthRetry': true},
      ),
    );
  }

  void _handleRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) {
    options.headers.addAll(authHeaders);
    handler.next(options);
  }

  Future<void> _handleError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final status = err.response?.statusCode;
    final skipRetry = err.requestOptions.extra['skipAuthRetry'] == true;

    if (status == 401 &&
        !skipRetry &&
        _refreshToken != null &&
        _refreshToken!.isNotEmpty &&
        (_apiKey == null || _apiKey!.isEmpty)) {
      final refreshed = await _refreshAccessToken();
      if (refreshed) {
        try {
          final opts = err.requestOptions;
          opts.extra['skipAuthRetry'] = true;
          opts.headers.addAll(authHeaders);
          final retryResponse = await _dio.fetch<dynamic>(opts);
          return handler.resolve(retryResponse);
        } on DioException catch (retryErr) {
          return handler.next(retryErr);
        }
      }
    }

    handler.next(err);
  }

  Future<bool> _refreshAccessToken() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }
    _refreshCompleter = Completer<bool>();
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/auth/refresh',
        data: {'refreshToken': _refreshToken},
        options: Options(extra: const {'skipAuthRetry': true}),
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      final newToken = data['token'] as String?;
      final newRefresh = data['refreshToken'] as String?;
      if (newToken == null || newToken.isEmpty) {
        onAuthExpired?.call();
        _refreshCompleter!.complete(false);
        return false;
      }
      _accessToken = newToken;
      if (newRefresh != null && newRefresh.isNotEmpty) {
        _refreshToken = newRefresh;
      }
      await storage.saveTokens(
        accessToken: newToken,
        refreshToken: _refreshToken,
      );
      _refreshCompleter!.complete(true);
      return true;
    } catch (_) {
      onAuthExpired?.call();
      _refreshCompleter!.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }

  T _unwrap<T>(Response<dynamic> response) {
    final body = response.data;
    if (body is Map<String, dynamic>) {
      if (body['success'] == false) {
        final err = body['error'] as Map<String, dynamic>?;
        throw ApiException(
          code: err?['code'] as String? ?? 'API_ERROR',
          message: err?['message'] as String? ?? 'Request failed',
          statusCode: response.statusCode,
        );
      }
      return body['data'] as T;
    }
    throw ApiException(
      code: 'INVALID_RESPONSE',
      message: 'Unexpected server response format.',
      statusCode: response.statusCode,
    );
  }

  ApiException _mapDioError(DioException e) {
    final status = e.response?.statusCode;
    final data = e.response?.data;
    if (data is Map<String, dynamic>) {
      final err = data['error'] as Map<String, dynamic>?;
      if (err != null) {
        return ApiException(
          code: err['code'] as String? ?? 'API_ERROR',
          message: err['message'] as String? ?? e.message ?? 'Request failed',
          statusCode: status,
        );
      }
    }
    return ApiException(
      code: 'NETWORK_ERROR',
      message: e.message ?? 'Unable to reach server.',
      statusCode: status,
    );
  }

  // ==========================================
  // Health & Version
  // ==========================================

  Future<HealthCheckStatus> checkHealth([String? overrideServerUrl]) async {
    final base = overrideServerUrl != null
        ? '${normalizeServerUrl(overrideServerUrl)}/api/v1'
        : _apiBase;
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$base/health',
        options: Options(extra: const {'skipAuthRetry': true}),
      );
      return HealthCheckStatus.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<MobileReleaseInfo?> fetchLatestMobileRelease() async {
    if (kGithubRepo.trim().isEmpty) return null;
    try {
      final res = await _dio.get<List<dynamic>>(
        'https://api.github.com/repos/$kGithubRepo/releases',
        queryParameters: const {'per_page': 10},
        options: Options(
          headers: const {
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
          extra: const {'skipAuthRetry': true},
        ),
      );
      final items = res.data ?? const [];
      for (final raw in items.whereType<Map<String, dynamic>>()) {
        if (raw['draft'] == true || raw['prerelease'] == true) continue;
        final tag = raw['tag_name'] as String? ?? '';
        if (!tag.toLowerCase().startsWith('mobile-v')) continue;
        String? apkUrl;
        final assets = raw['assets'] as List<dynamic>? ?? const [];
        for (final asset in assets.whereType<Map<String, dynamic>>()) {
          final name = (asset['name'] as String? ?? '').toLowerCase();
          if (name.endsWith('.apk')) {
            apkUrl = asset['browser_download_url'] as String?;
            break;
          }
        }
        return MobileReleaseInfo(
          version: normalizeSemverString(tag),
          tagName: tag,
          releaseUrl: raw['html_url'] as String? ?? '',
          apkDownloadUrl: apkUrl,
          releaseName: raw['name'] as String?,
          publishedAt: raw['published_at'] as String?,
        );
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  // ==========================================
  // Auth & Profile
  // ==========================================

  Future<OidcPublicConfig> getOidcPublicConfig() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/auth/oidc/config',
        options: Options(extra: const {'skipAuthRetry': true}),
      );
      return OidcPublicConfig.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  String buildOidcMobileLoginUrl() => '$_apiBase/auth/oidc/login?client=mobile';

  Future<LoginOutcome> login({
    required String username,
    required String password,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/auth/login',
        data: {'username': username, 'password': password},
        options: Options(extra: const {'skipAuthRetry': true}),
      );
      return LoginOutcome.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<LoginOutcome> verifyTwoFactor({
    required String challengeToken,
    required String code,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/auth/2fa/verify',
        data: {'challengeToken': challengeToken, 'code': code},
        options: Options(extra: const {'skipAuthRetry': true}),
      );
      return LoginOutcome.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> logout() async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '$_apiBase/auth/logout',
        data: {
          'refreshToken': ?_refreshToken,
        },
        options: Options(extra: const {'skipAuthRetry': true}),
      );
    } catch (_) {
      // ignore
    }
  }

  Future<AuthUser> getMe() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('$_apiBase/auth/me');
      return AuthUser.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<AuthUser> updateProfile({
    String? username,
    String? email,
    String? currentPassword,
    String? newPassword,
    AppearanceSettingsModel? appearance,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(
        '$_apiBase/auth/profile',
        data: {
          'username': ?username,
          'email': ?email,
          'currentPassword': ?currentPassword,
          'newPassword': ?newPassword,
          if (appearance != null) 'appearance': appearance.toJson(),
        },
      );
      return AuthUser.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<List<UserSessionRecord>> listSessions() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('$_apiBase/auth/sessions');
      final list = _unwrap<List<dynamic>>(res);
      return list
          .whereType<Map<String, dynamic>>()
          .map(UserSessionRecord.fromJson)
          .toList();
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> revokeSession(String sessionId) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '$_apiBase/auth/sessions/${Uri.encodeComponent(sessionId)}',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<int> revokeOtherSessions() async {
    try {
      final res = await _dio.delete<Map<String, dynamic>>(
        '$_apiBase/auth/sessions',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return (data['revokedCount'] as num?)?.toInt() ?? 0;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ==========================================
  // File Manager
  // ==========================================

  Future<FileBrowseResponse> browseFiles({
    String path = '',
    FileSortOption sort = FileSortOption.nameAsc,
    String? q,
  }) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/files/browse',
        queryParameters: {
          if (path.isNotEmpty) 'path': path,
          'sort': sort.value,
          if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
        },
      );
      return FileBrowseResponse.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> createDirectory({
    required String parentPath,
    required String name,
  }) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '$_apiBase/files/mkdir',
        data: {'parentPath': parentPath, 'name': name},
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> renameFileEntry({
    required String path,
    required String newName,
  }) async {
    try {
      await _dio.patch<Map<String, dynamic>>(
        '$_apiBase/files/rename',
        data: {'path': path, 'newName': newName},
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<BatchFileTransferResult> moveFileEntries({
    required List<String> paths,
    required String targetPath,
    MoveConflictStrategy conflictStrategy = MoveConflictStrategy.rename,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/files/entries/move',
        data: {
          'paths': paths,
          'targetPath': targetPath,
          'conflictStrategy': conflictStrategy.value,
        },
      );
      return BatchFileTransferResult.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<BatchFileTransferResult> copyFileEntries({
    required List<String> paths,
    required String targetPath,
    MoveConflictStrategy conflictStrategy = MoveConflictStrategy.rename,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/files/entries/copy',
        data: {
          'paths': paths,
          'targetPath': targetPath,
          'conflictStrategy': conflictStrategy.value,
        },
      );
      return BatchFileTransferResult.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<BatchFileDeleteResult> deleteFileEntries({
    required List<String> paths,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/files/entries/delete',
        data: {'paths': paths},
      );
      return BatchFileDeleteResult.fromJson(_unwrap<Map<String, dynamic>>(res));
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<String> fetchFileText(
    String relativePath, {
    CancelToken? cancelToken,
  }) async {
    try {
      final res = await _dio.get<String>(
        '$_apiBase/files/download',
        queryParameters: {'path': relativePath, 'inline': '1'},
        cancelToken: cancelToken,
        options: Options(
          responseType: ResponseType.plain,
          receiveTimeout: const Duration(seconds: 30),
        ),
      );
      return res.data ?? '';
    } on DioException catch (e) {
      if (CancelToken.isCancel(e)) rethrow;
      throw _mapDioError(e);
    }
  }

  Future<File> downloadFileToTemp(
    String relativePath,
    String filename, {
    ProgressCallback? onReceiveProgress,
    CancelToken? cancelToken,
  }) async {
    final tempDir = await getTemporaryDirectory();
    final safeName = filename.replaceAll(RegExp(r'[/\\:*?"<>|]'), '_');
    final stagingDir = Directory(
      p.join(tempDir.path, 'pdl_${DateTime.now().microsecondsSinceEpoch}'),
    );
    await stagingDir.create(recursive: true);
    final targetPath = p.join(stagingDir.path, safeName);
    try {
      await _dio.download(
        '$_apiBase/files/download',
        targetPath,
        queryParameters: {'path': relativePath},
        onReceiveProgress: onReceiveProgress,
        cancelToken: cancelToken,
        options: Options(receiveTimeout: const Duration(minutes: 10)),
      );
      return File(targetPath);
    } on DioException catch (e) {
      if (await stagingDir.exists()) {
        try {
          await stagingDir.delete(recursive: true);
        } catch (_) {}
      }
      if (CancelToken.isCancel(e)) {
        rethrow;
      }
      throw _mapDioError(e);
    }
  }

  Future<File> downloadEntriesZipToTemp({
    required List<String> paths,
    String archiveName = 'privatedl-files',
  }) async {
    final tempDir = await getTemporaryDirectory();
    final safeName = archiveName.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    final targetPath = p.join(tempDir.path, '$safeName.zip');
    final res = await _dio.post<List<int>>(
      '$_apiBase/files/entries/download-zip',
      data: jsonEncode({'paths': paths, 'archiveName': archiveName}),
      options: Options(responseType: ResponseType.bytes),
    );
    final file = File(targetPath);
    await file.writeAsBytes(res.data ?? const []);
    return file;
  }

  // ==========================================
  // Dashboard
  // ==========================================

  Future<DownloadStats> getDashboardDownloads() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/dashboard/downloads',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return DownloadStats.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<DownloadActivityResponse> getDashboardActivity({
    int days = 14,
  }) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/dashboard/activity',
        queryParameters: {'days': days},
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return DownloadActivityResponse.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<FileStorageStats> getDashboardStorage() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/dashboard/storage',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return FileStorageStats.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ==========================================
  // Site Profiles
  // ==========================================

  Future<List<SiteProfileRecord>> listSiteProfiles() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/site-profiles',
      );
      final data = _unwrap<List<dynamic>>(res);
      return data
          .whereType<Map<String, dynamic>>()
          .map(SiteProfileRecord.fromJson)
          .toList();
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<SiteProfileRecord> createSiteProfile({
    required String name,
    required List<String> domains,
    DownloadEngine defaultEngine = DownloadEngine.auto,
    SiteAuthMethod authMethod = SiteAuthMethod.none,
    String? extractor,
    SiteProfileOptions options = const SiteProfileOptions(),
    bool enabled = true,
    Map<String, dynamic>? authPayload,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/site-profiles',
        data: {
          'name': name,
          'domains': domains,
          'defaultEngine': defaultEngine.value,
          'authMethod': authMethod.value,
          if (extractor != null && extractor.isNotEmpty) 'extractor': extractor,
          'options': options.toJson(),
          'enabled': enabled,
          if (authPayload != null && authPayload.isNotEmpty)
            'authPayload': authPayload,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return SiteProfileRecord.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<SiteProfileRecord> updateSiteProfile(
    String id, {
    String? name,
    List<String>? domains,
    DownloadEngine? defaultEngine,
    SiteAuthMethod? authMethod,
    String? extractor,
    SiteProfileOptions? options,
    bool? enabled,
    Map<String, dynamic>? authPayload,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(
        '$_apiBase/site-profiles/${Uri.encodeComponent(id)}',
        data: {
          'name': ?name,
          'domains': ?domains,
          if (defaultEngine != null) 'defaultEngine': defaultEngine.value,
          if (authMethod != null) 'authMethod': authMethod.value,
          if (extractor != null)
            'extractor': extractor.isEmpty ? null : extractor,
          if (options != null) 'options': options.toJson(),
          'enabled': ?enabled,
          if (authPayload != null && authPayload.isNotEmpty)
            'authPayload': authPayload,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return SiteProfileRecord.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> deleteSiteProfile(String id) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '$_apiBase/site-profiles/${Uri.encodeComponent(id)}',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<PixivOAuthStartResult> startPixivOAuth() async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/site-profiles/oauth/pixiv/start',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return PixivOAuthStartResult.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<PixivOAuthExchangeResult> exchangePixivOAuth({
    required String stateId,
    required String code,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/site-profiles/oauth/pixiv/exchange',
        data: {'stateId': stateId, 'code': code},
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return PixivOAuthExchangeResult.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ==========================================
  // Proxies
  // ==========================================

  Future<ProxyListResponse> listProxies() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('$_apiBase/proxies');
      final data = _unwrap<Map<String, dynamic>>(res);
      return ProxyListResponse.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ProxyRecord> createProxy({
    String? name,
    required String url,
    bool enabled = true,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/proxies',
        data: {
          if (name != null && name.isNotEmpty) 'name': name,
          'url': url,
          'enabled': enabled,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return ProxyRecord.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<BulkCreateProxiesResult> bulkCreateProxies({
    required List<String> urls,
    bool enabled = true,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/proxies/bulk',
        data: {'urls': urls, 'enabled': enabled},
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return BulkCreateProxiesResult.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ProxyRecord> updateProxy(
    String id, {
    String? name,
    bool clearName = false,
    String? url,
    bool? enabled,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(
        '$_apiBase/proxies/${Uri.encodeComponent(id)}',
        data: {
          if (clearName) 'name': null else 'name': ?name,
          if (url != null && url.isNotEmpty) 'url': url,
          'enabled': ?enabled,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return ProxyRecord.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> deleteProxy(String id) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '$_apiBase/proxies/${Uri.encodeComponent(id)}',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ProxyRoutingConfig> updateProxyConfig({
    bool? enabled,
    ProxyRotationStrategy? rotationStrategy,
    int? cooldownMinutes,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(
        '$_apiBase/proxies/config',
        data: {
          'enabled': ?enabled,
          if (rotationStrategy != null)
            'rotationStrategy': rotationStrategy.value,
          'cooldownMinutes': ?cooldownMinutes,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return ProxyRoutingConfig.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ProxyTestResult> testProxy(String id) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/proxies/${Uri.encodeComponent(id)}/test',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return ProxyTestResult.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ProxyTestAllResult> testAllProxies() async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/proxies/test-all',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return ProxyTestAllResult.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ==========================================
  // Downloads Queue (Scaffold)
  // ==========================================

  Future<List<DownloadJobRecord>> listDownloads({
    int page = 1,
    int limit = 50,
  }) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/downloads',
        queryParameters: {'page': page, 'limit': limit},
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return (data['jobs'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DownloadJobRecord.fromJson)
          .toList();
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<int> enqueueDownloads({
    required List<String> urls,
    DownloadEngine engine = DownloadEngine.auto,
    String targetSubPath = '',
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/downloads',
        data: {
          'urls': urls,
          'engine': engine.value,
          'targetSubPath': targetSubPath,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return (data['queuedCount'] as num?)?.toInt() ?? urls.length;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> cancelDownload(String jobId) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '$_apiBase/downloads/${Uri.encodeComponent(jobId)}/cancel',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> retryDownload(String jobId) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '$_apiBase/downloads/${Uri.encodeComponent(jobId)}/retry',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<Response<ResponseBody>> openDownloadLogStream(
    String jobId, {
    required CancelToken cancelToken,
  }) async {
    try {
      return await _dio.get<ResponseBody>(
        '$_apiBase/downloads/${Uri.encodeComponent(jobId)}/logs/stream',
        cancelToken: cancelToken,
        options: Options(
          responseType: ResponseType.stream,
          receiveTimeout: Duration.zero,
          headers: {'Accept': 'text/event-stream'},
        ),
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> deleteDownload(String jobId) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '$_apiBase/downloads/${Uri.encodeComponent(jobId)}',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ==========================================
  // Scheduled Watches
  // ==========================================

  Future<List<DownloadWatchRecord>> listWatches() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('$_apiBase/watches');
      final data = _unwrap<List<dynamic>>(res);
      return data
          .whereType<Map<String, dynamic>>()
          .map(DownloadWatchRecord.fromJson)
          .toList();
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<DownloadWatchRecord> createWatch({
    required String name,
    required String url,
    DownloadEngine engine = DownloadEngine.auto,
    String targetSubPath = '',
    int intervalMinutes = 360,
    bool enabled = true,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/watches',
        data: {
          'name': name,
          'url': url,
          'engine': engine.value,
          'targetSubPath': targetSubPath,
          'intervalMinutes': intervalMinutes,
          'enabled': enabled,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return DownloadWatchRecord.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<DownloadWatchRecord> updateWatch(
    String id, {
    String? name,
    String? url,
    DownloadEngine? engine,
    String? targetSubPath,
    int? intervalMinutes,
    bool? enabled,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(
        '$_apiBase/watches/${Uri.encodeComponent(id)}',
        data: {
          'name': ?name,
          'url': ?url,
          if (engine != null) 'engine': engine.value,
          'targetSubPath': ?targetSubPath,
          'intervalMinutes': ?intervalMinutes,
          'enabled': ?enabled,
        },
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return DownloadWatchRecord.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<void> deleteWatch(String id) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '$_apiBase/watches/${Uri.encodeComponent(id)}',
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<DownloadWatchRecord> runWatchNow(String id) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/watches/${Uri.encodeComponent(id)}/run',
      );
      final data = _unwrap<Map<String, dynamic>>(res);
      return DownloadWatchRecord.fromJson(
        data['watch'] as Map<String, dynamic>? ?? const {},
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }
}

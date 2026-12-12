import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/auth_shell.dart';
import '../../core/config/app_version.dart';
import '../../core/models/auth_models.dart';
import '../../core/services/share_intent_service.dart';
import '../../core/theme/app_tokens.dart';
import '../auth/auth_provider.dart';
import '../site_profiles/site_profiles_screen.dart';
import '../dashboard/dashboard_screen.dart';
import '../dashboard/widgets/quick_add_links_sheet.dart';
import '../downloads/downloads_screen.dart';
import '../files/file_manager_screen.dart';
import '../proxies/proxies_screen.dart';
import '../settings/settings_screen.dart';
import '../version/version_provider.dart';

class HomeShellScreen extends ConsumerStatefulWidget {
  const HomeShellScreen({super.key});

  @override
  ConsumerState<HomeShellScreen> createState() => _HomeShellScreenState();
}

class _HomeShellScreenState extends ConsumerState<HomeShellScreen>
    with WidgetsBindingObserver {
  final _filesKey = GlobalKey<FileManagerScreenState>();
  int _tabIndex = 0;
  final Set<int> _activatedTabs = {0};
  DateTime _lastHealthCheckAt = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    Future.microtask(_refreshHealthIfDue);
    ShareIntentService.setOnSharedTextHandler(_handleSharedText);
    Future.microtask(_checkInitialSharedText);
  }

  @override
  void dispose() {
    ShareIntentService.setOnSharedTextHandler(null);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  Future<void> _checkInitialSharedText() async {
    final shared = await ShareIntentService.getInitialSharedText();
    if (shared != null && mounted) {
      _handleSharedText(shared);
    }
  }

  void _handleSharedText(String rawText) {
    if (!mounted) return;
    final extracted = ShareIntentService.extractUrls(rawText);
    if (extracted.isEmpty) return;
    showQuickAddLinksSheet(
      context: context,
      ref: ref,
      initialUrls: extracted,
      onQueued: () {},
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshHealthIfDue();
    }
  }

  void _refreshHealthIfDue() {
    final now = DateTime.now();
    if (now.difference(_lastHealthCheckAt) < const Duration(seconds: 60)) {
      return;
    }
    _lastHealthCheckAt = now;
    ref.read(authProvider.notifier).refreshServerHealth();
  }

  void _selectTab(int idx) {
    setState(() {
      _tabIndex = idx;
      _activatedTabs.add(idx);
    });
  }

  void _locateInFiles(String folderPath) {
    _selectTab(2);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _filesKey.currentState?.openPath(folderPath);
    });
  }

  Future<void> _showAvatarMenu(BuildContext shellContext) async {
    await showGeneralDialog<void>(
      context: shellContext,
      barrierDismissible: true,
      barrierLabel: 'Close account menu',
      barrierColor: shellContext.palette.canvas.withValues(alpha: 0.35),
      transitionDuration: const Duration(milliseconds: 140),
      pageBuilder: (dialogCtx, _, _) {
        return _AvatarDropdownOverlay(
          onOpenSettings: () {
            Navigator.of(dialogCtx).pop();
            if (shellContext.mounted) {
              Navigator.of(shellContext).push(
                MaterialPageRoute<void>(
                  builder: (_) => const SettingsScreen(),
                ),
              );
            }
          },
          onSignOut: () async {
            Navigator.of(dialogCtx).pop();
            await ref.read(authProvider.notifier).logout();
          },
        );
      },
      transitionBuilder: (ctx, animation, _, child) {
        final curved = CurvedAnimation(
          parent: animation,
          curve: Curves.easeOutCubic,
        );
        return FadeTransition(
          opacity: curved,
          child: ScaleTransition(
            scale: Tween<double>(begin: 0.95, end: 1.0).animate(curved),
            alignment: Alignment.topRight,
            child: child,
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final versionState = ref.watch(appVersionProvider);
    final username = auth.user?.username.trim() ?? '';
    final avatarInitial =
        username.isNotEmpty ? username[0].toUpperCase() : 'A';

    final tabs = [
      DashboardScreen(
        onOpenDownloads: () => _selectTab(1),
        onOpenFiles: () => _selectTab(2),
        onLocateInFiles: _locateInFiles,
      ),
      _activatedTabs.contains(1)
          ? DownloadsScreen(onLocateInFiles: _locateInFiles)
          : const SizedBox.shrink(),
      _activatedTabs.contains(2)
          ? FileManagerScreen(key: _filesKey)
          : const SizedBox.shrink(),
      _activatedTabs.contains(3)
          ? const SiteProfilesScreen()
          : const SizedBox.shrink(),
      _activatedTabs.contains(4)
          ? const ProxiesScreen()
          : const SizedBox.shrink(),
    ];

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_tabIndex == 2 &&
            (_filesKey.currentState?.handleBackPress() ?? false)) {
          return;
        }
        if (_tabIndex != 0) {
          _selectTab(0);
          return;
        }
        SystemNavigator.pop();
      },
      child: Scaffold(
        appBar: AppBar(
          titleSpacing: 12,
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(1),
            child: Divider(height: 1, thickness: 1, color: p.borderSubtle),
          ),
          title: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () {
              if (_tabIndex != 0) {
                setState(() {
                  _tabIndex = 0;
                  _activatedTabs.add(0);
                });
              }
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const PrivateDlLogo(size: 28),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      'PrivateDL',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.3,
                        color: p.contentPrimary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: Tooltip(
                message: 'Account menu',
                child: Material(
                  color: p.accent,
                  shape: const CircleBorder(),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () => _showAvatarMenu(context),
                    child: SizedBox(
                      width: 36,
                      height: 36,
                      child: Center(
                        child: Text(
                          avatarInitial,
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: p.accentForeground,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
        body: Column(
          children: [
            if (versionState.shouldShowBanner)
              _VersionNoticeBanner(
                versionState: versionState,
                serverHealth: auth.serverHealth,
                onDownload: () {
                  final url = versionState.latestRelease?.apkDownloadUrl ??
                      versionState.latestRelease?.releaseUrl ??
                      '';
                  if (url.isNotEmpty) {
                    openExternalReleaseUrl(context, url);
                  }
                },
                onSnooze: () =>
                    ref.read(appVersionProvider.notifier).snoozeBanner(),
                onDismiss: () =>
                    ref.read(appVersionProvider.notifier).dismissForSession(),
              ),
            Expanded(
              child: IndexedStack(
                index: _tabIndex,
                children: tabs,
              ),
            ),
          ],
        ),
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tabIndex,
          onDestinationSelected: _selectTab,
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.dashboard_outlined),
              selectedIcon: Icon(Icons.dashboard_rounded),
              label: 'Dashboard',
            ),
            NavigationDestination(
              icon: Icon(Icons.download_outlined),
              selectedIcon: Icon(Icons.download_rounded),
              label: 'Downloads',
            ),
            NavigationDestination(
              icon: Icon(Icons.folder_outlined),
              selectedIcon: Icon(Icons.folder_rounded),
              label: 'Files',
            ),
            NavigationDestination(
              icon: Icon(Icons.tune_outlined),
              selectedIcon: Icon(Icons.tune_rounded),
              label: 'Sites',
            ),
            NavigationDestination(
              icon: Icon(Icons.public_outlined),
              selectedIcon: Icon(Icons.public_rounded),
              label: 'Proxies',
            ),
          ],
        ),
      ),
    );
  }
}

class _AvatarDropdownOverlay extends ConsumerWidget {
  const _AvatarDropdownOverlay({
    required this.onOpenSettings,
    required this.onSignOut,
  });

  final VoidCallback onOpenSettings;
  final VoidCallback onSignOut;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final roleLabel = auth.usingApiKey
        ? 'API Key session'
        : '${auth.user?.role.value ?? 'user'} account';

    return SafeArea(
      child: Align(
        alignment: Alignment.topRight,
        child: Padding(
          padding: const EdgeInsets.only(top: kToolbarHeight + 6, right: 12),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth:
                  (MediaQuery.sizeOf(context).width - 24).clamp(180.0, 276.0),
            ),
            child: Material(
              color: p.elevated,
              elevation: 16,
              shadowColor: p.canvas.withValues(alpha: 0.65),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(22),
                side: BorderSide(color: p.borderDefault),
              ),
              clipBehavior: Clip.antiAlias,
              child: Padding(
                padding: const EdgeInsets.all(8),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: p.surface,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            auth.user?.username ?? 'Connected User',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            roleLabel,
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
                    const SizedBox(height: 6),
                    ListTile(
                      dense: true,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      leading: Icon(
                        Icons.settings_outlined,
                        size: 18,
                        color: p.contentSecondary,
                      ),
                      title: Text(
                        'Settings',
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: p.contentPrimary,
                        ),
                      ),
                      onTap: onOpenSettings,
                    ),
                    Divider(height: 8, thickness: 1, color: p.borderSubtle),
                    ListTile(
                      dense: true,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      leading: Icon(Icons.logout, size: 18, color: p.danger),
                      title: Text(
                        'Sign out',
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: p.danger,
                        ),
                      ),
                      onTap: onSignOut,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _VersionNoticeBanner extends StatelessWidget {
  const _VersionNoticeBanner({
    required this.versionState,
    required this.serverHealth,
    required this.onDownload,
    required this.onSnooze,
    required this.onDismiss,
  });

  final AppVersionState versionState;
  final HealthCheckStatus? serverHealth;
  final VoidCallback onDownload;
  final VoidCallback onSnooze;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final compat = versionState.compatibility;
    final latestVer = versionState.latestRelease?.version;
    final serverVer = serverHealth?.version;

    final Color tone;
    final IconData icon;
    final String title;
    final String detail;
    final bool canDismiss;
    final bool showUpdateAction;

    switch (compat) {
      case CompatibilityLevel.mobileUpdateRequired:
        tone = p.danger;
        icon = Icons.system_update_alt_rounded;
        title = 'Mobile update required';
        detail = serverHealth?.minMobileVersion != null
            ? 'Server v${normalizeSemverString(serverVer ?? '0.0.0')} requires Mobile v${normalizeSemverString(serverHealth!.minMobileVersion!)}+.'
            : 'Please update PrivateDL Mobile to match this server.';
        canDismiss = false;
        showUpdateAction = true;
      case CompatibilityLevel.serverTooOld:
        tone = p.warning;
        icon = Icons.dns_outlined;
        title = 'Server update recommended';
        detail =
            'Server v${normalizeSemverString(serverVer ?? '0.0.0')} is older than v$kMinSupportedServerVersion+.';
        canDismiss = true;
        showUpdateAction = false;
      case CompatibilityLevel.compatible:
      case CompatibilityLevel.unknown:
        tone = p.info;
        icon = Icons.new_releases_outlined;
        title = 'PrivateDL Mobile v$latestVer ready';
        detail = 'Installed v${versionState.appVersion}. Tap Update to download.';
        canDismiss = true;
        showUpdateAction = true;
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 8, 12, 8),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.12),
        border: Border(
          bottom: BorderSide(color: tone.withValues(alpha: 0.35)),
        ),
      ),
      child: Row(
        children: [
          Icon(icon, size: 18, color: tone),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
                Text(
                  detail,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11,
                    color: p.contentSecondary,
                  ),
                ),
              ],
            ),
          ),
          if (showUpdateAction)
            TextButton(
              onPressed: onDownload,
              child: const Text('Update'),
            ),
          if (canDismiss)
            IconButton(
              tooltip: 'Dismiss notice',
              onPressed: showUpdateAction ? onSnooze : onDismiss,
              icon: Icon(Icons.close, size: 16, color: p.contentMuted),
            ),
        ],
      ),
    );
  }
}

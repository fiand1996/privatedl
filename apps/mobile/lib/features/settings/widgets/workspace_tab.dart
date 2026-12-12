import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/config/app_version.dart';
import '../../../core/models/auth_models.dart';
import '../../../core/theme/app_tokens.dart';
import '../../auth/auth_provider.dart';
import '../../version/version_provider.dart';

class WorkspaceTab extends ConsumerWidget {
  const WorkspaceTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final versionState = ref.watch(appVersionProvider);

    final compatBadge = switch (versionState.compatibility) {
      CompatibilityLevel.compatible => (
          label: 'Compatible',
          color: p.success,
        ),
      CompatibilityLevel.mobileUpdateRequired => (
          label: 'Update required',
          color: p.danger,
        ),
      CompatibilityLevel.serverTooOld => (
          label: 'Server outdated',
          color: p.warning,
        ),
      CompatibilityLevel.unknown => null,
    };

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Column(
            children: [
              ListTile(
                leading: Icon(Icons.dns_outlined, color: p.accent),
                title: const Text('Server'),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      auth.serverVersion != null &&
                              auth.serverVersion!.isNotEmpty
                          ? '${auth.serverUrl ?? 'Not set'} · v${normalizeSemverString(auth.serverVersion!)}'
                          : (auth.serverUrl ?? 'Not set'),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (compatBadge != null) ...[
                      const SizedBox(height: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: compatBadge.color.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          compatBadge.label,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: compatBadge.color,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: Icon(Icons.phone_android_outlined, color: p.accent),
                title: Text(
                  'Mobile App · v${versionState.appVersion} (${versionState.buildNumber})',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      versionState.checkingUpdate
                          ? 'Checking GitHub releases...'
                          : versionState.hasMobileUpdate
                              ? 'New version v${versionState.latestRelease!.version} available'
                              : versionState.lastCheckedAt != null
                                  ? 'Up to date'
                                  : 'Tap Check to look for Mobile updates',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: versionState.hasMobileUpdate
                          ? TextStyle(
                              color: p.info,
                              fontWeight: FontWeight.w600,
                            )
                          : null,
                    ),
                    const SizedBox(height: 6),
                    if (versionState.checkingUpdate)
                      const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else if (versionState.hasMobileUpdate)
                      FilledButton.tonal(
                        style: FilledButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () {
                          final url =
                              versionState.latestRelease!.apkDownloadUrl ??
                                  versionState.latestRelease!.releaseUrl;
                          openExternalReleaseUrl(context, url);
                        },
                        child: const Text('Download'),
                      )
                    else
                      OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () => ref
                            .read(appVersionProvider.notifier)
                            .checkForUpdates(forceRefresh: true),
                        child: const Text('Check'),
                      ),
                  ],
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: Icon(Icons.devices_outlined, color: p.contentMuted),
                title: const Text('Device ID'),
                subtitle: Text(
                  auth.deviceId,
                  style: const TextStyle(fontFamily: 'monospace', fontSize: 11),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

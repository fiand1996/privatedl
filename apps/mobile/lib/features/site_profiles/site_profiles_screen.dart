import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/site_profile_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';
import 'widgets/site_profile_form_sheet.dart';

class SiteProfilesScreen extends ConsumerStatefulWidget {
  const SiteProfilesScreen({super.key});

  @override
  ConsumerState<SiteProfilesScreen> createState() => _SiteProfilesScreenState();
}

class _SiteProfilesScreenState extends ConsumerState<SiteProfilesScreen> {
  List<SiteProfileRecord> _profiles = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _loadProfiles(silent: false));
  }

  Future<void> _loadProfiles({bool silent = false}) async {
    if (!silent && mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final list = await ref.read(apiClientProvider).listSiteProfiles();
      if (!mounted) return;
      setState(() {
        _profiles = list;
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

  Future<void> _toggleEnabled(SiteProfileRecord profile) async {
    try {
      final updated = await ref
          .read(apiClientProvider)
          .updateSiteProfile(profile.id, enabled: !profile.enabled);
      if (!mounted) return;
      setState(() {
        _profiles = _profiles
            .map((p) => p.id == profile.id ? updated : p)
            .toList();
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to update: $e')),
      );
    }
  }

  Future<void> _deleteProfile(SiteProfileRecord profile) async {
    try {
      await ref.read(apiClientProvider).deleteSiteProfile(profile.id);
      if (!mounted) return;
      setState(() {
        _profiles = _profiles.where((p) => p.id != profile.id).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Site profile deleted')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Delete failed: $e')),
      );
    }
  }

  Widget _buildTag(AppPalette p, String text, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: color,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      floatingActionButton: FloatingActionButton(
        shape: const CircleBorder(),
        tooltip: 'Add Site Profile',
        onPressed: () => showSiteProfileFormSheet(
          context: context,
          ref: ref,
          onSaved: () => _loadProfiles(silent: true),
        ),
        child: const Icon(Icons.add),
      ),
      body: RefreshIndicator(
        onRefresh: () => _loadProfiles(silent: false),
        child: _loading && _profiles.isEmpty
            ? const Center(child: CircularProgressIndicator())
            : _error != null && _profiles.isEmpty
                ? ListView(
                    padding: const EdgeInsets.all(24),
                    children: [
                      const SizedBox(height: 64),
                      Icon(Icons.error_outline, size: 48, color: p.danger),
                      const SizedBox(height: 12),
                      Text(
                        _error!,
                        textAlign: TextAlign.center,
                        style: TextStyle(color: p.danger),
                      ),
                    ],
                  )
                : _profiles.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(32),
                        children: [
                          const SizedBox(height: 72),
                          Icon(
                            Icons.tune_rounded,
                            size: 56,
                            color: p.contentMuted,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            'No site profiles yet',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Tap + to configure per-domain engine rules, proxy routing, video quality, browser profiles, or encrypted site logins.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 13,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(14, 14, 14, 88),
                        itemCount: _profiles.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 10),
                        itemBuilder: (ctx, idx) {
                          final profile = _profiles[idx];
                          return Container(
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: p.surface,
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(color: p.borderDefault),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        profile.name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 15,
                                          fontWeight: FontWeight.w700,
                                          color: p.contentPrimary,
                                        ),
                                      ),
                                    ),
                                    Switch(
                                      value: profile.enabled,
                                      onChanged: (_) => _toggleEnabled(profile),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: [
                                    if (profile.defaultEngine !=
                                        DownloadEngine.auto)
                                      _buildTag(
                                        p,
                                        profile.defaultEngine.label,
                                        p.accent,
                                      ),
                                    if (profile.authMethod !=
                                        SiteAuthMethod.none)
                                      _buildTag(
                                        p,
                                        profile.authMethod.label,
                                        p.success,
                                      ),
                                    if (profile.options.proxyPolicy !=
                                        SiteProxyPolicy.inherit)
                                      _buildTag(
                                        p,
                                        profile.options.proxyPolicy.label,
                                        p.info,
                                      ),
                                    if (profile.options.browserProfile !=
                                        BrowserProfile.auto)
                                      _buildTag(
                                        p,
                                        'browser:${profile.options.browserProfile.value}',
                                        p.warning,
                                      ),
                                    if (profile.options.videoQuality !=
                                        VideoQualityPreset.best)
                                      _buildTag(
                                        p,
                                        profile.options.videoQuality.label,
                                        p.info,
                                      ),
                                    if (profile.options.requestDelaySeconds !=
                                        null)
                                      _buildTag(
                                        p,
                                        '${profile.options.requestDelaySeconds}s delay',
                                        p.contentMuted,
                                      ),
                                    if (profile
                                        .options.defaultSubPath.isNotEmpty)
                                      _buildTag(
                                        p,
                                        '/${profile.options.defaultSubPath}',
                                        p.contentMuted,
                                      ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: profile.domains
                                      .map(
                                        (d) => Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 8,
                                            vertical: 3,
                                          ),
                                          decoration: BoxDecoration(
                                            color: p.canvas,
                                            borderRadius:
                                                BorderRadius.circular(8),
                                            border: Border.all(
                                              color: p.borderSubtle,
                                            ),
                                          ),
                                          child: Text(
                                            d,
                                            style: TextStyle(
                                              fontSize: 11,
                                              fontFamily: 'monospace',
                                              color: p.contentSecondary,
                                            ),
                                          ),
                                        ),
                                      )
                                      .toList(),
                                ),
                                const SizedBox(height: 8),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    IconButton(
                                      tooltip: 'Edit',
                                      icon: Icon(
                                        Icons.edit_outlined,
                                        size: 20,
                                        color: p.contentMuted,
                                      ),
                                      onPressed: () => showSiteProfileFormSheet(
                                        context: context,
                                        ref: ref,
                                        existing: profile,
                                        onSaved: () =>
                                            _loadProfiles(silent: true),
                                      ),
                                    ),
                                    IconButton(
                                      tooltip: 'Delete',
                                      icon: Icon(
                                        Icons.delete_outline,
                                        size: 20,
                                        color: p.danger,
                                      ),
                                      onPressed: () => _deleteProfile(profile),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        },
                      ),
      ),
    );
  }
}

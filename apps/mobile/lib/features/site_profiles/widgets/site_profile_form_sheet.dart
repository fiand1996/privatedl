import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/site_profile_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';

class _SitePreset {
  const _SitePreset({
    required this.id,
    required this.label,
    required this.domains,
    required this.defaultEngine,
    required this.authMethod,
    this.extractor,
  });

  final String id;
  final String label;
  final String domains;
  final DownloadEngine defaultEngine;
  final SiteAuthMethod authMethod;
  final String? extractor;
}

const _sitePresets = <_SitePreset>[
  _SitePreset(
    id: 'pixiv',
    label: 'Pixiv',
    domains: 'pixiv.net',
    defaultEngine: DownloadEngine.gallerydl,
    authMethod: SiteAuthMethod.oauth,
    extractor: 'pixiv',
  ),
  _SitePreset(
    id: 'youtube',
    label: 'YouTube',
    domains: 'youtube.com, youtu.be',
    defaultEngine: DownloadEngine.ytdlp,
    authMethod: SiteAuthMethod.none,
  ),
  _SitePreset(
    id: 'twitter',
    label: 'X / Twitter',
    domains: 'x.com, twitter.com',
    defaultEngine: DownloadEngine.auto,
    authMethod: SiteAuthMethod.cookies,
  ),
  _SitePreset(
    id: 'instagram',
    label: 'Instagram',
    domains: 'instagram.com',
    defaultEngine: DownloadEngine.auto,
    authMethod: SiteAuthMethod.cookies,
  ),
  _SitePreset(
    id: 'reddit',
    label: 'Reddit',
    domains: 'reddit.com, redd.it',
    defaultEngine: DownloadEngine.auto,
    authMethod: SiteAuthMethod.oauth,
    extractor: 'reddit',
  ),
  _SitePreset(
    id: 'custom',
    label: 'Custom',
    domains: '',
    defaultEngine: DownloadEngine.auto,
    authMethod: SiteAuthMethod.none,
  ),
];

Future<void> showSiteProfileFormSheet({
  required BuildContext context,
  required WidgetRef ref,
  SiteProfileRecord? existing,
  required VoidCallback onSaved,
}) async {
  final isEditing = existing != null;
  final nameCtrl = TextEditingController(text: existing?.name ?? '');
  final domainsCtrl =
      TextEditingController(text: existing?.domains.join(', ') ?? '');
  final defaultSubPathCtrl = TextEditingController(
    text: existing?.options.defaultSubPath ?? '',
  );
  final delayCtrl = TextEditingController(
    text: existing?.options.requestDelaySeconds?.toString() ?? '',
  );
  final extractorCtrl =
      TextEditingController(text: existing?.extractor ?? '');
  final cookiesCtrl = TextEditingController();
  final usernameCtrl = TextEditingController();
  final passwordCtrl = TextEditingController();
  final headersCtrl = TextEditingController();
  final refreshTokenCtrl = TextEditingController();
  final accessTokenCtrl = TextEditingController();
  final clientIdCtrl = TextEditingController();
  final clientSecretCtrl = TextEditingController();

  var defaultEngine = existing?.defaultEngine ?? DownloadEngine.auto;
  var proxyPolicy =
      existing?.options.proxyPolicy ?? SiteProxyPolicy.inherit;
  var videoQuality =
      existing?.options.videoQuality ?? VideoQualityPreset.best;
  var browserProfile =
      existing?.options.browserProfile ?? BrowserProfile.auto;
  var authMethod = existing?.authMethod ?? SiteAuthMethod.none;
  var activePresetId = 'custom';
  var saving = false;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (sheetCtx) {
      return StatefulBuilder(
        builder: (ctx, setSheetState) {
          final p = ctx.palette;
          final showYtDlpOptions = defaultEngine == DownloadEngine.auto ||
              defaultEngine == DownloadEngine.ytdlp;
          final showGalleryDlOptions = defaultEngine == DownloadEngine.auto ||
              defaultEngine == DownloadEngine.gallerydl;

          void applyPreset(_SitePreset preset) {
            setSheetState(() {
              activePresetId = preset.id;
              defaultEngine = preset.defaultEngine;
              authMethod = preset.authMethod;
              if (preset.domains.isNotEmpty) {
                domainsCtrl.text = preset.domains;
              }
              if (nameCtrl.text.trim().isEmpty && preset.id != 'custom') {
                nameCtrl.text = preset.label;
              }
              extractorCtrl.text = preset.extractor ?? '';
            });
          }

          Future<void> submit() async {
            final name = nameCtrl.text.trim();
            final domains = domainsCtrl.text
                .split(RegExp(r'[\s,]+'))
                .map((d) => d.trim())
                .where((d) => d.isNotEmpty)
                .toList();

            if (name.isEmpty) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Label is required')),
              );
              return;
            }
            if (domains.isEmpty) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Enter at least one domain')),
              );
              return;
            }

            final rawDelay = delayCtrl.text.trim();
            int? parsedDelay;
            if (rawDelay.isNotEmpty) {
              parsedDelay = int.tryParse(rawDelay);
              if (parsedDelay == null || parsedDelay < 0 || parsedDelay > 60) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Request delay must be 0–60 seconds'),
                  ),
                );
                return;
              }
              if (parsedDelay == 0) parsedDelay = null;
            }

            final authPayload = <String, dynamic>{};
            switch (authMethod) {
              case SiteAuthMethod.none:
                break;
              case SiteAuthMethod.cookies:
                if (cookiesCtrl.text.trim().isNotEmpty) {
                  authPayload['cookies'] = cookiesCtrl.text.trim();
                } else if (!isEditing) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Paste Netscape cookies.txt content'),
                    ),
                  );
                  return;
                }
              case SiteAuthMethod.userPass:
                if (usernameCtrl.text.trim().isNotEmpty) {
                  authPayload['username'] = usernameCtrl.text.trim();
                }
                if (passwordCtrl.text.isNotEmpty) {
                  authPayload['password'] = passwordCtrl.text;
                }
                if (!isEditing &&
                    (usernameCtrl.text.trim().isEmpty ||
                        passwordCtrl.text.isEmpty)) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Both username and password are required'),
                    ),
                  );
                  return;
                }
              case SiteAuthMethod.headers:
                final lines = headersCtrl.text
                    .split(RegExp(r'\r?\n'))
                    .map((l) => l.trim())
                    .where((l) => l.isNotEmpty);
                final parsed = <String, String>{};
                for (final line in lines) {
                  final idx = line.indexOf(':');
                  if (idx > 0) {
                    parsed[line.substring(0, idx).trim()] =
                        line.substring(idx + 1).trim();
                  }
                }
                if (parsed.isNotEmpty) {
                  authPayload['headers'] = parsed;
                } else if (!isEditing) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Enter headers as Key: Value per line'),
                    ),
                  );
                  return;
                }
              case SiteAuthMethod.oauth:
                if (refreshTokenCtrl.text.trim().isNotEmpty) {
                  authPayload['refreshToken'] = refreshTokenCtrl.text.trim();
                }
                if (accessTokenCtrl.text.trim().isNotEmpty) {
                  authPayload['accessToken'] = accessTokenCtrl.text.trim();
                }
                if (clientIdCtrl.text.trim().isNotEmpty) {
                  authPayload['clientId'] = clientIdCtrl.text.trim();
                }
                if (clientSecretCtrl.text.trim().isNotEmpty) {
                  authPayload['clientSecret'] = clientSecretCtrl.text.trim();
                }
                if (!isEditing && authPayload.isEmpty) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Provide at least one OAuth token'),
                    ),
                  );
                  return;
                }
            }

            final options = SiteProfileOptions(
              proxyPolicy: proxyPolicy,
              defaultSubPath: defaultSubPathCtrl.text.trim(),
              requestDelaySeconds: parsedDelay,
              videoQuality: videoQuality,
              browserProfile: browserProfile,
            );

            setSheetState(() => saving = true);
            try {
              final api = ref.read(apiClientProvider);
              if (isEditing) {
                await api.updateSiteProfile(
                  existing.id,
                  name: name,
                  domains: domains,
                  defaultEngine: defaultEngine,
                  authMethod: authMethod,
                  extractor: extractorCtrl.text.trim(),
                  options: options,
                  authPayload: authPayload.isEmpty ? null : authPayload,
                );
              } else {
                await api.createSiteProfile(
                  name: name,
                  domains: domains,
                  defaultEngine: defaultEngine,
                  authMethod: authMethod,
                  extractor: extractorCtrl.text.trim(),
                  options: options,
                  authPayload: authPayload.isEmpty ? null : authPayload,
                );
              }
              if (!ctx.mounted) return;
              Navigator.of(ctx).pop();
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      isEditing ? 'Site profile updated' : 'Site profile saved',
                    ),
                  ),
                );
              }
              onSaved();
            } catch (e) {
              setSheetState(() => saving = false);
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('Failed: $e')),
                );
              }
            }
          }

          return SafeArea(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(ctx).height * 0.9,
              ),
              child: SingleChildScrollView(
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
                    isEditing ? 'Edit Site Profile' : 'New Site Profile',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Applied automatically to downloads and watches matching these domains.',
                    style: TextStyle(fontSize: 12, color: p.contentMuted),
                  ),
                  if (!isEditing) ...[
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: _sitePresets.map((preset) {
                        final selected = activePresetId == preset.id;
                        return ChoiceChip(
                          label: Text(preset.label),
                          selected: selected,
                          onSelected: (_) => applyPreset(preset),
                        );
                      }).toList(),
                    ),
                  ],
                  const SizedBox(height: 12),
                  TextField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Label',
                      hintText: 'e.g. My Pixiv',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: domainsCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Domains (comma-separated)',
                      hintText: 'e.g. pixiv.net, youtube.com',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<DownloadEngine>(
                    initialValue: defaultEngine,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Default Engine',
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
                        setSheetState(() => defaultEngine = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<SiteProxyPolicy>(
                    initialValue: proxyPolicy,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Proxy Policy',
                      border: OutlineInputBorder(),
                    ),
                    items: SiteProxyPolicy.values
                        .map(
                          (m) => DropdownMenuItem(
                            value: m,
                            child: Text(m.label),
                          ),
                        )
                        .toList(),
                    onChanged: (val) {
                      if (val != null) {
                        setSheetState(() => proxyPolicy = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: defaultSubPathCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Default Subfolder (Optional)',
                      hintText: 'e.g. pixiv or youtube',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: delayCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Request Delay (0–60 sec, Optional)',
                      hintText: '0 (default)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  if (showYtDlpOptions) ...[
                    const SizedBox(height: 12),
                    DropdownButtonFormField<VideoQualityPreset>(
                      initialValue: videoQuality,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Video Quality (yt-dlp)',
                        border: OutlineInputBorder(),
                      ),
                      items: VideoQualityPreset.values
                          .map(
                            (q) => DropdownMenuItem(
                              value: q,
                              child: Text(q.label),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        if (val != null) {
                          setSheetState(() => videoQuality = val);
                        }
                      },
                    ),
                  ],
                  if (showGalleryDlOptions) ...[
                    const SizedBox(height: 12),
                    DropdownButtonFormField<BrowserProfile>(
                      initialValue: browserProfile,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Browser Profile (gallery-dl)',
                        border: OutlineInputBorder(),
                      ),
                      items: BrowserProfile.values
                          .map(
                            (b) => DropdownMenuItem(
                              value: b,
                              child: Text(b.label),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        if (val != null) {
                          setSheetState(() => browserProfile = val);
                        }
                      },
                    ),
                  ],
                  const SizedBox(height: 12),
                  DropdownButtonFormField<SiteAuthMethod>(
                    initialValue: authMethod,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Authentication (Optional)',
                      border: OutlineInputBorder(),
                    ),
                    items: SiteAuthMethod.values
                        .map(
                          (m) => DropdownMenuItem(
                            value: m,
                            child: Text(m.label),
                          ),
                        )
                        .toList(),
                    onChanged: (val) {
                      if (val != null) {
                        setSheetState(() => authMethod = val);
                      }
                    },
                  ),
                  if (authMethod != SiteAuthMethod.none) ...[
                    const SizedBox(height: 12),
                    if (authMethod == SiteAuthMethod.cookies)
                      TextField(
                        controller: cookiesCtrl,
                        minLines: 3,
                        maxLines: 6,
                        decoration: InputDecoration(
                          labelText: isEditing
                              ? 'New Cookies (leave blank to keep existing)'
                              : 'Netscape cookies.txt',
                          hintText: '# Netscape HTTP Cookie File...',
                          border: const OutlineInputBorder(),
                        ),
                      )
                    else if (authMethod == SiteAuthMethod.userPass) ...[
                      TextField(
                        controller: usernameCtrl,
                        decoration: InputDecoration(
                          labelText: isEditing
                              ? 'New Username (optional)'
                              : 'Username / Email',
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: passwordCtrl,
                        obscureText: true,
                        decoration: InputDecoration(
                          labelText: isEditing
                              ? 'New Password (optional)'
                              : 'Password',
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ] else if (authMethod == SiteAuthMethod.headers)
                      TextField(
                        controller: headersCtrl,
                        minLines: 3,
                        maxLines: 6,
                        decoration: InputDecoration(
                          labelText: isEditing
                              ? 'New Headers (Key: Value per line)'
                              : 'Custom Headers (Key: Value per line)',
                          hintText: 'Authorization: Bearer ...\nReferer: ...',
                          border: const OutlineInputBorder(),
                        ),
                      )
                    else if (authMethod == SiteAuthMethod.oauth) ...[
                      TextField(
                        controller: extractorCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Extractor (Optional)',
                          hintText: 'e.g. pixiv, reddit',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: refreshTokenCtrl,
                        obscureText: true,
                        decoration: InputDecoration(
                          labelText: isEditing
                              ? 'New Refresh Token (optional)'
                              : 'Refresh Token',
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: accessTokenCtrl,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'Access Token (Optional)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: clientIdCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Client ID (Optional)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: clientSecretCtrl,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'Client Secret (Optional)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ],
                  ],
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: saving ? null : submit,
                    icon: const Icon(Icons.save_rounded),
                    label: Text(
                      saving
                          ? 'Saving...'
                          : isEditing
                              ? 'Update Profile'
                              : 'Save Profile',
                    ),
                  ),
                ],
              ),
              ),
            ),
          );
        },
      );
    },
  );
}

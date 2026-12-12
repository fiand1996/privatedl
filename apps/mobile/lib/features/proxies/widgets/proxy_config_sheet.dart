import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/proxy_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';

Future<void> showProxyConfigSheet({
  required BuildContext context,
  required WidgetRef ref,
  required ProxyRoutingConfig currentConfig,
  required void Function(ProxyRoutingConfig updated) onSaved,
}) async {
  var enabled = currentConfig.enabled;
  var strategy = currentConfig.rotationStrategy;
  final cooldownCtrl =
      TextEditingController(text: '${currentConfig.cooldownMinutes}');
  var saving = false;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (sheetCtx) {
      return StatefulBuilder(
        builder: (ctx, setSheetState) {
          final p = ctx.palette;
          return SafeArea(
            child: Padding(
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
                    'Routing & Rotation',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Enable Proxy Routing'),
                    subtitle: const Text(
                      'Route yt-dlp and gallery-dl jobs through healthy proxies.',
                    ),
                    value: enabled,
                    onChanged: (val) => setSheetState(() => enabled = val),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<ProxyRotationStrategy>(
                    initialValue: strategy,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Rotation Strategy',
                      border: OutlineInputBorder(),
                    ),
                    items: ProxyRotationStrategy.values
                        .map(
                          (s) => DropdownMenuItem(
                            value: s,
                            child: Text(s.label),
                          ),
                        )
                        .toList(),
                    onChanged: (val) {
                      if (val != null) {
                        setSheetState(() => strategy = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: cooldownCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Failure Cooldown (minutes)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            final cooldown =
                                (int.tryParse(cooldownCtrl.text.trim()) ?? 5)
                                    .clamp(1, 1440);
                            setSheetState(() => saving = true);
                            try {
                              final updated = await ref
                                  .read(apiClientProvider)
                                  .updateProxyConfig(
                                    enabled: enabled,
                                    rotationStrategy: strategy,
                                    cooldownMinutes: cooldown,
                                  );
                              if (!ctx.mounted) return;
                              Navigator.of(ctx).pop();
                              onSaved(updated);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                    content: Text('Proxy routing config saved'),
                                  ),
                                );
                              }
                            } catch (e) {
                              setSheetState(() => saving = false);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text('Failed: $e')),
                                );
                              }
                            }
                          },
                    icon: const Icon(Icons.save_rounded),
                    label: Text(saving ? 'Saving...' : 'Save Config'),
                  ),
                ],
              ),
            ),
          );
        },
      );
    },
  );
}

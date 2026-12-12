import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/proxy_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';

Future<void> showAddProxySheet({
  required BuildContext context,
  required WidgetRef ref,
  required VoidCallback onAdded,
}) async {
  var bulkMode = false;
  final nameCtrl = TextEditingController();
  final urlCtrl = TextEditingController();
  final bulkCtrl = TextEditingController();
  var saving = false;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (sheetCtx) {
      return StatefulBuilder(
        builder: (ctx, setSheetState) {
          final p = ctx.palette;
          return SafeArea(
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
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Add Proxies',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                      SegmentedButton<bool>(
                        segments: const [
                          ButtonSegment(value: false, label: Text('Single')),
                          ButtonSegment(value: true, label: Text('Bulk')),
                        ],
                        selected: {bulkMode},
                        onSelectionChanged: (val) =>
                            setSheetState(() => bulkMode = val.first),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  if (!bulkMode) ...[
                    TextField(
                      controller: nameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Label (Optional)',
                        hintText: 'e.g. SG-1',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: urlCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Proxy URL',
                        hintText: 'socks5h://user:pass@proxy.example.com:1080',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ] else ...[
                    TextField(
                      controller: bulkCtrl,
                      minLines: 4,
                      maxLines: 6,
                      decoration: const InputDecoration(
                        labelText: 'Proxy URLs (one per line)',
                        hintText:
                            'http://127.0.0.1:8080\nsocks5h://user:pass@sg1.example.com:1080',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            setSheetState(() => saving = true);
                            try {
                              final api = ref.read(apiClientProvider);
                              if (!bulkMode) {
                                final url = urlCtrl.text.trim();
                                if (url.isEmpty) {
                                  setSheetState(() => saving = false);
                                  return;
                                }
                                await api.createProxy(
                                  name: nameCtrl.text.trim(),
                                  url: url,
                                );
                              } else {
                                final urls = bulkCtrl.text
                                    .split(RegExp(r'\r?\n'))
                                    .map((s) => s.trim())
                                    .where((s) => s.isNotEmpty)
                                    .toList();
                                if (urls.isEmpty) {
                                  setSheetState(() => saving = false);
                                  return;
                                }
                                await api.bulkCreateProxies(urls: urls);
                              }
                              if (!ctx.mounted) return;
                              Navigator.of(ctx).pop();
                              onAdded();
                            } catch (e) {
                              setSheetState(() => saving = false);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text('Failed: $e')),
                                );
                              }
                            }
                          },
                    icon: const Icon(Icons.add_rounded),
                    label: Text(
                      saving
                          ? 'Saving...'
                          : bulkMode
                              ? 'Import List'
                              : 'Add Proxy',
                    ),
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

Future<void> showEditProxySheet({
  required BuildContext context,
  required WidgetRef ref,
  required ProxyRecord proxy,
  required void Function(ProxyRecord updated) onSaved,
}) async {
  final nameCtrl = TextEditingController(text: proxy.name ?? '');
  final urlCtrl = TextEditingController();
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
                    'Edit Proxy',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Label (Optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: urlCtrl,
                    decoration: const InputDecoration(
                      labelText: 'New Proxy URL (leave blank to keep existing)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            setSheetState(() => saving = true);
                            try {
                              final trimmedName = nameCtrl.text.trim();
                              final trimmedUrl = urlCtrl.text.trim();
                              final updated =
                                  await ref.read(apiClientProvider).updateProxy(
                                        proxy.id,
                                        name: trimmedName,
                                        clearName: trimmedName.isEmpty,
                                        url: trimmedUrl.isNotEmpty
                                            ? trimmedUrl
                                            : null,
                                      );
                              if (!ctx.mounted) return;
                              Navigator.of(ctx).pop();
                              onSaved(updated);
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
                    label: Text(saving ? 'Saving...' : 'Save Changes'),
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

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';

Future<void> showQuickAddLinksSheet({
  required BuildContext context,
  required WidgetRef ref,
  String? initialUrls,
  required VoidCallback onQueued,
}) async {
  final urlsCtrl = TextEditingController(text: initialUrls ?? '');
  final subPathCtrl = TextEditingController();
  var selectedEngine = DownloadEngine.auto;
  var submitting = false;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (sheetCtx) {
      return StatefulBuilder(
        builder: (ctx, setSheetState) {
          final p = ctx.palette;
          return Padding(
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
                  'Add Download Links',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: urlsCtrl,
                  minLines: 3,
                  maxLines: 5,
                  decoration: const InputDecoration(
                    labelText: 'URLs (one per line)',
                    hintText: 'https://...',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<DownloadEngine>(
                  initialValue: selectedEngine,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Engine',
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
                      setSheetState(() => selectedEngine = val);
                    }
                  },
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: subPathCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Target Subfolder (Optional)',
                    hintText: 'e.g. youtube/music',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 16),
                FilledButton.icon(
                  onPressed: submitting
                      ? null
                      : () async {
                          final urls = urlsCtrl.text
                              .split(RegExp(r'\r?\n'))
                              .map((s) => s.trim())
                              .where((s) => s.isNotEmpty)
                              .toList();
                          if (urls.isEmpty) return;
                          setSheetState(() => submitting = true);
                          try {
                            final count = await ref
                                .read(apiClientProvider)
                                .enqueueDownloads(
                                  urls: urls,
                                  engine: selectedEngine,
                                  targetSubPath: subPathCtrl.text.trim(),
                                );
                            if (!ctx.mounted) return;
                            Navigator.of(ctx).pop();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text('Queued $count download(s)'),
                                ),
                              );
                            }
                            onQueued();
                          } catch (e) {
                            setSheetState(() => submitting = false);
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('Failed: $e')),
                              );
                            }
                          }
                        },
                  icon: const Icon(Icons.download_rounded),
                  label: Text(submitting ? 'Queueing...' : 'Queue Downloads'),
                ),
              ],
            ),
          );
        },
      );
    },
  );
}

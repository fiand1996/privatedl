import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/watch_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';

const watchIntervalOptions = <({int minutes, String label})>[
  (minutes: 60, label: 'Every 1 hour'),
  (minutes: 180, label: 'Every 3 hours'),
  (minutes: 360, label: 'Every 6 hours'),
  (minutes: 720, label: 'Every 12 hours'),
  (minutes: 1440, label: 'Every 24 hours'),
  (minutes: 10080, label: 'Every 7 days'),
];

Future<void> showWatchFormSheet({
  required BuildContext context,
  required WidgetRef ref,
  DownloadWatchRecord? existing,
  required VoidCallback onSaved,
}) async {
  final isEditing = existing != null;
  final nameCtrl = TextEditingController(text: existing?.name ?? '');
  final urlCtrl = TextEditingController(text: existing?.url ?? '');
  final subPathCtrl =
      TextEditingController(text: existing?.targetSubPath ?? '');
  var engine = existing?.engine ?? DownloadEngine.auto;
  var intervalMinutes = existing?.intervalMinutes ?? 360;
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
                  Text(
                    isEditing ? 'Edit Scheduled Watch' : 'New Scheduled Watch',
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
                      labelText: 'Label',
                      hintText: 'e.g. Favorite Artist',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: urlCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Source URL',
                      hintText: 'https://...',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<int>(
                    initialValue: watchIntervalOptions
                            .any((o) => o.minutes == intervalMinutes)
                        ? intervalMinutes
                        : 360,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Check Interval',
                      border: OutlineInputBorder(),
                    ),
                    items: watchIntervalOptions
                        .map(
                          (opt) => DropdownMenuItem(
                            value: opt.minutes,
                            child: Text(opt.label),
                          ),
                        )
                        .toList(),
                    onChanged: (val) {
                      if (val != null) {
                        setSheetState(() => intervalMinutes = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<DownloadEngine>(
                    initialValue: engine,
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
                        setSheetState(() => engine = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: subPathCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Target Subfolder (Optional)',
                      hintText: 'e.g. youtube/channels',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            final name = nameCtrl.text.trim();
                            final url = urlCtrl.text.trim();
                            if (name.isEmpty || url.isEmpty) return;
                            setSheetState(() => saving = true);
                            try {
                              final api = ref.read(apiClientProvider);
                              if (isEditing) {
                                await api.updateWatch(
                                  existing.id,
                                  name: name,
                                  url: url,
                                  engine: engine,
                                  targetSubPath: subPathCtrl.text.trim(),
                                  intervalMinutes: intervalMinutes,
                                );
                              } else {
                                await api.createWatch(
                                  name: name,
                                  url: url,
                                  engine: engine,
                                  targetSubPath: subPathCtrl.text.trim(),
                                  intervalMinutes: intervalMinutes,
                                );
                              }
                              if (!ctx.mounted) return;
                              Navigator.of(ctx).pop();
                              onSaved();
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
                    label: Text(
                      saving
                          ? 'Saving...'
                          : isEditing
                              ? 'Update Watch'
                              : 'Save Watch',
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

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../../core/models/dashboard_models.dart';
import '../../../core/theme/app_tokens.dart';
import 'dashboard_utils.dart';

class StorageBreakdownChart extends StatelessWidget {
  const StorageBreakdownChart({
    super.key,
    required this.storageStats,
  });

  final FileStorageStats storageStats;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final items =
        storageStats.byCategory.where((item) => item.bytes > 0).toList();

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Storage Breakdown',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: p.contentPrimary,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              '${formatBytes(storageStats.totalBytes)} across ${storageStats.fileCount} ${storageStats.fileCount == 1 ? 'file' : 'files'}',
              style: TextStyle(
                fontSize: 12,
                color: p.contentMuted,
              ),
            ),
            const SizedBox(height: 16),
            if (items.isEmpty)
              Container(
                height: 128,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.borderDefault),
                ),
                child: Text(
                  'No stored files yet.',
                  style: TextStyle(fontSize: 12, color: p.contentMuted),
                ),
              )
            else
              Row(
                children: [
                  SizedBox(
                    width: 112,
                    height: 112,
                    child: CustomPaint(
                      painter: _DonutPainter(
                        items: items,
                        totalBytes: storageStats.totalBytes,
                        palette: p,
                      ),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: items.map((entry) {
                        final pct = storageStats.totalBytes > 0
                            ? ((entry.bytes / storageStats.totalBytes) * 100)
                                .round()
                            : 0;
                        final dotColor = categoryColor(p, entry.category);
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 3),
                          child: Row(
                            children: [
                              Container(
                                width: 9,
                                height: 9,
                                decoration: BoxDecoration(
                                  color: dotColor,
                                  shape: BoxShape.circle,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  categoryLabel(entry.category),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: p.contentPrimary,
                                  ),
                                ),
                              ),
                              Text(
                                '${formatBytes(entry.bytes)} · $pct%',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: p.contentMuted,
                                ),
                              ),
                            ],
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _DonutPainter extends CustomPainter {
  const _DonutPainter({
    required this.items,
    required this.totalBytes,
    required this.palette,
  });

  final List<FileCategoryStorage> items;
  final int totalBytes;
  final AppPalette palette;

  @override
  void paint(Canvas canvas, Size size) {
    if (totalBytes <= 0 || items.isEmpty) return;

    final center = Offset(size.width / 2, size.height / 2);
    final radius = math.min(size.width, size.height) / 2 - 8;
    const strokeWidth = 16.0;
    final rect = Rect.fromCircle(center: center, radius: radius);

    var startAngle = -math.pi / 2;
    const gap = 0.04;

    for (final item in items) {
      final sweep = (item.bytes / totalBytes) * (2 * math.pi);
      if (sweep <= 0) continue;

      final adjustedSweep = items.length > 1 ? math.max(0.02, sweep - gap) : sweep;
      final paint = Paint()
        ..color = categoryColor(palette, item.category)
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeWidth
        ..strokeCap = StrokeCap.butt;

      canvas.drawArc(rect, startAngle, adjustedSweep, false, paint);
      startAngle += sweep;
    }
  }

  @override
  bool shouldRepaint(covariant _DonutPainter oldDelegate) {
    return oldDelegate.items != items || oldDelegate.totalBytes != totalBytes;
  }
}

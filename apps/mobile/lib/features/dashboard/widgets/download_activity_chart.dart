import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../../core/models/dashboard_models.dart';
import '../../../core/theme/app_tokens.dart';
import 'dashboard_utils.dart';

class DownloadActivityChart extends StatelessWidget {
  const DownloadActivityChart({
    super.key,
    required this.days,
    required this.series,
  });

  final int days;
  final List<DownloadActivityDay> series;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final totalInRange = series.fold<int>(0, (acc, item) => acc + item.total);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Download Activity',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Last $days days · $totalInRange total ${totalInRange == 1 ? 'job' : 'jobs'}',
                        style: TextStyle(
                          fontSize: 12,
                          color: p.contentMuted,
                        ),
                      ),
                    ],
                  ),
                ),
                Wrap(
                  spacing: 10,
                  children: [
                    _LegendDot(color: p.success, label: 'Done'),
                    _LegendDot(color: p.danger, label: 'Failed'),
                    _LegendDot(color: p.accent, label: 'Other'),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 16),
            if (totalInRange == 0)
              Container(
                height: 128,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.borderDefault),
                ),
                child: Text(
                  'No download activity in the last $days days.',
                  style: TextStyle(fontSize: 12, color: p.contentMuted),
                ),
              )
            else ...[
              SizedBox(
                height: 136,
                width: double.infinity,
                child: CustomPaint(
                  painter: _StackedBarPainter(
                    series: series,
                    completedColor: p.success,
                    failedColor: p.danger,
                    otherColor: p.accent,
                    gridColor: p.borderSubtle,
                  ),
                ),
              ),
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    series.isNotEmpty ? formatShortDate(series.first.date) : '',
                    style: TextStyle(fontSize: 10.5, color: p.contentMuted),
                  ),
                  Text(
                    series.length > 2
                        ? formatShortDate(series[series.length ~/ 2].date)
                        : '',
                    style: TextStyle(fontSize: 10.5, color: p.contentMuted),
                  ),
                  Text(
                    series.isNotEmpty ? formatShortDate(series.last.date) : '',
                    style: TextStyle(fontSize: 10.5, color: p.contentMuted),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _LegendDot extends StatelessWidget {
  const _LegendDot({
    required this.color,
    required this.label,
  });

  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 8,
          height: 8,
          decoration: BoxDecoration(
            color: color,
            borderRadius: BorderRadius.circular(2),
          ),
        ),
        const SizedBox(width: 4),
        Text(
          label,
          style: TextStyle(fontSize: 11, color: p.contentMuted),
        ),
      ],
    );
  }
}

class _StackedBarPainter extends CustomPainter {
  const _StackedBarPainter({
    required this.series,
    required this.completedColor,
    required this.failedColor,
    required this.otherColor,
    required this.gridColor,
  });

  final List<DownloadActivityDay> series;
  final Color completedColor;
  final Color failedColor;
  final Color otherColor;
  final Color gridColor;

  @override
  void paint(Canvas canvas, Size size) {
    if (series.isEmpty) return;

    final maxTotal = series.fold<int>(
      1,
      (prev, item) => math.max(prev, item.total),
    );

    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;

    for (var i = 0; i <= 2; i++) {
      final y = size.height * (i / 2);
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    final slotWidth = size.width / series.length;
    final barWidth = math.max(4.0, math.min(18.0, slotWidth * 0.58));

    for (var i = 0; i < series.length; i++) {
      final day = series[i];
      if (day.total <= 0) continue;

      final x = i * slotWidth + (slotWidth - barWidth) / 2;
      var currentBottom = size.height;

      void drawSegment(int count, Color color, {bool roundTop = false}) {
        if (count <= 0) return;
        final segHeight = (count / maxTotal) * (size.height - 6);
        final rect = Rect.fromLTWH(
          x,
          currentBottom - segHeight,
          barWidth,
          segHeight,
        );
        final paint = Paint()..color = color;
        if (roundTop) {
          canvas.drawRRect(
            RRect.fromRectAndCorners(
              rect,
              topLeft: const Radius.circular(4),
              topRight: const Radius.circular(4),
            ),
            paint,
          );
        } else {
          canvas.drawRect(rect, paint);
        }
        currentBottom -= segHeight;
      }

      final topIsOther = day.other > 0;
      final topIsFailed = !topIsOther && day.failed > 0;
      final topIsCompleted = !topIsOther && !topIsFailed;

      drawSegment(day.completed, completedColor, roundTop: topIsCompleted);
      drawSegment(day.failed, failedColor, roundTop: topIsFailed);
      drawSegment(day.other, otherColor, roundTop: topIsOther);
    }
  }

  @override
  bool shouldRepaint(covariant _StackedBarPainter oldDelegate) {
    return oldDelegate.series != series ||
        oldDelegate.completedColor != completedColor ||
        oldDelegate.failedColor != failedColor ||
        oldDelegate.otherColor != otherColor;
  }
}

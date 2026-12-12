import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_tokens.dart';

/// PrivateDL vector brand logo matching Web FE `AppLogo` (`logo.svg`).
class PrivateDlLogo extends StatelessWidget {
  const PrivateDlLogo({super.key, this.size = 38});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: const CustomPaint(painter: _PrivateDlLogoPainter()),
    );
  }
}

class _PrivateDlLogoPainter extends CustomPainter {
  const _PrivateDlLogoPainter();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 512.0, size.height / 512.0);

    // Download arrow with warm-to-cool linear gradient
    final arrowPath = Path()
      ..moveTo(224, 72)
      ..arcToPoint(const Offset(248, 48), radius: const Radius.circular(24))
      ..lineTo(264, 48)
      ..arcToPoint(const Offset(288, 72), radius: const Radius.circular(24))
      ..lineTo(288, 227)
      ..lineTo(343, 227)
      ..cubicTo(365, 227, 376, 254, 360, 270)
      ..lineTo(273, 357)
      ..arcToPoint(const Offset(239, 357), radius: const Radius.circular(24))
      ..lineTo(152, 270)
      ..cubicTo(136, 254, 147, 227, 169, 227)
      ..lineTo(224, 227)
      ..close();

    final arrowPaint = Paint()
      ..style = PaintingStyle.fill
      ..shader = ui.Gradient.linear(
        const Offset(150, 100),
        const Offset(350, 330),
        const [Color(0xFFF76F75), Color(0xFF32BDF0)],
      );
    canvas.drawPath(arrowPath, arrowPaint);

    // Left tray arc (#FBBF24)
    final leftTray = Path()
      ..moveTo(112, 326)
      ..lineTo(112, 389)
      ..cubicTo(112, 414, 132, 434, 157, 434)
      ..lineTo(256, 434);
    final leftTrayPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = const Color(0xFFFBBF24)
      ..strokeWidth = 42
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(leftTray, leftTrayPaint);

    // Right tray arc (#31CFA0)
    final rightTray = Path()
      ..moveTo(256, 434)
      ..lineTo(355, 434)
      ..cubicTo(380, 434, 400, 414, 400, 389)
      ..lineTo(400, 326);
    final rightTrayPaint = Paint()
      ..style = PaintingStyle.stroke
      ..color = const Color(0xFF31CFA0)
      ..strokeWidth = 42
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(rightTray, rightTrayPaint);

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Elevated centered card shell with ambient corner glows matching Web `LoginView`.
class AuthShell extends StatelessWidget {
  const AuthShell({
    super.key,
    required this.subtitle,
    required this.child,
    this.heading,
    this.footerText,
  });

  final String? heading;
  final String subtitle;
  final Widget child;
  final String? footerText;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      backgroundColor: p.canvas,
      body: Stack(
        fit: StackFit.expand,
        children: [
          IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: p.canvas,
                gradient: RadialGradient(
                  center: const Alignment(-0.64, -0.76),
                  radius: 0.95,
                  colors: [
                    p.accent.withValues(alpha: 0.16),
                    p.accent.withValues(alpha: 0.0),
                  ],
                ),
              ),
            ),
          ),
          IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0.70, 0.76),
                  radius: 0.90,
                  colors: [
                    p.info.withValues(alpha: 0.14),
                    p.info.withValues(alpha: 0.0),
                  ],
                ),
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 24,
                ),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 448),
                  child: Container(
                    padding: const EdgeInsets.all(24),
                    decoration: BoxDecoration(
                      color: p.elevated,
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(color: p.borderDefault),
                      boxShadow: [
                        BoxShadow(
                          color: p.canvas.withValues(alpha: 0.55),
                          blurRadius: 32,
                          offset: const Offset(0, 16),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Center(
                          child: Container(
                            width: 64,
                            height: 64,
                            decoration: BoxDecoration(
                              color: p.surface,
                              borderRadius: BorderRadius.circular(18),
                              border: Border.all(color: p.borderDefault),
                            ),
                            child: const Center(
                              child: PrivateDlLogo(size: 38),
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Text.rich(
                          TextSpan(
                            text: 'Private',
                            style: TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.w800,
                              letterSpacing: -0.6,
                              color: p.contentPrimary,
                            ),
                            children: [
                              TextSpan(
                                text: 'DL',
                                style: TextStyle(color: p.accent),
                              ),
                            ],
                          ),
                          textAlign: TextAlign.center,
                        ),
                        if (heading != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            heading!,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: p.contentPrimary,
                            ),
                          ),
                        ],
                        const SizedBox(height: 6),
                        Text(
                          subtitle,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 14,
                            height: 1.4,
                            color: p.contentSecondary,
                          ),
                        ),
                        const SizedBox(height: 24),
                        child,
                        if (footerText != null) ...[
                          const SizedBox(height: 24),
                          Container(
                            padding: const EdgeInsets.only(top: 16),
                            decoration: BoxDecoration(
                              border: Border(
                                top: BorderSide(color: p.borderSubtle),
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  Icons.verified_user_outlined,
                                  size: 16,
                                  color: p.accent,
                                ),
                                const SizedBox(width: 8),
                                Flexible(
                                  child: Text(
                                    footerText!,
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: p.contentMuted,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class AuthFieldLabel extends StatelessWidget {
  const AuthFieldLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: p.contentSecondary,
        ),
      ),
    );
  }
}

class AuthErrorBanner extends StatelessWidget {
  const AuthErrorBanner({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: p.danger.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.danger.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(Icons.error_outline, size: 16, color: p.danger),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontSize: 13,
                height: 1.35,
                color: p.danger,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class AuthPrimaryButton extends StatelessWidget {
  const AuthPrimaryButton({
    super.key,
    required this.label,
    required this.loading,
    required this.onPressed,
    this.icon,
  });

  final String label;
  final bool loading;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return SizedBox(
      height: 48,
      child: FilledButton(
        onPressed: loading ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: p.accent,
          foregroundColor: p.accentForeground,
          disabledBackgroundColor: p.accent.withValues(alpha: 0.5),
          disabledForegroundColor: p.accentForeground.withValues(alpha: 0.8),
          shape: const StadiumBorder(),
          textStyle: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
        ),
        child: loading
            ? SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: p.accentForeground,
                ),
              )
            : Row(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (icon != null) ...[
                    Icon(icon, size: 18),
                    const SizedBox(width: 8),
                  ],
                  Flexible(
                    child: Text(
                      label,
                      overflow: TextOverflow.ellipsis,
                      maxLines: 1,
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

InputDecoration authInputDecoration(
  BuildContext context, {
  required String hintText,
  IconData? prefixIcon,
  Widget? suffixIcon,
}) {
  final p = context.palette;
  return InputDecoration(
    hintText: hintText,
    hintStyle: TextStyle(color: p.contentSubtle, fontSize: 14),
    filled: true,
    fillColor: p.canvas,
    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
    prefixIcon: prefixIcon == null
        ? null
        : Icon(prefixIcon, size: 18, color: p.contentMuted),
    suffixIcon: suffixIcon,
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: p.borderDefault),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: p.borderDefault),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: p.accent, width: 1.5),
    ),
  );
}

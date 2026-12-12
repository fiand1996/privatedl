import 'dart:convert';

enum SseEventType {
  ping('ping'),
  systemNotice('system_notice'),
  userUpdated('user_updated'),
  userDeleted('user_deleted'),
  downloadQueued('download_queued'),
  downloadProgress('download_progress'),
  downloadCompleted('download_completed'),
  downloadFailed('download_failed'),
  downloadCancelled('download_cancelled'),
  filesChanged('files_changed'),
  unknown('unknown');

  const SseEventType(this.value);
  final String value;

  static SseEventType fromValue(String? raw) {
    return SseEventType.values.firstWhere(
      (e) => e.value == raw,
      orElse: () => SseEventType.unknown,
    );
  }
}

class SseEvent {
  const SseEvent({
    this.id,
    required this.event,
    required this.data,
    this.timestamp,
  });

  final String? id;
  final SseEventType event;
  final Map<String, dynamic> data;
  final String? timestamp;
}

class SseFrameParser {
  String? _eventId;
  String? _eventName;
  final List<String> _dataLines = [];

  SseEvent? addLine(String rawLine) {
    final line = rawLine.endsWith('\r')
        ? rawLine.substring(0, rawLine.length - 1)
        : rawLine;

    if (line.isEmpty) {
      return _flush();
    }

    if (line.startsWith(':')) {
      return null;
    }

    final colonIdx = line.indexOf(':');
    final field = colonIdx == -1 ? line : line.substring(0, colonIdx);
    var value = colonIdx == -1 ? '' : line.substring(colonIdx + 1);
    if (value.startsWith(' ')) {
      value = value.substring(1);
    }

    switch (field) {
      case 'id':
        _eventId = value;
      case 'event':
        _eventName = value;
      case 'data':
        _dataLines.add(value);
    }
    return null;
  }

  SseEvent? _flush() {
    final id = _eventId;
    final eventName = _eventName;
    final joinedData = _dataLines.join('\n');
    _eventId = null;
    _eventName = null;
    _dataLines.clear();

    if (joinedData.isEmpty) return null;

    try {
      final decoded = jsonDecode(joinedData);
      if (decoded is! Map<String, dynamic>) return null;

      final envelopeEvent = decoded['event'] as String?;
      final resolvedType = SseEventType.fromValue(eventName ?? envelopeEvent);
      final innerData = decoded['data'] is Map<String, dynamic>
          ? decoded['data'] as Map<String, dynamic>
          : decoded;

      return SseEvent(
        id: id ?? (decoded['id'] as String?),
        event: resolvedType,
        data: innerData,
        timestamp: decoded['timestamp'] as String?,
      );
    } catch (_) {
      return null;
    }
  }
}

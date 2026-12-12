import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../features/auth/auth_provider.dart';
import '../models/sse_models.dart';
import '../providers.dart';

class SseState {
  const SseState({this.connected = false});

  final bool connected;

  SseState copyWith({bool? connected}) {
    return SseState(connected: connected ?? this.connected);
  }
}

final sseProvider = NotifierProvider<SseNotifier, SseState>(SseNotifier.new);

class SseNotifier extends Notifier<SseState> with WidgetsBindingObserver {
  final _eventsController = StreamController<SseEvent>.broadcast();

  StreamSubscription<String>? _lineSub;
  CancelToken? _cancelToken;
  Timer? _reconnectTimer;
  bool _appActive = true;
  bool _connecting = false;
  int _retryAttempt = 0;
  int _connSeq = 0;

  static const _backoffSeconds = [2, 4, 8, 15, 30];

  Stream<SseEvent> get events => _eventsController.stream;

  @override
  SseState build() {
    WidgetsBinding.instance.addObserver(this);

    ref.listen<AuthState>(authProvider, (prev, next) {
      if (next.phase == AuthPhase.authenticated) {
        if (prev?.phase != AuthPhase.authenticated ||
            prev?.serverUrl != next.serverUrl ||
            prev?.user?.id != next.user?.id) {
          _retryAttempt = 0;
          _disconnect();
          _ensureConnected();
        }
      } else {
        _disconnect();
      }
    });

    ref.onDispose(() {
      WidgetsBinding.instance.removeObserver(this);
      _disconnect(updateState: false);
      _eventsController.close();
    });

    final auth = ref.read(authProvider);
    final api = ref.read(apiClientProvider);
    if (auth.phase == AuthPhase.authenticated && api.supportsSse) {
      Future.microtask(_ensureConnected);
    }

    return const SseState();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _appActive = true;
      _retryAttempt = 0;
      _ensureConnected();
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached ||
        state == AppLifecycleState.hidden) {
      _appActive = false;
      _disconnect();
    }
  }

  bool get _canConnect {
    if (!_appActive) return false;
    final auth = ref.read(authProvider);
    final api = ref.read(apiClientProvider);
    return auth.phase == AuthPhase.authenticated && api.supportsSse;
  }

  Future<void> _ensureConnected() async {
    if (_connecting || _lineSub != null || !_canConnect) return;
    _connecting = true;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;

    final seq = ++_connSeq;
    final cancelToken = CancelToken();
    _cancelToken = cancelToken;

    try {
      final api = ref.read(apiClientProvider);
      final response = await api.openSseStream(cancelToken: cancelToken);
      if (seq != _connSeq || !_canConnect) {
        cancelToken.cancel('stale');
        return;
      }

      final body = response.data;
      if (body == null) {
        _scheduleReconnect();
        return;
      }

      _retryAttempt = 0;
      state = state.copyWith(connected: true);

      final parser = SseFrameParser();
      _lineSub = body.stream
          .cast<List<int>>()
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .listen(
            (line) {
              final event = parser.addLine(line);
              if (event != null && !_eventsController.isClosed) {
                _eventsController.add(event);
              }
            },
            onError: (_) {
              if (seq == _connSeq) {
                _disconnect();
                _scheduleReconnect();
              }
            },
            onDone: () {
              if (seq == _connSeq) {
                _disconnect();
                _scheduleReconnect();
              }
            },
            cancelOnError: true,
          );
    } catch (_) {
      if (seq == _connSeq) {
        _disconnect();
        _scheduleReconnect();
      }
    } finally {
      _connecting = false;
    }
  }

  void _scheduleReconnect() {
    if (!_canConnect) return;
    _reconnectTimer?.cancel();
    final idx = _retryAttempt.clamp(0, _backoffSeconds.length - 1);
    final delay = Duration(seconds: _backoffSeconds[idx]);
    _retryAttempt++;
    _reconnectTimer = Timer(delay, _ensureConnected);
  }

  void _disconnect({bool updateState = true}) {
    _connSeq++;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _lineSub?.cancel();
    _lineSub = null;
    _cancelToken?.cancel('disconnect');
    _cancelToken = null;
    if (updateState && state.connected) {
      state = state.copyWith(connected: false);
    }
  }
}

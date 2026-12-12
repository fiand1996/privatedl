import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'network/api_client.dart';
import 'services/device_download_service.dart';
import 'storage/secure_store.dart';

final secureStorageProvider = Provider<SecureTokenStorage>((ref) {
  return SecureTokenStorage();
});

final deviceDownloadServiceProvider = Provider<DeviceDownloadService>((ref) {
  return const DeviceDownloadService();
});

final authExpiredSignalProvider = NotifierProvider<AuthExpiredNotifier, int>(
  AuthExpiredNotifier.new,
);

class AuthExpiredNotifier extends Notifier<int> {
  @override
  int build() => 0;

  void notifyExpired() => state = state + 1;
}

final apiClientProvider = Provider<PrivateDlApiClient>((ref) {
  final storage = ref.read(secureStorageProvider);
  return PrivateDlApiClient(
    storage: storage,
    onAuthExpired: () =>
        ref.read(authExpiredSignalProvider.notifier).notifyExpired(),
  );
});

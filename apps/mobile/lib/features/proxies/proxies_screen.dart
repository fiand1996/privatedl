import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/enums.dart';
import '../../../core/models/proxy_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';
import 'widgets/proxy_config_sheet.dart';
import 'widgets/proxy_form_sheet.dart';

class ProxiesScreen extends ConsumerStatefulWidget {
  const ProxiesScreen({super.key});

  @override
  ConsumerState<ProxiesScreen> createState() => _ProxiesScreenState();
}

class _ProxiesScreenState extends ConsumerState<ProxiesScreen> {
  ProxyRoutingConfig _config = ProxyRoutingConfig.defaults;
  List<ProxyRecord> _proxies = const [];
  bool _loading = true;
  bool _testingAll = false;
  String? _testingId;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _loadProxies(silent: false));
  }

  Future<void> _loadProxies({bool silent = false}) async {
    if (!silent && mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final res = await ref.read(apiClientProvider).listProxies();
      if (!mounted) return;
      setState(() {
        _config = res.config;
        _proxies = res.proxies;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (!silent) _error = e.toString();
      });
    }
  }

  Future<void> _testAll() async {
    setState(() => _testingAll = true);
    try {
      final res = await ref.read(apiClientProvider).testAllProxies();
      await _loadProxies(silent: true);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Tested ${res.testedCount}: ${res.healthyCount} healthy, ${res.unhealthyCount} unhealthy',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Test failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _testingAll = false);
    }
  }

  Future<void> _testOne(ProxyRecord proxy) async {
    setState(() => _testingId = proxy.id);
    try {
      final res = await ref.read(apiClientProvider).testProxy(proxy.id);
      if (!mounted) return;
      setState(() {
        _proxies = _proxies.map((p) => p.id == proxy.id ? res.proxy : p).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            res.ok
                ? 'Proxy healthy${res.exitIp != null ? ' · ${res.exitIp}' : ''}${res.latencyMs != null ? ' (${res.latencyMs}ms)' : ''}'
                : (res.error ?? 'Health check failed'),
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Test failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _testingId = null);
    }
  }

  Future<void> _toggleEnabled(ProxyRecord proxy) async {
    try {
      final updated = await ref
          .read(apiClientProvider)
          .updateProxy(proxy.id, enabled: !proxy.enabled);
      if (!mounted) return;
      setState(() {
        _proxies = _proxies.map((p) => p.id == proxy.id ? updated : p).toList();
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Update failed: $e')),
      );
    }
  }

  Future<void> _deleteProxy(ProxyRecord proxy) async {
    try {
      await ref.read(apiClientProvider).deleteProxy(proxy.id);
      if (!mounted) return;
      setState(() {
        _proxies = _proxies.where((p) => p.id != proxy.id).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Proxy deleted')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Delete failed: $e')),
      );
    }
  }

  ({String label, Color color}) _healthInfo(AppPalette p, ProxyRecord proxy) {
    if (proxy.isInCooldown) {
      return (label: 'Cooldown', color: p.warning);
    }
    switch (proxy.status) {
      case ProxyHealthStatus.healthy:
        return (label: 'Healthy', color: p.success);
      case ProxyHealthStatus.unhealthy:
        return (label: 'Unhealthy', color: p.danger);
      case ProxyHealthStatus.unknown:
        return (label: 'Untested', color: p.contentMuted);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final enabledCount = _proxies.where((pr) => pr.enabled).length;
    final healthyCount = _proxies
        .where((pr) =>
            pr.enabled &&
            pr.status == ProxyHealthStatus.healthy &&
            !pr.isInCooldown)
        .length;

    return Scaffold(
      floatingActionButton: FloatingActionButton(
        shape: const CircleBorder(),
        tooltip: 'Add Proxies',
        onPressed: () => showAddProxySheet(
          context: context,
          ref: ref,
          onAdded: () => _loadProxies(silent: true),
        ),
        child: const Icon(Icons.add),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
            child: Row(
              children: [
                Text(
                  'PROXY POOL (${_proxies.length})',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.6,
                    color: p.contentMuted,
                  ),
                ),
                const Spacer(),
                OutlinedButton.icon(
                  onPressed: () => showProxyConfigSheet(
                    context: context,
                    ref: ref,
                    currentConfig: _config,
                    onSaved: (updated) => setState(() => _config = updated),
                  ),
                  icon: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: _config.enabled ? p.success : p.contentMuted,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      const Icon(Icons.settings_outlined, size: 17),
                    ],
                  ),
                  label: Text(
                    _config.enabled ? '$healthyCount/$enabledCount' : 'Off',
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton.icon(
                  onPressed:
                      _testingAll || enabledCount == 0 ? null : _testAll,
                  icon: _testingAll
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.monitor_heart_outlined, size: 17),
                  label: Text(_testingAll ? 'Testing' : 'Test All'),
                ),
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => _loadProxies(silent: false),
              child: _loading && _proxies.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null && _proxies.isEmpty
                      ? ListView(
                          padding: const EdgeInsets.all(24),
                          children: [
                            Center(
                              child: Text(
                                _error!,
                                style: TextStyle(color: p.danger),
                              ),
                            ),
                          ],
                        )
                      : _proxies.isEmpty
                          ? ListView(
                              padding: const EdgeInsets.all(32),
                              children: [
                                const SizedBox(height: 56),
                                Icon(
                                  Icons.public_outlined,
                                  size: 56,
                                  color: p.contentMuted,
                                ),
                                const SizedBox(height: 16),
                                Text(
                                  'No proxies configured',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 17,
                                    fontWeight: FontWeight.w700,
                                    color: p.contentPrimary,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  'Tap "Add Proxies" to add HTTP/SOCKS proxies for automatic rotation.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: p.contentMuted,
                                  ),
                                ),
                              ],
                            )
                          : ListView.separated(
                              padding:
                                  const EdgeInsets.fromLTRB(12, 8, 12, 88),
                              itemCount: _proxies.length,
                              separatorBuilder: (_, _) =>
                                  const SizedBox(height: 8),
                              itemBuilder: (ctx, idx) {
                                final proxy = _proxies[idx];
                                final health = _healthInfo(p, proxy);
                                final isTesting = _testingId == proxy.id;
                                return Card(
                                  child: Padding(
                                    padding: const EdgeInsets.all(14),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                horizontal: 7,
                                                vertical: 2,
                                              ),
                                              decoration: BoxDecoration(
                                                color: health.color.withValues(
                                                  alpha: 0.14,
                                                ),
                                                borderRadius:
                                                    BorderRadius.circular(999),
                                              ),
                                              child: Text(
                                                health.label,
                                                style: TextStyle(
                                                  fontSize: 10.5,
                                                  fontWeight: FontWeight.w700,
                                                  color: health.color,
                                                ),
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                horizontal: 7,
                                                vertical: 2,
                                              ),
                                              decoration: BoxDecoration(
                                                color: (proxy.enabled
                                                        ? p.info
                                                        : p.contentMuted)
                                                    .withValues(alpha: 0.14),
                                                borderRadius:
                                                    BorderRadius.circular(999),
                                              ),
                                              child: Text(
                                                proxy.enabled
                                                    ? 'Enabled'
                                                    : 'Disabled',
                                                style: TextStyle(
                                                  fontSize: 10.5,
                                                  fontWeight: FontWeight.w700,
                                                  color: proxy.enabled
                                                      ? p.info
                                                      : p.contentMuted,
                                                ),
                                              ),
                                            ),
                                            if (proxy.lastLatencyMs != null) ...[
                                              const SizedBox(width: 6),
                                              Text(
                                                '${proxy.lastLatencyMs}ms',
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  color: p.contentMuted,
                                                ),
                                              ),
                                            ],
                                            const Spacer(),
                                            IconButton(
                                              tooltip: 'Test proxy',
                                              icon: isTesting
                                                  ? const SizedBox(
                                                      width: 16,
                                                      height: 16,
                                                      child:
                                                          CircularProgressIndicator(
                                                        strokeWidth: 2,
                                                      ),
                                                    )
                                                  : Icon(
                                                      Icons
                                                          .monitor_heart_outlined,
                                                      color: p.accent,
                                                      size: 20,
                                                    ),
                                              onPressed: isTesting
                                                  ? null
                                                  : () => _testOne(proxy),
                                            ),
                                            IconButton(
                                              tooltip: proxy.enabled
                                                  ? 'Disable'
                                                  : 'Enable',
                                              icon: Icon(
                                                proxy.enabled
                                                    ? Icons.toggle_on_rounded
                                                    : Icons.toggle_off_outlined,
                                                color: proxy.enabled
                                                    ? p.accent
                                                    : p.contentMuted,
                                                size: 26,
                                              ),
                                              onPressed: () =>
                                                  _toggleEnabled(proxy),
                                            ),
                                            IconButton(
                                              tooltip: 'Edit',
                                              icon: Icon(
                                                Icons.edit_outlined,
                                                color: p.contentMuted,
                                                size: 20,
                                              ),
                                              onPressed: () =>
                                                  showEditProxySheet(
                                                context: context,
                                                ref: ref,
                                                proxy: proxy,
                                                onSaved: (updated) {
                                                  setState(() {
                                                    _proxies = _proxies
                                                        .map((pr) =>
                                                            pr.id == proxy.id
                                                                ? updated
                                                                : pr)
                                                        .toList();
                                                  });
                                                },
                                              ),
                                            ),
                                            IconButton(
                                              tooltip: 'Delete',
                                              icon: Icon(
                                                Icons.delete_outline,
                                                color: p.danger,
                                                size: 20,
                                              ),
                                              onPressed: () =>
                                                  _deleteProxy(proxy),
                                            ),
                                          ],
                                        ),
                                        if (proxy.name != null &&
                                            proxy.name!.isNotEmpty) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            proxy.name!,
                                            style: TextStyle(
                                              fontSize: 14,
                                              fontWeight: FontWeight.w700,
                                              color: p.contentPrimary,
                                            ),
                                          ),
                                        ],
                                        const SizedBox(height: 4),
                                        Text(
                                          proxy.url,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 12,
                                            color: p.contentSecondary,
                                          ),
                                        ),
                                        if (proxy.lastError != null &&
                                            proxy.lastError!.isNotEmpty) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            proxy.lastError!,
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                              fontSize: 11,
                                              color: p.danger,
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
            ),
          ),
        ],
      ),
    );
  }
}

import 'dart:async';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import '../../core/theme/app_colors.dart';
import '../../core/constants/runtime_config.dart';
import '../../shared/services/firebase_service.dart';

/// Rastreamento somente de posição autorizada e recente. Não simula chegada,
/// não solicita localização do visualizador e não conclui pedidos.
class GpsScreen extends StatefulWidget {
  final String ctxKey;
  final String? deliveryId;
  final String? orderId;
  const GpsScreen({super.key, this.ctxKey = 'servico', this.deliveryId, this.orderId});

  @override
  State<GpsScreen> createState() => _GpsState();
}

class _GpsState extends State<GpsScreen> {
  Timer? _refreshTimer, _expiryTimer;
  bool _loading = false, _showMap = false;
  LatLng? _position;
  DateTime? _observedAt;
  String _message = 'Consultando rastreamento autorizado…';

  bool get _canQuery => RuntimeConfig.firebaseReady &&
      AuthService.uid != null && widget.orderId?.isNotEmpty == true;
  bool get _mapEnabled => RuntimeConfig.appEnv == 'prod' &&
      const bool.fromEnvironment('TRACKING_MAP_ENABLED') &&
      !RuntimeConfig.hasPlaceholderMaps;

  @override
  void initState() {
    super.initState();
    if (!_canQuery) {
      _message = 'Nenhum pedido vinculado ao rastreamento nesta tela.';
      return;
    }
    _refresh();
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) => _refresh());
  }

  String _reason(dynamic value) => const {
    'disabled': 'Rastreamento ainda não habilitado neste ambiente.',
    'marketplace_blocked': 'Entrega real do marketplace ainda não habilitada.',
    'order_inactive': 'Pedido não está ativo para rastreamento.',
    'not_linked': 'Ainda não há fonte de localização vinculada e validada.',
    'not_sharing': 'O responsável não está compartilhando localização.',
    'stale': 'Última localização indisponível ou desatualizada.',
  }[value] ?? 'Rastreamento indisponível.';

  Future<void> _refresh() async {
    if (_loading || !_canQuery || !mounted) return;
    _expiryTimer?.cancel();
    // Retira a posição anterior enquanto verifica autorização e validade novamente.
    setState(() { _loading = true; _position = null; _observedAt = null; _showMap = false; });
    try {
      final data = await FS.deliveryTracking(widget.orderId!, deliveryId: widget.deliveryId)
          .timeout(const Duration(seconds: 10));
      if (!mounted) return;
      final lat = data['lat'], lng = data['lng'], time = data['observedAt'];
      if (data['available'] == true && lat is num && lng is num && time is int &&
          lat.isFinite && lng.isFinite && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
          DateTime.now().millisecondsSinceEpoch - time <= 120000 &&
          time - DateTime.now().millisecondsSinceEpoch <= 5000) {
        setState(() {
          _position = LatLng(lat.toDouble(), lng.toDouble());
          _observedAt = DateTime.fromMillisecondsSinceEpoch(time);
          _message = 'Localização compartilhada e confirmada pelo servidor.';
        });
        final remaining = (time + 120000 - DateTime.now().millisecondsSinceEpoch).clamp(0, 120000).toInt();
        _expiryTimer = Timer(Duration(milliseconds: remaining), () {
          if (mounted) setState(() {
            _position = null; _observedAt = null; _showMap = false;
            _message = 'Última localização desatualizada. Atualize para consultar.';
          });
        });
      } else {
        setState(() => _message = _reason(data['reason']));
      }
    } catch (_) {
      if (mounted) setState(() => _message = 'Não foi possível consultar o rastreamento. Tente novamente.');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    _expiryTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pos = _position;
    final observed = _observedAt;
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(title: const Text('Acompanhamento do pedido')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Card(child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.location_on_outlined, color: AppColors.primary, size: 36),
            const SizedBox(height: 12),
            Text(_message, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
            if (_loading) const LinearProgressIndicator(),
            if (observed != null) ...[
              const SizedBox(height: 10),
              Text('Última atualização: ${TimeOfDay.fromDateTime(observed).format(context)}'),
              const Text('Tempo de chegada: indisponível.'),
            ],
            const SizedBox(height: 12),
            if (_canQuery) OutlinedButton.icon(
              onPressed: _loading ? null : _refresh,
              icon: const Icon(Icons.refresh),
              label: const Text('Atualizar'),
            ),
            if (pos != null && _mapEnabled)
              OutlinedButton.icon(
                icon: const Icon(Icons.map_outlined),
                label: Text(_showMap ? 'Ocultar mapa' : 'Abrir mapa'),
                onPressed: () => setState(() => _showMap = !_showMap),
              ),
            if (pos != null && !_mapEnabled)
              const Text('Visualização do mapa ainda não habilitada neste ambiente.'),
          ]),
        )),
        if (pos != null && _mapEnabled && _showMap)
          SizedBox(height: 300, child: GoogleMap(
            initialCameraPosition: CameraPosition(target: pos, zoom: 15),
            markers: {Marker(markerId: const MarkerId('confirmed-position'), position: pos)},
            myLocationEnabled: false, myLocationButtonEnabled: false,
            mapToolbarEnabled: false,
          )),
        const Padding(
          padding: EdgeInsets.all(12),
          child: Text('Esta tela não confirma entrega nem conclusão do serviço. Não apresenta rotas ou estimativas sem fonte confiável.'),
        ),
      ]),
    );
  }
}

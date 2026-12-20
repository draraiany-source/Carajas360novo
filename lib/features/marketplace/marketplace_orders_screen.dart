import 'package:flutter/material.dart';
import '../../core/constants/runtime_config.dart';
import '../../core/utils/firebase_bootstrap.dart';
import '../../core/security/order_policy.dart';
import '../../core/theme/app_colors.dart';
import '../../shared/services/firebase_service.dart';
import '../../shared/widgets/widgets.dart';

/// Consulta as reservas reais, sem misturar pedidos de prestação de serviços.
class MarketplaceOrdersScreen extends StatefulWidget {
  final String? storeId;
  const MarketplaceOrdersScreen({super.key, this.storeId});

  @override
  State<MarketplaceOrdersScreen> createState() => _MarketplaceOrdersState();
}

class _MarketplaceOrdersState extends State<MarketplaceOrdersScreen> {
  Stream<List<Map<String, dynamic>>>? _orders;
  final Set<String> _busy = {};
  String _filter = 'all';
  bool get _seller => widget.storeId != null;
  bool get _simulationAvailable => RuntimeConfig.firebaseReady &&
      FirebaseBootstrap.shouldUseEmulator &&
      CloudFn.projectId == 'demo-carajas360' &&
      const bool.fromEnvironment('MARKETPLACE_SIMULATION_ENABLED');


  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() {
    _orders = RuntimeConfig.firebaseReady
        ? FS.marketplaceOrdersStream(storeId: widget.storeId)
        : null;
  }

  String _status(dynamic s) {
    switch (s) {
      case 'pending': return 'Aguardando loja';
      case 'accepted': return 'Reserva aceita';
      case 'cancelled': return 'Cancelada';
      default: return 'Revisão necessária';
    }
  }

  String _money(dynamic cents) {
    if (cents is! int || cents < 0) return 'Valor indisponível';
    return PaySvc.fmt(cents / 100);
  }

  Future<void> _action(String id, String action) async {
    if (_busy.contains(id)) return;
    setState(() => _busy.add(id));
    try {
      if (action != 'accept') {
        final confirm = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
          title: Text(action == 'decline' ? 'Recusar reserva?' : 'Cancelar reserva?'),
          content: const Text('O estoque reservado será devolvido uma única vez. Nenhum pagamento será realizado.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Voltar')),
            TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Confirmar')),
          ],
        ));
        if (confirm != true || !mounted) return;
      }
      final result = await FS.marketplaceOrderAction(id, action);
      if (!mounted) return;
      if (result['ok'] != true) {
        snack(context, 'Confirmação indisponível. Consulte o estado da reserva.', bg: AppColors.error);
        return;
      }
      snack(context, result['status'] == 'accepted' ? 'Reserva aceita.' : 'Reserva cancelada.', bg: AppColors.secondary);
    } on CloudCallException catch (e) {
      if (mounted) snack(context, e.message, bg: AppColors.error);
    } catch (_) {
      if (mounted) snack(context, 'Não foi possível confirmar. Consulte o estado atualizado e tente novamente.', bg: AppColors.error);
    } finally {
      if (mounted) setState(() => _busy.remove(id));
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: AppColors.background,
    appBar: AppBar(title: Text(_seller ? 'Pedidos da loja' : 'Minhas reservas')),
    body: _orders == null
        ? const Center(child: Text('Ambiente de pedidos indisponível.'))
        : StreamBuilder<List<Map<String, dynamic>>>(
          stream: _orders,
          builder: (_, snap) {
            if (snap.hasError) {
              return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Text('Não foi possível carregar as reservas.'),
                TextButton(onPressed: () => setState(_load), child: const Text('Tentar novamente')),
              ]));
            }
            if (!snap.hasData) return const Center(child: CircularProgressIndicator());
            final all = snap.data!;
            final items = all.where((o) => _filter == 'all' || o['status'] == _filter).toList();
            return ListView(padding: const EdgeInsets.all(16), children: [
              const Text('Últimos 100 pedidos. Reservas não representam faturamento; pagamento e entrega indisponíveis nesta homologação.'),
              if (_seller) Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text('Aguardando: ${all.where((o) => o['status'] == 'pending').length}  |  Aceitas: ${all.where((o) => o['status'] == 'accepted').length}'),
              ),
              Wrap(spacing: 8, children: [
                for (final f in {'all':'Todas','pending':'Aguardando','accepted':'Aceitas','cancelled':'Canceladas'}.entries)
                  ChoiceChip(label: Text(f.value), selected: _filter == f.key,
                    onSelected: (_) => setState(() => _filter = f.key)),
              ]),
              if (items.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Center(child: Text('Nenhuma reserva neste filtro.'))),
              for (final o in items) _orderCard(o),
            ]);
          },
        ),
  );

  Widget _orderCard(Map<String, dynamic> o) {
    final id = o['id'] as String;
    final pending = o['status'] == 'pending';
    final actionable = (pending || o['status'] == 'accepted')
        && o['paymentStatus'] == 'unpaid' && o['inventoryStatus'] == 'reserved';
    final busy = _busy.contains(id);
    final lines = o['items'] is List ? o['items'] as List : const [];
    return Card(child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(o['title']?.toString() ?? 'Reserva', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
        SelectableText('Pedido: $id', style: const TextStyle(fontSize: 11)),
        Text(_status(o['status'])),
        const Divider(),
        for (final l in lines)
          if (l is Map) Text('${l['qty']} × ${l['name']} — ${_money(l['lineCents'])}'),
        Text('Total: ${_money(o['totalCents'])}', style: const TextStyle(fontWeight: FontWeight.bold)),
        Text(o['paymentStatus'] == 'unpaid' ? 'Não pago' : 'Estado financeiro exige conferência'),
        if (actionable) Wrap(spacing: 6, children: [
          if (_seller && pending) ElevatedButton(
            onPressed: busy ? null : () => _action(id, 'accept'), child: const Text('Aceitar')),
          TextButton(
            onPressed: busy ? null : () => _action(id, _seller && pending ? 'decline' : 'cancel'),
            child: Text(_seller && pending ? 'Recusar' : 'Cancelar')),
        ]),
        if (_simulationAvailable)
          OutlinedButton.icon(
            icon: const Icon(Icons.science_outlined),
            label: const Text('Simulação financeira (teste)'),
            onPressed: busy ? null : () => showDialog<void>(
              context: context,
              builder: (_) => _MarketplaceSimulationDialog(orderId: id, seller: _seller),
            ),
          ),
        if (_simulationAvailable)
          OutlinedButton.icon(
            icon: const Icon(Icons.local_shipping_outlined),
            label: const Text('Logística fictícia'),
            onPressed: busy ? null : () => showDialog<void>(
              context: context, builder: (_) => MarketplaceFulfillmentDialog(orderId: id)),
          ),
        if (busy) const LinearProgressIndicator(),
      ]),
    ));
  }
}

// Não solicita dados de cartão, chave Pix, saldo ou dados bancários.
class _MarketplaceSimulationDialog extends StatefulWidget {
  final String orderId;
  final bool seller;
  const _MarketplaceSimulationDialog({required this.orderId, required this.seller});
  @override
  State<_MarketplaceSimulationDialog> createState() => _MarketplaceSimulationDialogState();
}

class _MarketplaceSimulationDialogState extends State<_MarketplaceSimulationDialog> {
  Map<String, dynamic>? _state;
  bool _eligible = false, _busy = false, _loaded = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _call('status');
  }

  Future<void> _call(String action, {String? method}) async {
    if (_busy) return;
    setState(() { _busy = true; _error = null; });
    try {
      final result = await CloudFn.call('simulateMarketplacePayment', {
        'orderId': widget.orderId, 'action': action,
        if (method != null) 'method': method,
      });
      if (!mounted) return;
      if (result['simulated'] != true || result['ok'] != true) {
        throw StateError('Resposta de simulação inválida.');
      }
      setState(() {
        _state = result['state'] is Map ? Map<String, dynamic>.from(result['state'] as Map) : null;
        _eligible = result['orderEligible'] == true;
        _loaded = true;
      });
    } on CloudCallException catch (e) {
      if (mounted) setState(() { _error = e.message; _loaded = false; });
    } catch (_) {
      if (mounted) setState(() { _error = 'Não foi possível confirmar a simulação. Atualize o estado.'; _loaded = false; });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _money(dynamic cents) => cents is int ? PaySvc.fmt(cents / 100) : '—';
  String _label(dynamic status) => const {
    'pending': 'Aguardando resultado fictício',
    'approved': 'Aprovado ficticiamente',
    'declined': 'Recusado ficticiamente',
    'settled': 'Repasse fictício registrado',
    'reversed': 'Estorno fictício registrado',
  }[status] ?? 'Não iniciado';

  @override
  Widget build(BuildContext context) {
    final s = _state;
    final status = s?['status'];
    return AlertDialog(
      title: const Text('Simulação financeira'),
      content: SingleChildScrollView(child: Column(
        mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Somente teste local. Nenhum valor será cobrado, transferido ou creditado.'),
          if (_busy) const LinearProgressIndicator(),
          if (_error != null) Text(_error!, style: const TextStyle(color: AppColors.error)),
          if (_loaded) ...[
            const SizedBox(height: 12),
            Text(_label(status), style: const TextStyle(fontWeight: FontWeight.bold)),
            if (s != null) ...[
              Text('Total fictício: ${_money(s['grossCents'])}'),
              Text('Comissão de teste: ${_money(s['commissionCents'])}'),
              Text('Líquido de teste: ${_money(s['sellerCents'])}'),
              Text('Repasse simulado: ${_money(s['simulatedPayoutCents'])}'),
              if (status == 'reversed')
                Text('Estorno simulado: ${_money(s['simulatedReversalCents'])}'),
            ],
            if (!_eligible) const Text('Reserva não está apta a simular pagamento ou repasse.'),
            if (!_busy) Wrap(spacing: 8, runSpacing: 4, children: [
              if (_eligible && s == null && !widget.seller) ...[
                OutlinedButton(onPressed: () => _call('start', method: 'pix'), child: const Text('PIX fictício')),
                OutlinedButton(onPressed: () => _call('start', method: 'card'), child: const Text('Cartão fictício')),
              ],
              if (_eligible && status == 'pending' && !widget.seller) ...[
                OutlinedButton(onPressed: () => _call('approve'), child: const Text('Simular aprovação')),
                OutlinedButton(onPressed: () => _call('decline'), child: const Text('Simular recusa')),
              ],
              if (_eligible && status == 'approved' && widget.seller)
                OutlinedButton(onPressed: () => _call('settle'), child: const Text('Simular repasse após recebimento')),
              if (status == 'approved' || status == 'settled')
                OutlinedButton(onPressed: () => _call('reverse'), child: const Text('Simular estorno')),
            ]),
          ],
        ],
      )),
      actions: [
        TextButton(onPressed: _busy ? null : () => _call('status'), child: const Text('Atualizar')),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Fechar')),
      ],
    );
  }
}

/// Painel exclusivamente de teste. O servidor determina o papel a cada chamada.
class MarketplaceFulfillmentDialog extends StatefulWidget {
  final String? orderId;
  const MarketplaceFulfillmentDialog({super.key, this.orderId});

  @override
  State<MarketplaceFulfillmentDialog> createState() => _MarketplaceFulfillmentDialogState();
}

class _MarketplaceFulfillmentDialogState extends State<MarketplaceFulfillmentDialog> {
  final _reference = TextEditingController();
  final _driver = TextEditingController();
  Map<String, dynamic>? _state;
  bool _busy = false, _loaded = false, _eligible = false;
  String? _role, _error, _loadedId;

  @override
  void initState() {
    super.initState();
    _reference.text = widget.orderId ?? '';
    if (widget.orderId != null) _call('status');
  }

  @override
  void dispose() {
    _reference.dispose(); _driver.dispose();
    super.dispose();
  }

  Future<void> _call(String action, {String? mode}) async {
    final orderId = _reference.text.trim();
    if (_busy || orderId.isEmpty) return;
    if (action != 'status' && orderId != _loadedId) return;
    setState(() { _busy = true; _error = null; });
    try {
      final result = await CloudFn.call('simulateMarketplaceFulfillment', {
        'orderId': orderId, 'action': action, if (mode != null) 'mode': mode,
        if (action == 'assign') 'driverId': _driver.text.trim(),
      });
      if (!mounted) return;
      if (result['ok'] != true || result['simulated'] != true) throw StateError('Resposta inválida');
      setState(() {
        _state = result['state'] is Map ? Map<String, dynamic>.from(result['state'] as Map) : null;
        _role = result['role']?.toString(); _eligible = result['eligible'] == true;
        _loadedId = orderId; _loaded = true;
      });
    } on CloudCallException catch (e) {
      if (mounted) setState(() { _error = e.message; _loaded = false; });
    } catch (_) {
      if (mounted) setState(() { _error = 'Confirmação indisponível. Atualize o pedido.'; _loaded = false; });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _status(dynamic v) => const {
    'requested':'Solicitada', 'preparing':'Em preparação', 'ready':'Pronta',
    'assigned':'Entregador atribuído', 'driver_accepted':'Entregador aceitou',
    'in_transit':'Em trânsito', 'arrived':'Chegou ao destino',
    'handed_off':'Retirada registrada', 'completed':'Recebimento confirmado', 'cancelled':'Cancelada',
  }[v] ?? 'Não iniciada';

  Widget _button(String action, String label) =>
    OutlinedButton(onPressed: _busy ? null : () => _call(action), child: Text(label));

  @override
  Widget build(BuildContext context) {
    final s = _state;
    final status = s?['status'], mode = s?['mode'];
    final buyer = _role == 'buyer', seller = _role == 'seller', driver = _role == 'driver';
    return AlertDialog(
      title: const Text('Logística fictícia'),
      content: SingleChildScrollView(child: Column(
        mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Teste local sem entrega, localização ou pagamento reais.'),
          if (widget.orderId == null) TextField(
            controller: _reference, enabled: !_busy,
            decoration: const InputDecoration(labelText: 'ID da reserva fictícia'),
            onChanged: (_) => setState(() { _loaded = false; _state = null; _role = null; }),
          ),
          if (_busy) const LinearProgressIndicator(),
          if (_error != null) Text(_error!, style: const TextStyle(color: AppColors.error)),
          if (_loaded) ...[
            const SizedBox(height: 8),
            Text(_status(status), style: const TextStyle(fontWeight: FontWeight.bold)),
            if (mode != null) Text(mode == 'pickup' ? 'Retirada fictícia' : 'Entrega fictícia'),
            if (!_eligible) const Text('Avanço bloqueado: reserva ou pagamento fictício indisponível.'),
            if (_eligible && !_busy) ...[
              if (s == null && buyer) Wrap(spacing: 8, children: [
                OutlinedButton(onPressed: () => _call('request', mode: 'pickup'), child: const Text('Simular retirada')),
                OutlinedButton(onPressed: () => _call('request', mode: 'delivery'), child: const Text('Simular entrega')),
              ]),
              if (seller && status == 'requested') _button('prepare', 'Preparar'),
              if (seller && status == 'preparing') _button('ready', 'Marcar pronta'),
              if (seller && status == 'ready' && mode == 'pickup') _button('handoff', 'Simular retirada'),
              if (seller && status == 'ready' && mode == 'delivery') ...[
                TextField(controller: _driver, decoration: const InputDecoration(labelText: 'UID do entregador fictício')),
                _button('assign', 'Atribuir entregador'),
              ],
              if (driver && status == 'assigned') _button('accept_driver', 'Aceitar entrega'),
              if (driver && status == 'driver_accepted') _button('collect', 'Simular coleta'),
              if (driver && status == 'in_transit') _button('arrive', 'Simular chegada'),
              if (buyer && (status == 'handed_off' || status == 'arrived')) _button('confirm', 'Confirmar recebimento fictício'),
            ],
            if (!_busy && (buyer || seller) && s != null && status != 'completed' && status != 'cancelled')
              _button('cancel', 'Cancelar logística fictícia'),
            if (s?['events'] is List) ...[
              const Divider(),
              const Text('Histórico de etapas', style: TextStyle(fontWeight: FontWeight.bold)),
              for (final e in s!['events'] as List)
                if (e is Map) Text(const {
                  'request':'Solicitação','prepare':'Preparação','ready':'Pronta','assign':'Atribuição',
                  'accept_driver':'Aceite do entregador','collect':'Coleta','arrive':'Chegada',
                  'handoff':'Retirada','confirm':'Recebimento','cancel':'Cancelamento'
                }[e['action']] ?? 'Etapa registrada'),
            ],
          ],
        ],
      )),
      actions: [
        TextButton(onPressed: _busy ? null : () => _call('status'), child: const Text('Consultar / atualizar')),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Fechar')),
      ],
    );
  }
}

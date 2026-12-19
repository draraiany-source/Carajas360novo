import 'package:flutter/material.dart';
import '../../core/constants/runtime_config.dart';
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
        if (busy) const LinearProgressIndicator(),
      ]),
    ));
  }
}

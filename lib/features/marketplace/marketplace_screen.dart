import 'dart:async';
import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/constants/app_assets.dart';
import '../../core/constants/app_constants.dart';
import '../../core/constants/runtime_config.dart';
import '../../core/utils/firebase_bootstrap.dart';
import '../../core/security/order_policy.dart';
import '../../shared/models/models.dart';
import '../../shared/services/firebase_service.dart';
import '../../shared/widgets/widgets.dart';
import '../wallet/wallet_screen.dart';
import 'marketplace_orders_screen.dart';

class MarketProduct {
  final String id, name, emoji, category, store;
  final double price, rating;
  final int stock;
  final String storeId;
  MarketProduct(
      {required this.id,
      required this.name,
      required this.emoji,
      required this.category,
      required this.price,
      required this.store,
      required this.rating, this.stock = 0, this.storeId = ''});
}

class MarketplaceScreen extends StatefulWidget {
  const MarketplaceScreen({super.key});
  @override
  State<MarketplaceScreen> createState() => _MarketState();
}

class _MarketState extends State<MarketplaceScreen> {
  int _cat = 0;
  final Map<String, int> _cart = {};
  bool _paying = false;
  String? _requestKey, _fingerprint, _pendingBuyer;
  Map<String, dynamic>? _pendingCheckout;
  bool _catalogError = false;
  StreamSubscription<List<ProductModel>>? _prodSub;

  @override
  void initState() {
    super.initState();
    // Produtos anunciados por lojas (Firestore) somam-se ao catálogo local.
    if (!RuntimeConfig.firebaseReady) return;
    _prodSub = FS.productsStream().listen((list) {
      if (!mounted) return;
      setState(() {
        _catalogError = false;
        _storeProducts = list
          .map((p) => MarketProduct(
                id: p.id,
                name: p.name,
                emoji: p.emoji ?? '📦',
                category: p.category,
                price: p.finalPrice,
                store: p.storeName,
                rating: p.rating,
                stock: p.stock, storeId: p.storeId,
              ))
          .toList();
      });
    }, onError: (_) { if (mounted) setState(() => _catalogError = true); });
  }

  @override
  void dispose() {
    _prodSub?.cancel();
    super.dispose();
  }

  static const _cats = [
    {'id': 'all', 'name': 'Todos', 'emoji': '🏪'},
    {'id': 'market', 'name': 'Mercado', 'emoji': '🛒'},
    {'id': 'pharmacy', 'name': 'Farmácia', 'emoji': '💊'},
    {'id': 'pet', 'name': 'Pet Shop', 'emoji': '🐾'},
    {'id': 'materials', 'name': 'Materiais', 'emoji': '🔩'},
    {'id': 'food', 'name': 'Refeições', 'emoji': '🍔'},
    {'id': 'agro', 'name': 'Agro', 'emoji': '🌾'},
    {'id': 'machines', 'name': 'Máquinas', 'emoji': '🚜'},
    {'id': 'tools', 'name': 'Ferramentas', 'emoji': '🧰'},
  ];

  final _products = [
    MarketProduct(
        id: 'p1',
        name: 'Arroz Tipo 1 5kg',
        emoji: '🌾',
        category: 'market',
        price: 22.90,
        store: 'SuperMarket',
        rating: 4.8),
    MarketProduct(
        id: 'p2',
        name: 'Feijão Carioca 1kg',
        emoji: '🫘',
        category: 'market',
        price: 8.50,
        store: 'SuperMarket',
        rating: 4.6),
    MarketProduct(
        id: 'p3',
        name: 'Óleo de Soja 900ml',
        emoji: '🫙',
        category: 'market',
        price: 6.90,
        store: 'SuperMarket',
        rating: 4.5),
    MarketProduct(
        id: 'p4',
        name: 'Frango Inteiro 2kg',
        emoji: '🍗',
        category: 'market',
        price: 18.90,
        store: 'FrigoFresh',
        rating: 4.7),
    MarketProduct(
        id: 'p6',
        name: 'Dipirona 500mg c/10',
        emoji: '💊',
        category: 'pharmacy',
        price: 3.50,
        store: 'FarmaTop',
        rating: 4.9),
    MarketProduct(
        id: 'p7',
        name: 'Paracetamol 750mg c/10',
        emoji: '💊',
        category: 'pharmacy',
        price: 4.20,
        store: 'FarmaTop',
        rating: 4.8),
    MarketProduct(
        id: 'p8',
        name: 'Ração Golden 1kg',
        emoji: '🐕',
        category: 'pet',
        price: 29.90,
        store: 'PetShopMais',
        rating: 4.9),
    MarketProduct(
        id: 'p9',
        name: 'Areia Higiênica 4kg',
        emoji: '🐱',
        category: 'pet',
        price: 18.50,
        store: 'PetShopMais',
        rating: 4.7),
    MarketProduct(
        id: 'p10',
        name: 'Cimento CP-II 50kg',
        emoji: '🏗️',
        category: 'materials',
        price: 32.90,
        store: 'ConstBela',
        rating: 4.6),
    MarketProduct(
        id: 'p11',
        name: 'Tinta Látex Branca 18L',
        emoji: '🎨',
        category: 'materials',
        price: 89.90,
        store: 'ConstBela',
        rating: 4.8),
    MarketProduct(
        id: 'p12',
        name: 'X-Burger Artesanal',
        emoji: '🍔',
        category: 'food',
        price: 28.90,
        store: 'Burguer 99',
        rating: 4.9),
    MarketProduct(
        id: 'p13',
        name: 'Pizza 8 Fatias',
        emoji: '🍕',
        category: 'food',
        price: 45.90,
        store: 'PizzaHouse',
        rating: 4.7),
    // ── Agro, máquinas e ferramentas (empresas do segmento) ──
    MarketProduct(
        id: 'p14',
        name: 'Semente de Milho 60k',
        emoji: '🌽',
        category: 'agro',
        price: 890.00,
        store: 'AgroCampo',
        rating: 4.8),
    MarketProduct(
        id: 'p15',
        name: 'Adubo NPK 20-05-20 50kg',
        emoji: '🌱',
        category: 'agro',
        price: 189.90,
        store: 'AgroCampo',
        rating: 4.7),
    MarketProduct(
        id: 'p16',
        name: 'Herbicida Seletivo 5L',
        emoji: '🧪',
        category: 'agro',
        price: 349.00,
        store: 'RuralMax',
        rating: 4.6),
    MarketProduct(
        id: 'p17',
        name: 'Arame Farpado 500m',
        emoji: '🚧',
        category: 'agro',
        price: 429.00,
        store: 'RuralMax',
        rating: 4.8),
    MarketProduct(
        id: 'p18',
        name: 'Sal Mineral Bovino 30kg',
        emoji: '🐄',
        category: 'agro',
        price: 98.00,
        store: 'AgroCampo',
        rating: 4.9),
    MarketProduct(
        id: 'p19',
        name: 'Pneu Trator 18.4-34',
        emoji: '🛞',
        category: 'machines',
        price: 3290.00,
        store: 'MáquinaSul',
        rating: 4.7),
    MarketProduct(
        id: 'p20',
        name: 'Bico Pulverizador (kit 20)',
        emoji: '💨',
        category: 'machines',
        price: 279.90,
        store: 'MáquinaSul',
        rating: 4.6),
    MarketProduct(
        id: 'p21',
        name: 'Filtro Óleo Colheitadeira',
        emoji: '🔩',
        category: 'machines',
        price: 156.00,
        store: 'PeçasAgro',
        rating: 4.8),
    MarketProduct(
        id: 'p22',
        name: 'Motobomba 3CV',
        emoji: '⚙️',
        category: 'machines',
        price: 1290.00,
        store: 'PeçasAgro',
        rating: 4.7),
    MarketProduct(
        id: 'p23',
        name: 'Roçadeira Lateral 43cc',
        emoji: '🌿',
        category: 'tools',
        price: 899.00,
        store: 'FerraTop',
        rating: 4.8),
    MarketProduct(
        id: 'p24',
        name: 'Máquina de Solda 200A',
        emoji: '🔥',
        category: 'tools',
        price: 749.00,
        store: 'FerraTop',
        rating: 4.9),
    MarketProduct(
        id: 'p25',
        name: 'Gerador 5,5 kVA',
        emoji: '🔌',
        category: 'tools',
        price: 3490.00,
        store: 'FerraTop',
        rating: 4.7),
  ];

  /// Produtos publicados por lojas no Firestore, mesclados ao catálogo
  /// local. Preenchido pelo stream em initState.
  List<MarketProduct> _storeProducts = const [];

  List<MarketProduct> get _allProducts => RuntimeConfig.showLabeledDemo ? _products : _storeProducts;

  List<MarketProduct> get _filtered {
    final cat = _cats[_cat]['id'];
    return cat == 'all'
        ? _allProducts
        : _allProducts.where((p) => p.category == cat).toList();
  }

  int get _totalItems => _cart.values.fold(0, (s, q) => s + q);
  double get _totalPrice => _cart.entries.fold(0.0, (s, e) {
        final p = _allProducts.firstWhere((p) => p.id == e.key,
            orElse: () => MarketProduct(
                id: '',
                name: '',
                emoji: '',
                category: '',
                price: 0,
                store: '',
                rating: 0));
        return s + (p.price * e.value);
      });

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: AppColors.background,
        body: CustomScrollView(slivers: [
          SliverToBoxAdapter(
              child: GradHeader(
                  gradient: AppGradients.secondary,
                  child: Column(children: [
                    Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('🛒 MercadoConecta',
                                    style: TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w900,
                                        fontSize: 22)),
                                Text('Catálogo e reservas de produtos',
                                    style: TextStyle(
                                        color: Colors.white70, fontSize: 12))
                              ]),
                          Row(children: [
                            if (_totalItems > 0)
                              Stack(children: [
                                GestureDetector(
                                    onTap: () => Navigator.pushNamed(
                                        context, Routes.stores),
                                    child: Container(
                                        width: 42,
                                        height: 42,
                                        margin: const EdgeInsets.only(right: 8),
                                        decoration: BoxDecoration(
                                            color:
                                                Colors.white.withOpacity(0.25),
                                            borderRadius:
                                                BorderRadius.circular(12)),
                                        child: const Icon(
                                            Icons.storefront_rounded,
                                            color: Colors.white))),
                                GestureDetector(
                                    onTap: _checkout,
                                    child: Container(
                                        width: 42,
                                        height: 42,
                                        decoration: BoxDecoration(
                                            color: Colors.white,
                                            borderRadius:
                                                BorderRadius.circular(12)),
                                        child: const Icon(
                                            Icons.shopping_cart_rounded,
                                            color: AppColors.secondary))),
                                Positioned(
                                    top: 0,
                                    right: 0,
                                    child: Container(
                                        width: 18,
                                        height: 18,
                                        decoration: const BoxDecoration(
                                            color: AppColors.error,
                                            shape: BoxShape.circle),
                                        alignment: Alignment.center,
                                        child: Text('$_totalItems',
                                            style: const TextStyle(
                                                color: Colors.white,
                                                fontSize: 10,
                                                fontWeight: FontWeight.w800)))),
                              ]),
                            if (_totalItems > 0) const SizedBox(width: 8),
                            GestureDetector(
                                onTap: () => Navigator.pop(context),
                                child: Container(
                                    width: 38,
                                    height: 38,
                                    decoration: BoxDecoration(
                                        color: Colors.white.withOpacity(0.2),
                                        borderRadius:
                                            BorderRadius.circular(11)),
                                    child: const Icon(
                                        Icons.arrow_back_ios_new_rounded,
                                        color: Colors.white,
                                        size: 18))),
                          ]),
                        ]),
                    const SizedBox(height: 14),
                    const AppSearchBar(hint: 'Buscar produtos, lojas...'),
                    const SizedBox(height: 10),
                    Row(children: [
                      const Icon(Icons.delivery_dining_rounded,
                          color: Colors.white70, size: 16),
                      const SizedBox(width: 6),
                      Text('Entrega: 30-60 min  •  Grátis acima de R\$ 50',
                          style: TextStyle(
                              color: Colors.white.withOpacity(0.8),
                              fontSize: 11,
                              fontWeight: FontWeight.w600))
                    ]),
                  ]))),
          SliverToBoxAdapter(
              child: Container(
                  color: AppColors.white,
                  child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 10),
                      child: Row(
                          children: List.generate(_cats.length, (i) {
                        final c = _cats[i];
                        final sel = _cat == i;
                        return GestureDetector(
                            onTap: () => setState(() => _cat = i),
                            child: AnimatedContainer(
                                duration: const Duration(milliseconds: 200),
                                margin: const EdgeInsets.only(right: 8),
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 14, vertical: 8),
                                decoration: BoxDecoration(
                                    color: sel
                                        ? AppColors.secondary
                                        : AppColors.background,
                                    borderRadius: BorderRadius.circular(20),
                                    border: Border.all(
                                        color: sel
                                            ? AppColors.secondary
                                            : AppColors.border)),
                                child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Text(c['emoji']!,
                                          style: const TextStyle(fontSize: 15)),
                                      const SizedBox(width: 6),
                                      Text(c['name']!,
                                          style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w700,
                                              color: sel
                                                  ? Colors.white
                                                  : AppColors.textDark))
                                    ])));
                      }))))),
          if (RuntimeConfig.firebaseReady)
            SliverToBoxAdapter(child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: OutlinedButton.icon(
                icon: const Icon(Icons.receipt_long_outlined),
                label: const Text('Minhas reservas'),
                onPressed: () => Navigator.push(context, MaterialPageRoute(
                    builder: (_) => const MarketplaceOrdersScreen())),
              ),
            )),
          if (RuntimeConfig.firebaseReady && FirebaseBootstrap.shouldUseEmulator &&
              CloudFn.projectId == 'demo-carajas360' &&
              const bool.fromEnvironment('MARKETPLACE_SIMULATION_ENABLED'))
            SliverToBoxAdapter(child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: OutlinedButton.icon(
                icon: const Icon(Icons.local_shipping_outlined),
                label: const Text('Entregador — teste local'),
                onPressed: () => showDialog<void>(context: context,
                    builder: (_) => const MarketplaceFulfillmentDialog()),
              ),
            )),
          if (_catalogError || _filtered.isEmpty)
            SliverToBoxAdapter(child: Padding(
              padding: const EdgeInsets.all(20),
              child: Text(_catalogError ? 'Não foi possível atualizar o catálogo. Tente novamente.' : 'Nenhum produto disponível nesta categoria.',
                textAlign: TextAlign.center),
            )),
          SliverPadding(
              padding: const EdgeInsets.all(16),
              sliver: SliverGrid(
                delegate: SliverChildBuilderDelegate((_, i) {
                  final p = _filtered[i];
                  final qty = _cart[p.id] ?? 0;
                  return Container(
                      decoration: AppDecorations.card(r: 16),
                      padding: const EdgeInsets.all(12),
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                                mainAxisAlignment:
                                    MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(p.emoji,
                                      style: const TextStyle(fontSize: 36)),
                                  if (p.storeId.isNotEmpty) StreamBuilder<bool>(
                                    stream: FS.isProductFavoriteStream(p.id),
                                    builder: (_, snap) {
                                      final isFav = snap.data ?? false;
                                      return GestureDetector(
                                        onTap: () async {
                                          await FS.toggleProductFavorite(p.id);
                                        },
                                        child: Icon(
                                            isFav
                                                ? Icons.favorite_rounded
                                                : Icons.favorite_border_rounded,
                                            color: isFav
                                                ? AppColors.error
                                                : AppColors.textHint,
                                            size: 20),
                                      );
                                    },
                                  ),
                                ]),
                            const SizedBox(height: 6),
                            Text(p.name,
                                style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 12,
                                    color: AppColors.textDark),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis),
                            const SizedBox(height: 2),
                            Text(p.store,
                                style: const TextStyle(
                                    fontSize: 10, color: AppColors.textLight)),
                            Text(p.storeId.isEmpty ? 'Demonstração' : 'Estoque: ${p.stock}',
                                style: const TextStyle(fontSize: 10, color: AppColors.textLight)),
                            const Spacer(),
                            Row(children: [
                              const Icon(Icons.star_rounded,
                                  color: AppColors.warning, size: 12),
                              Text(' ${p.rating}',
                                  style: const TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w700))
                            ]),
                            const SizedBox(height: 6),
                            Text(PaySvc.fmt(p.price),
                                style: const TextStyle(
                                    fontWeight: FontWeight.w900,
                                    fontSize: 14,
                                    color: AppColors.secondary)),
                            const SizedBox(height: 8),
                            qty == 0
                                ? SizedBox(
                                    width: double.infinity,
                                    height: 32,
                                    child: ElevatedButton(
                                        onPressed: p.storeId.isEmpty || p.stock < 1 || _paying || _pendingCheckout != null ? null : () =>
                                            setState(() => _cart[p.id] = 1),
                                        style: ElevatedButton.styleFrom(
                                            backgroundColor:
                                                AppColors.secondary,
                                            padding: EdgeInsets.zero,
                                            shape: RoundedRectangleBorder(
                                                borderRadius:
                                                    BorderRadius.circular(10))),
                                        child: const Text('+ Adicionar',
                                            style: TextStyle(
                                                fontSize: 11,
                                                fontWeight: FontWeight.w700,
                                                color: Colors.white))))
                                : Row(children: [
                                    GestureDetector(
                                        onTap: _paying || _pendingCheckout != null ? null : () => setState(() {
                                              if (qty > 1)
                                                _cart[p.id] = qty - 1;
                                              else
                                                _cart.remove(p.id);
                                            }),
                                        child: Container(
                                            width: 30,
                                            height: 30,
                                            decoration: BoxDecoration(
                                                color: AppColors.background,
                                                borderRadius:
                                                    BorderRadius.circular(8)),
                                            alignment: Alignment.center,
                                            child: const Icon(Icons.remove,
                                                size: 16,
                                                color: AppColors.textDark))),
                                    Expanded(
                                        child: Text('$qty',
                                            textAlign: TextAlign.center,
                                            style: const TextStyle(
                                                fontWeight: FontWeight.w800,
                                                fontSize: 15))),
                                    GestureDetector(
                                        onTap: qty >= p.stock || p.storeId.isEmpty || _paying || _pendingCheckout != null ? null : () => setState(
                                            () => _cart[p.id] = qty + 1),
                                        child: Container(
                                            width: 30,
                                            height: 30,
                                            decoration: BoxDecoration(
                                                color: AppColors.secondary,
                                                borderRadius:
                                                    BorderRadius.circular(8)),
                                            alignment: Alignment.center,
                                            child: const Icon(Icons.add,
                                                size: 16,
                                                color: Colors.white))),
                                  ]),
                          ]));
                }, childCount: _filtered.length),
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    mainAxisSpacing: 12,
                    crossAxisSpacing: 12,
                    childAspectRatio: 0.65),
              )),
        ]),
        bottomNavigationBar: _totalItems > 0
            ? Container(
                decoration: BoxDecoration(color: AppColors.white, boxShadow: [
                  BoxShadow(
                      color: Colors.black.withOpacity(0.1),
                      blurRadius: 20,
                      offset: const Offset(0, -4))
                ]),
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 32),
                child: ElevatedButton(
                    onPressed: _paying ? null : _checkout,
                    style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.secondary,
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14))),
                    child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Container(
                              padding: const EdgeInsets.all(6),
                              decoration: BoxDecoration(
                                  color: Colors.white.withOpacity(0.2),
                                  borderRadius: BorderRadius.circular(8)),
                              child: Text('$_totalItems',
                                  style: const TextStyle(
                                      color: Colors.white,
                                      fontWeight: FontWeight.w800,
                                      fontSize: 13))),
                          const Text('Finalizar pedido',
                              style: TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w800,
                                  fontSize: 15)),
                          Text(PaySvc.fmt(_totalPrice),
                              style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w900,
                                  fontSize: 15)),
                        ])),
              )
            : null,
      );

  Future<void> _checkout() async {
    if (_paying) return;
    if (_cart.isEmpty) {
      snack(context, 'Seu carrinho está vazio. Adicione produtos.');
      return;
    }
    if (AuthService.uid == null) {
      snack(context, 'Entre na sua conta para reservar produtos.', bg: AppColors.error);
      return;
    }
    if (_pendingCheckout != null) {
      if (_pendingBuyer != AuthService.uid) {
        snack(context, 'Entre na conta original para conferir a reserva.', bg: AppColors.error);
        return;
      }
      setState(() => _paying = true);
      try { await _sendReservation(); }
      finally { if (mounted) setState(() => _paying = false); }
      return;
    }
    final selected = Map<String, int>.from(_cart);
    final byId = {for (final p in _storeProducts) p.id: p};
    final candidates = selected.keys.map((id) => byId[id]).toList();
    if (_catalogError || candidates.any((p) => p == null || p.storeId.isEmpty ||
        p.stock < selected[p.id]! || !p.price.isFinite || p.price <= 0)) {
      final clear = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
        title: const Text('Carrinho precisa ser atualizado'),
        content: const Text('Há produtos indisponíveis ou sem estoque. Limpe o carrinho para escolher novamente.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Voltar')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Limpar carrinho')),
        ],
      ));
      if (clear == true && mounted) setState(() { _cart.clear(); _requestKey = null; _fingerprint = null; });
      return;
    }
    final products = candidates.cast<MarketProduct>();
    if (products.map((p) => p.storeId).toSet().length != 1) {
      snack(context, 'Finalize os produtos de uma loja por vez. Ajuste o carrinho.', bg: AppColors.error);
      return;
    }
    final totalCents = products.fold<int>(0, (sum, p) => sum + (p.price * 100).round() * selected[p.id]!);
    final entries = selected.entries.toList()..sort((a,b) => a.key.compareTo(b.key));
    final fingerprint = '${AuthService.uid}:${entries.map((e) => '${e.key}:${e.value}').join(',')}:$totalCents';
    if (_fingerprint != fingerprint || _requestKey == null) {
      _fingerprint = fingerprint;
      _requestKey = '${DateTime.now().microsecondsSinceEpoch}_${Random.secure().nextInt(1 << 30)}';
    }
    setState(() => _paying = true);
    try {
      final confirm = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
        title: const Text('Reservar pedido'),
        content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final p in products) Text('${selected[p.id]} × ${p.name} — ${PaySvc.fmt(p.price * selected[p.id]!)}'),
          const Divider(),
          Text('Total: ${PaySvc.fmt(totalCents / 100)}', style: const TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          const Text('Reserva sem cobrança. A retirada/entrega e o pagamento ainda não estão disponíveis nesta homologação.'),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Voltar')),
          ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Confirmar reserva')),
        ],
      ));
      if (confirm != true || !mounted) return;
      _pendingBuyer = AuthService.uid;
      _pendingCheckout = {
        'items': selected, 'expectedTotalCents': totalCents, 'requestKey': _requestKey,
      };
      await _sendReservation();
    } finally {
      if (mounted) setState(() => _paying = false);
    }
  }
  Future<void> _sendReservation() async {
    try {
      final response = await FS.createCartOrder(_pendingCheckout!);
      if (!mounted) return;
      if (response['orderId'] is! String) {
        snack(context, 'Resposta incompleta. Toque para conferir a mesma reserva.', bg: AppColors.error);
        return;
      }
      setState(() {
        _cart.clear(); _requestKey = null; _fingerprint = null;
        _pendingCheckout = null; _pendingBuyer = null;
      });
      snack(context, response['status'] == 'cancelled'
          ? 'Reserva cancelada. Consulte seus pedidos.'
          : 'Pedido reservado. Nenhuma cobrança realizada.', bg: AppColors.secondary);
    } on CloudCallException catch (e) {
      if (!mounted) return;
      if (['failed-precondition','invalid-argument','permission-denied','already-exists'].contains(e.code)) {
        setState(() { _pendingCheckout = null; _pendingBuyer = null; _requestKey = null; _fingerprint = null; });
        snack(context, e.message, bg: AppColors.error);
      } else {
        snack(context, 'Confirmação incerta. Toque novamente para conferir a mesma reserva.', bg: AppColors.error);
      }
    } catch (_) {
      if (mounted) snack(context, 'Confirmação incerta. Toque novamente para conferir a mesma reserva.', bg: AppColors.error);
    }
  }

}

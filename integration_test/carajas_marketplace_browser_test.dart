import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:servico_conecta/core/constants/app_constants.dart';
import 'package:servico_conecta/core/constants/runtime_config.dart';
import 'package:servico_conecta/core/theme/app_theme.dart';
import 'package:servico_conecta/core/utils/firebase_bootstrap.dart';
import 'package:servico_conecta/features/marketplace/marketplace_screen.dart';
import 'package:servico_conecta/features/marketplace/store_screen.dart';
import 'package:servico_conecta/shared/services/firebase_service.dart';

Future<void> waitFor(WidgetTester tester, Finder f) async {
  final limit = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(limit)) {
    await tester.pump(const Duration(milliseconds: 200));
    final error = tester.takeException();
    if (error != null) fail('Erro Flutter: $error');
    if (f.evaluate().isNotEmpty) return;
  }
  fail('Elemento não encontrado: $f');
}
Future<void> tap(WidgetTester tester, Finder f) async {
  await waitFor(tester, f);
  await tester.ensureVisible(f);
  await tester.pump(const Duration(milliseconds: 300));
  expect(f.hitTestable(), findsOneWidget);
  await tester.tap(f);
  await tester.pump(const Duration(milliseconds: 300));
}
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('Chrome: catálogo, busca, reserva e cancelamento no Firebase demo', (tester) async {
    expect(kIsWeb, isTrue);
    expect(RuntimeConfig.appEnv, 'local');
    expect(FirebaseBootstrap.shouldUseEmulator, isTrue);
    await FirebaseBootstrap.initialize();
    final auth = FirebaseAuth.instance;
    final db = FirebaseFirestore.instance;
    expect(auth.app.options.projectId, 'demo-carajas360');
    expect(db.app.options.projectId, 'demo-carajas360');
    RuntimeConfig.firebaseReady = true;
    expect(auth.currentUser, isNull);
    // Fixtures reais do ambiente descartável, sem credenciais oficiais.
    final suffix = DateTime.now().microsecondsSinceEpoch;
    const password = 'SenhaQA123!';
    final seller = await auth.createUserWithEmailAndPassword(
      email: 'seller.$suffix@example.test', password: password);
    final sellerId = seller.user!.uid;
    await db.collection('users').doc(sellerId).set({'type':'company','name':'Loja QA'});
    final store = 'store-$suffix';
    await db.collection('stores').doc(store).set({
      'ownerId': sellerId, 'name':'Loja QA', 'totalProducts':0, 'active':true,
    });
    final a = await CloudFn.call('saveMarketplaceProduct', {
      'storeId':store,'name':'Sabonete QA','category':'market','price':10,'stock':2,
    });
    await CloudFn.call('saveMarketplaceProduct', {
      'storeId':store,'name':'Toalha QA','category':'market','price':20,'stock':2,
    });
    final product = a['productId'] as String;
    await auth.signOut();
    final buyer = await auth.createUserWithEmailAndPassword(
      email: 'buyer.$suffix@example.test', password: password);
    final buyerId = buyer.user!.uid;
    await db.collection('users').doc(buyerId).set({'type':'client','name':'Cliente QA'});

    await tester.pumpWidget(MaterialApp(theme: AppTheme.light,
      home: const MarketplaceScreen(),
      routes: {Routes.stores: (_) => const StoresListScreen()},
    ));
    await waitFor(tester, find.text('Sabonete QA'));
    expect(find.text('Toalha QA'), findsOneWidget);
    expect(find.text('Lojas'), findsOneWidget);
    expect(find.text('Carrinho (0)'), findsOneWidget);
    expect(find.textContaining('30-60 min'), findsNothing);
    final search = find.byWidgetPredicate((w)=>w is TextField &&
        w.decoration?.hintText=='Buscar produtos, lojas...');
    await tester.ensureVisible(search);
    await tester.enterText(search,'Sabonete');
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Toalha QA'), findsNothing);
    expect(find.text('Sabonete QA'), findsOneWidget);
    await tap(tester, find.widgetWithText(ElevatedButton,'+ Adicionar'));
    expect(find.text('Carrinho (1)'), findsOneWidget);
    await tap(tester, find.text('Finalizar pedido'));
    await tap(tester, find.text('Confirmar reserva'));
    await waitFor(tester, find.text('Pedido reservado. Nenhuma cobrança realizada.'));
    final orders = await db.collection('orders').where('clientId',isEqualTo:buyerId).get();
    expect(orders.docs.length,1);
    final order = orders.docs.single;
    expect(order.data()['paymentStatus'],'unpaid');
    expect(order.data()['totalCents'],1000);
    expect((await db.collection('products').doc(product).get()).data()?['stock'],1);
    await tap(tester, find.text('Minhas reservas'));
    await waitFor(tester, find.text('Aguardando loja'));
    expect(find.text('Não pago'), findsOneWidget);
    await tap(tester, find.text('Cancelar'));
    await tap(tester, find.text('Confirmar'));
    await waitFor(tester, find.text('Cancelada'));
    final cancelled = (await order.reference.get()).data()!;
    expect(cancelled['status'],'cancelled');
    expect(cancelled['inventoryStatus'],'released');
    expect((await db.collection('products').doc(product).get()).data()?['stock'],2);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
    await auth.signOut();
  }, timeout: const Timeout(Duration(minutes: 5)));
}

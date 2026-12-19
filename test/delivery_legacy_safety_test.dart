import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:servico_conecta/core/constants/app_constants.dart';
import 'package:servico_conecta/features/support/support_screens.dart';

void main() {
  testWidgets('entregas sem fonte validada não oferecem pedido ou ganhos fictícios', (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: const DeliveryScreen(),
      routes: {
        Routes.myOrders: (_) => const Scaffold(body: Text('Destino pedidos')),
        Routes.marketplace: (_) => const Scaffold(body: Text('Destino marketplace')),
      },
    ));
    await tester.pumpAndSettle();
    expect(find.text('Solicitação de entrega indisponível'), findsOneWidget);
    expect(find.textContaining('12 min'), findsNothing);
    expect(find.textContaining('Solicitar entrega agora'), findsNothing);
    await tester.tap(find.text('Entregar'));
    await tester.pumpAndSettle();
    expect(find.text('Despacho de entregas indisponível'), findsOneWidget);
    expect(find.text('Aceitar'), findsNothing);
    expect(find.textContaining('R\$86'), findsNothing);
    expect(find.byType(Switch), findsNothing);
    await tester.tap(find.text('Histórico'));
    await tester.pumpAndSettle();
    expect(find.text('Histórico de entregas indisponível'), findsOneWidget);
    expect(find.textContaining('#4521'), findsNothing);
    await tester.tap(find.text('Meus pedidos'));
    await tester.pumpAndSettle();
    expect(find.text('Destino pedidos'), findsOneWidget);
    Navigator.of(tester.element(find.text('Destino pedidos'))).pop();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Receber'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Abrir marketplace'));
    await tester.pumpAndSettle();
    expect(find.text('Destino marketplace'), findsOneWidget);
  });
}

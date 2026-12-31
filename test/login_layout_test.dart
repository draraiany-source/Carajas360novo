import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:servico_conecta/core/theme/app_theme.dart';
import 'package:servico_conecta/features/auth/auth_screen.dart';

void main() {
  for (final size in [const Size(390, 844), const Size(1280, 720)]) {
    testWidgets('Login responsivo: ${size.width} x ${size.height}', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(MaterialApp(theme: AppTheme.light, home: const LoginScreen()));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Enviar código SMS'), findsOneWidget);
      await tester.ensureVisible(find.text('E-mail'));
      await tester.tap(find.text('E-mail'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      final enter = find.widgetWithText(ElevatedButton, 'Entrar');
      expect(enter, findsOneWidget);
      await tester.ensureVisible(enter);
      await tester.pumpAndSettle();
      expect(enter.hitTestable(), findsOneWidget);
      await tester.ensureVisible(find.text('Esqueci a senha'));
      await tester.pumpAndSettle();
      expect(find.text('Esqueci a senha').hitTestable(), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.ensureVisible(find.text('Celular'));
      await tester.tap(find.text('Celular'));
      await tester.pumpAndSettle();
      expect(find.text('Enviar código SMS'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
}

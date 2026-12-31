import 'dart:ui' show PlatformDispatcher;
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:servico_conecta/main.dart' as app;
import 'package:servico_conecta/core/constants/runtime_config.dart';
import 'package:servico_conecta/core/utils/firebase_bootstrap.dart';
import 'package:servico_conecta/features/auth/auth_screen.dart';

final _flutterDiagnostics = <String>[];

String _details(Object error) =>
    '$error\nPrimeiros erros originais:\n${_flutterDiagnostics.join('\n---\n')}';

Future<void> waitFor(WidgetTester tester, Finder finder) async {
  final until = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(until)) {
    await tester.pump(const Duration(milliseconds: 200));
    final error = tester.takeException();
    if (error != null) {
      fail('Erro Flutter ao aguardar $finder: ${_details(error)}');
    }
    if (finder.evaluate().isNotEmpty) return;
  }
  fail('Elemento não apareceu: $finder');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('Chrome: login e recuperação com Auth e Firestore demo', (tester) async {
    expect(kIsWeb, isTrue);
    expect(RuntimeConfig.appEnv, 'local');
    expect(FirebaseBootstrap.shouldUseEmulator, isTrue);
    final flutterHandler = FlutterError.onError;
    final platformHandler = PlatformDispatcher.instance.onError;
    try {
      await app.main();
    } finally {
      FlutterError.onError = flutterHandler;
      PlatformDispatcher.instance.onError = platformHandler;
    }
    // Preserve the integration binding's error handler. Record the original
    // exception before the framework coalesces multiple errors into a count.
    _flutterDiagnostics.clear();
    FlutterError.onError = (details) {
      if (_flutterDiagnostics.length < 4) {
        final stack = details.stack?.toString().split('\n').take(8).join('\n');
        final message = details.exceptionAsString();
        _flutterDiagnostics.add(
          '${message.length > 900 ? message.substring(0, 900) : message}\n$stack',
        );
      }
      flutterHandler?.call(details);
    };
    addTearDown(() {
      FlutterError.onError = flutterHandler;
      PlatformDispatcher.instance.onError = platformHandler;
    });
    expect(RuntimeConfig.firebaseReady, isTrue, reason: 'Não aceitar modo de demonstração como sucesso.');
    final auth = FirebaseAuth.instance;
    expect(auth.app.options.projectId, 'demo-carajas360');
    expect(FirebaseFirestore.instance.app.options.projectId, 'demo-carajas360');
    expect(auth.currentUser, isNull, reason: 'Chrome deve usar uma sessão nova.');
    await waitFor(tester, find.byType(OnboardingScreen));
    await tester.tap(find.text('Pular'));
    await waitFor(tester, find.byType(LoginScreen));
    await tester.tap(find.text('E-mail'));
    final emailField = find.byWidgetPredicate((w) =>
        w is TextField && w.decoration?.hintText == 'seu@email.com');
    final passField = find.byWidgetPredicate((w) =>
        w is TextField && w.decoration?.hintText == 'Senha');
    await waitFor(tester, emailField);
    // Fixture exclusiva do emulador; cadastro pela interface será outro teste.
    final email = 'qa.browser.${DateTime.now().microsecondsSinceEpoch}@example.test';
    const pass = 'SenhaQA123!';
    final fixture = await auth.createUserWithEmailAndPassword(email: email, password: pass);
    final uid = fixture.user!.uid;
    await FirebaseFirestore.instance.collection('users').doc(uid).set({
      'name': 'Cliente QA Browser', 'email': email, 'phone': '11999998888',
      'cpf': '12345678901', 'city': 'Canaã dos Carajás', 'state': 'PA',
      'type': 'client', 'termsAccepted': true,
    });
    await auth.signOut();
    expect(auth.currentUser, isNull);
    // Prova independente da fixture; não substitui o login pela interface.
    final preflight = await auth.signInWithEmailAndPassword(email: email, password: pass);
    expect(preflight.user?.uid, uid, reason: 'Firebase Auth demo deve aceitar a própria fixture.');
    await auth.signOut();
    expect(auth.currentUser, isNull);
    await tester.ensureVisible(emailField);
    await tester.enterText(emailField, email);
    await tester.ensureVisible(find.text('Esqueci a senha'));
    await tester.tap(find.text('Esqueci a senha'));
    await waitFor(tester, find.text('E-mail de recuperação enviado!'));
    debugPrint('PASS_BROWSER: solicitação de recuperação recebida pelo Auth demo (nenhum e-mail real).');
    await tester.ensureVisible(passField);
    await tester.enterText(passField, 'SenhaErrada123!');
    await tester.ensureVisible(find.widgetWithText(ElevatedButton,'Entrar'));
    await tester.tap(find.widgetWithText(ElevatedButton,'Entrar'));
    await waitFor(tester, find.text('E-mail ou senha incorretos.'));
    expect(auth.currentUser, isNull);
    expect(find.byType(LoginScreen), findsOneWidget);
    debugPrint('PASS_BROWSER: senha incorreta rejeitada na interface.');
    // Não tocar através do SnackBar nem com o botão fora da área visível.
    final wrong = find.text('E-mail ou senha incorretos.');
    final snackUntil = DateTime.now().add(const Duration(seconds: 15));
    while (wrong.evaluate().isNotEmpty && DateTime.now().isBefore(snackUntil)) {
      await tester.pump(const Duration(milliseconds: 250));
    }
    expect(wrong, findsNothing, reason: 'Mensagem anterior precisa desaparecer.');
    await tester.ensureVisible(passField);
    // Repreenche ambos os campos e confere os próprios controllers.
    await tester.ensureVisible(emailField);
    await tester.enterText(emailField, email);
    await tester.ensureVisible(passField);
    await tester.enterText(passField, pass);
    await tester.pump();
    expect(tester.widget<TextField>(emailField).controller?.text == email, isTrue,
        reason: 'Campo e-mail mantém a entrada.');
    expect(tester.widget<TextField>(passField).controller?.text == pass, isTrue,
        reason: 'Campo senha mantém a entrada correta (sem expor valor).');
    final enter = find.widgetWithText(ElevatedButton,'Entrar');
    await tester.ensureVisible(enter);
    await tester.pumpAndSettle();
    expect(enter.hitTestable(), findsOneWidget, reason: 'Botão de login deve receber toque.');
    await tester.tap(enter);
    final authUntil = DateTime.now().add(const Duration(seconds: 30));
    while (auth.currentUser == null && DateTime.now().isBefore(authUntil)) {
      await tester.pump(const Duration(milliseconds: 200));
      final error = tester.takeException();
      if (error != null) fail('Erro Flutter após login: ${_details(error)}');
      for (final message in [
        'E-mail ou senha incorretos.',
        'Não foi possível entrar. Tente novamente.',
        'Preencha todos os campos',
        'Digite um e-mail válido',
      ]) {
        if (find.text(message).evaluate().isNotEmpty) {
          fail('Interface rejeitou a nova tentativa: $message');
        }
      }
    }
    expect(auth.currentUser?.uid, uid, reason: 'Credencial correta precisa autenticar antes da navegação.');
    await waitFor(tester, find.byType(app.MainNav));
    expect(auth.currentUser?.uid, uid);
    final profile = await FirebaseFirestore.instance.collection('users').doc(uid).get();
    expect(profile.data()?['email'], email);
    debugPrint('PASS_BROWSER: login pela interface, tela principal e perfil persistido.');
    await auth.signOut();
  }, timeout: const Timeout(Duration(minutes: 4)));
}

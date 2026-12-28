import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:servico_conecta/core/theme/app_colors.dart';
import 'package:servico_conecta/features/profile/plans_screen.dart';
import 'package:servico_conecta/features/profile/profile_screens.dart';
import 'package:servico_conecta/features/support/support_screens.dart';
import 'package:servico_conecta/features/tia/central_360_ai.dart';
import 'package:servico_conecta/shared/services/firebase_service.dart';

bool _isPurpleColor(Color c) {
  final r = (c.r * 255.0).round();
  final g = (c.g * 255.0).round();
  final b = (c.b * 255.0).round();
  return b > g + 35 && r > g + 20;
}

void main() {
  test('Identidade visual: nenhum tom roxo em AppColors ou AppGradients', () {
    final colors = <Color>[
      AppColors.primary,
      AppColors.primaryLight,
      AppColors.primaryMid,
      AppColors.primarySoft,
      AppColors.secondary,
      AppColors.secondaryLight,
      AppColors.success,
      AppColors.warning,
      AppColors.error,
      AppColors.info,
      AppColors.health,
      AppColors.delivery,
      AppColors.navy,
      AppColors.purple,
      AppColors.teal,
      AppColors.orange,
      AppColors.gold,
      AppColors.yellow,
      AppColors.yellowDeep,
      AppColors.sidebar,
      ...AppGradients.splash.colors,
      ...AppGradients.primary.colors,
      ...AppGradients.hero.colors,
      ...AppGradients.secondary.colors,
      ...AppGradients.health.colors,
      ...AppGradients.delivery.colors,
      ...AppGradients.purple.colors,
      ...AppGradients.pix.colors,
      ...AppGradients.dark.colors,
      ...AppGradients.gold.colors,
      ...AppGradients.authHero.colors,
    ];
    for (final c in colors) {
      expect(
        _isPurpleColor(c),
        isFalse,
        reason: 'Cor roxa proibida detectada: $c',
      );
    }
  });

  test('Edição de dados da empresa remove campos protegidos e preserva dados editáveis', () {
    final sanitized = FS.sanitizeCompanyProfilePatch({
      'name': 'Carajás Engenharia Ltda',
      'city': 'Canaã dos Carajás',
      'state': 'PA',
      'categories': ['eletricista', 'pedreiro'],
      'verified': true,
      'active': false,
      'plan': 'premium',
      'ownerId': 'attacker',
      'teamSize': 999,
      'createdAt': '2020-01-01',
    });

    expect(sanitized['name'], 'Carajás Engenharia Ltda');
    expect(sanitized['city'], 'Canaã dos Carajás');
    expect(sanitized['state'], 'PA');
    expect(sanitized['categories'], ['eletricista', 'pedreiro']);
    expect(sanitized.containsKey('verified'), isFalse);
    expect(sanitized.containsKey('active'), isFalse);
    expect(sanitized.containsKey('plan'), isFalse);
    expect(sanitized.containsKey('ownerId'), isFalse);
    expect(sanitized.containsKey('teamSize'), isFalse);
    expect(sanitized.containsKey('createdAt'), isFalse);
  });

  test('Planos comerciais expõem exatamente as 5 modalidades sem preços definitivos', () {
    expect(kDefaultCommercialPlans.length, 5);
    final names = kDefaultCommercialPlans.map((p) => p.name).toList();
    expect(names, [
      'Gratuito',
      'Profissional',
      'Empresarial',
      'Premium',
      'Publicidade e destaque regional',
    ]);
    for (final p in kDefaultCommercialPlans) {
      expect(p.summary.contains('R\$'), isFalse);
      for (final f in p.features) {
        expect(f.contains('R\$'), isFalse);
      }
    }
  });

  testWidgets('PlansScreen renderiza as 5 modalidades sem preços definitivos em múltiplos tamanhos', (tester) async {
    for (final size in const [
      Size(375, 667), // iPhone SE
      Size(393, 851), // Android
      Size(768, 1024), // Tablet
      Size(1440, 900), // Desktop
    ]) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        const MaterialApp(home: Scaffold(body: PlansScreen())),
      );
      await tester.pump();

      expect(find.text('Gratuito'), findsOneWidget);
      expect(find.text('Profissional'), findsOneWidget);
      expect(find.textContaining('R\$ 49,90'), findsNothing);
      expect(find.textContaining('R\$ 99,90'), findsNothing);
      expect(find.textContaining('R\$ 149,90'), findsNothing);
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('Central360AiStatusCard exibe os 5 módulos desativados por padrão', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: Central360AiStatusCard(enabled: false),
          ),
        ),
      ),
    );
    expect(find.text('Desativada'), findsOneWidget);
    expect(find.text('Atendimento automatizado'), findsOneWidget);
    expect(find.text('Recomendação de empresas e serviços'), findsOneWidget);
    expect(find.text('Criação de anúncios comerciais'), findsOneWidget);
    expect(find.text('Assistência aos prestadores'), findsOneWidget);
    expect(find.text('Organização de informações regionais'), findsOneWidget);
  });

  testWidgets('Termos de Uso e Política de Privacidade (LGPD) exibem marca Carajás 360 sem ServiçoConecta', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LegalScreen(isPrivacy: false)));
    expect(find.textContaining('Carajás 360'), findsWidgets);
    expect(find.textContaining('ServiçoConecta'), findsNothing);

    await tester.pumpWidget(const MaterialApp(home: LegalScreen(isPrivacy: true)));
    expect(find.textContaining('LGPD'), findsWidgets);
    expect(find.textContaining('privacidade@grupo360tech.com.br'), findsWidgets);
    expect(find.textContaining('servicoconecta'), findsNothing);
  });

  testWidgets('NotificationsScreen renderiza sem erros e sem exceções', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: NotificationsScreen()));
    await tester.pump();
    expect(find.text('Notificações'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

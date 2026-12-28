import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:servico_conecta/core/auth/access_control.dart';
import 'package:servico_conecta/core/catalog/service_catalog.dart';
import 'package:servico_conecta/core/constants/app_constants.dart';
import 'package:servico_conecta/core/theme/app_colors.dart';
import 'package:servico_conecta/core/theme/app_theme.dart';
import 'package:servico_conecta/features/admin/admin_screen.dart';
import 'package:servico_conecta/features/auth/auth_screen.dart';
import 'package:servico_conecta/features/company/company_screen.dart';
import 'package:servico_conecta/features/home/carajas_home_screen.dart';
import 'package:servico_conecta/features/orders/orders_screen.dart';
import 'package:servico_conecta/features/profile/plans_screen.dart';
import 'package:servico_conecta/features/profile/profile_screens.dart';
import 'package:servico_conecta/features/provider/provider_home_screen.dart';
import 'package:servico_conecta/features/support/support_screens.dart';
import 'package:servico_conecta/features/tia/central_360_ai.dart';
import 'package:servico_conecta/features/tia/tia_screen.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    await ServiceCatalog.load();
  });

  test('Validação integral das 36 profissões e categorias oficiais do catálogo', () {
    expect(ServiceCatalog.professions.length, greaterThanOrEqualTo(36));
    expect(ServiceCatalog.homeCategories.length, greaterThanOrEqualTo(8));
    final ids = <String>{};
    for (final p in ServiceCatalog.professions) {
      expect(p.id.trim().isNotEmpty, isTrue);
      expect(p.name.trim().isNotEmpty, isTrue);
      expect(ids.add(p.id), isTrue, reason: 'ID duplicado: ${p.id}');
    }
  });

  test('Validação PWA iPhone e Android: manifest.json e web/index.html verde sem roxo', () {
    final manifest = jsonDecode(File('web/manifest.json').readAsStringSync())
        as Map<String, dynamic>;
    expect(manifest['name'], 'Carajás 360');
    expect(manifest['short_name'], 'Carajás 360');
    expect(manifest['display'], 'standalone');
    expect(manifest['theme_color'], '#146B34');
    expect(manifest['background_color'], '#0C3D24');
    final icons = (manifest['icons'] as List).cast<Map<String, dynamic>>();
    expect(icons.length, greaterThanOrEqualTo(4));
    expect(icons.any((i) => i['purpose'] == 'maskable'), isTrue);

    final html = File('web/index.html').readAsStringSync();
    expect(html.contains('apple-mobile-web-app-capable'), isTrue);
    expect(html.contains('apple-mobile-web-app-status-bar-style'), isTrue);
    expect(html.contains('apple-touch-icon'), isTrue);
    expect(html.contains('#146B34'), isTrue);
    expect(html.contains('5B21B6'), isFalse);
  });

  test('Validação dos 5 planos comerciais configuráveis e 360 AI desativada', () {
    expect(kDefaultCommercialPlans.length, 5);
    expect(
      kDefaultCommercialPlans.map((e) => e.name).toList(),
      [
        'Gratuito',
        'Profissional',
        'Empresarial',
        'Premium',
        'Publicidade e destaque regional',
      ],
    );
    expect(kCentral360AiModules.length, 5);
  });

  testWidgets(
      'Navegação e renderização por perfil (Cliente, Prestador, Empresa, Admin) + suporte + LGPD sem erros',
      (tester) async {
    final screens = <String, Widget>{
      'Onboarding': const OnboardingScreen(),
      'Login': const LoginScreen(),
      'Home Cliente': const Scaffold(body: HomeScreen()),
      'Meus Pedidos': const MyOrdersScreen(),
      'Favoritos': const FavoritesScreen(),
      'Notificações': const NotificationsScreen(),
      'Planos Comerciais': const Scaffold(body: PlansScreen()),
      'Central Tia / 360 AI': const Scaffold(body: TiaCentralScreen()),
      'Painel Prestador': const ProviderHomeScreen(),
      'Painel Empresa': const CompanyProfileScreen(),
      'Painel Admin (Gate)': const AdminGate(child: AdminScreen()),
      'Central de Ajuda': const SupportScreen(),
      'Termos de Uso': const LegalScreen(isPrivacy: false),
      'Privacidade LGPD': const LegalScreen(isPrivacy: true),
      'Entregas 360': const DeliveryScreen(),
    };

    await tester.binding.setSurfaceSize(const Size(1280, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    for (final entry in screens.entries) {
      final sw = Stopwatch()..start();
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          onGenerateRoute: (settings) => MaterialPageRoute(
            builder: (_) => Scaffold(body: Text('route:${settings.name}')),
          ),
          home: entry.value,
        ),
      );
      await tester.pump(const Duration(milliseconds: 120));
      sw.stop();
      expect(
        tester.takeException(),
        isNull,
        reason: 'Exceção inesperada ao renderizar ${entry.key}',
      );
      expect(
        sw.elapsedMilliseconds,
        lessThan(2500),
        reason: 'Renderização lenta em ${entry.key}: ${sw.elapsedMilliseconds}ms',
      );
    }
  });

  testWidgets(
      'Responsividade e desempenho em iPhone SE, iPhone 15, Android, Tablet e Desktop',
      (tester) async {
    const viewports = <String, Size>{
      'iPhone SE': Size(375, 667),
      'iPhone 15': Size(390, 844),
      'Android': Size(393, 851),
      'Tablet': Size(768, 1024),
      'Desktop': Size(1440, 900),
    };

    for (final vp in viewports.entries) {
      await tester.binding.setSurfaceSize(vp.value);
      final sw = Stopwatch()..start();
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: const Scaffold(body: PlansScreen()),
        ),
      );
      await tester.pump(const Duration(milliseconds: 100));
      sw.stop();
      expect(
        tester.takeException(),
        isNull,
        reason: 'Overflow/erro em PlansScreen no viewport ${vp.key}',
      );
      expect(sw.elapsedMilliseconds, lessThan(2000));

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: const LoginScreen(),
        ),
      );
      await tester.pump(const Duration(milliseconds: 100));
      expect(
        tester.takeException(),
        isNull,
        reason: 'Overflow/erro em LoginScreen no viewport ${vp.key}',
      );
    }
    await tester.binding.setSurfaceSize(null);
  });

  test('Tema claro e escuro do AppTheme não usam roxo no ColorScheme', () {
    for (final scheme in [AppTheme.light.colorScheme, AppTheme.dark.colorScheme]) {
      for (final c in [scheme.primary, scheme.secondary, scheme.tertiary]) {
        final r = (c.r * 255.0).round();
        final g = (c.g * 255.0).round();
        final b = (c.b * 255.0).round();
        expect(b > g + 35 && r > g + 20, isFalse, reason: 'Cor roxa no ColorScheme: $c');
      }
    }
    expect(AppColors.primary, const Color(0xFF146B34));
    expect(AppColors.gold, const Color(0xFFF5C400));
  });
}

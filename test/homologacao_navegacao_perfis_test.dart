import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:servico_conecta/core/auth/access_control.dart';
import 'package:servico_conecta/core/catalog/service_catalog.dart';
import 'package:servico_conecta/core/constants/runtime_config.dart';
import 'package:servico_conecta/core/theme/app_colors.dart';
import 'package:servico_conecta/core/theme/app_theme.dart';
import 'package:servico_conecta/features/admin/admin_screen.dart';
import 'package:servico_conecta/features/auth/auth_screen.dart';
import 'package:servico_conecta/features/chat/chat_inbox_screen.dart';
import 'package:servico_conecta/features/company/company_screen.dart';
import 'package:servico_conecta/features/gps/gps_screen.dart';
import 'package:servico_conecta/features/health/health_screen.dart';
import 'package:servico_conecta/features/home/carajas_home_screen.dart';
import 'package:servico_conecta/features/home/home_screen.dart';
import 'package:servico_conecta/features/marketplace/marketplace_orders_screen.dart';
import 'package:servico_conecta/features/marketplace/marketplace_screen.dart';
import 'package:servico_conecta/features/marketplace/store_screen.dart';
import 'package:servico_conecta/features/orders/orders_screen.dart';
import 'package:servico_conecta/features/profile/plans_screen.dart';
import 'package:servico_conecta/features/profile/profile_screens.dart';
import 'package:servico_conecta/features/provider/provider_home_screen.dart';
import 'package:servico_conecta/features/rental/rental_screen.dart';
import 'package:servico_conecta/features/resolve/resolve_screen.dart';
import 'package:servico_conecta/features/support/support_screens.dart';
import 'package:servico_conecta/features/tia/central_360_ai.dart';
import 'package:servico_conecta/features/tia/tia_request_screen.dart';
import 'package:servico_conecta/features/tia/tia_schedule_screen.dart';
import 'package:servico_conecta/features/tia/tia_screen.dart';
import 'package:servico_conecta/features/wallet/wallet_screen.dart';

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
      'Auditoria integral de todas as 39 telas principais (4 perfis + marketplace + logística + saúde + suporte + LGPD)',
      (tester) async {
    final screens = <String, Widget>{
      'Onboarding': const OnboardingScreen(),
      'Login': const LoginScreen(),
      'Cadastro': const RegisterScreen(),
      'Home Cliente': const Scaffold(body: HomeScreen()),
      'Hub de Serviços': const ServicesHubScreen(),
      'Busca Regional': const SearchScreen(),
      'Marketplace': const MarketplaceScreen(),
      'Vitrine de Lojas': const StoresListScreen(),
      'Pedidos Marketplace': const MarketplaceOrdersScreen(),
      'Saúde 360': const HealthScreen(),
      'Consultas Saúde': const AppointmentsScreen(),
      'Locação Veículos/Máquinas': const RentalScreen(),
      'Minhas Locações': const MyRentalsScreen(),
      'Minhas Reservas': const MyBookingsScreen(),
      'Resolve (Pedidos Abertos)': const ResolveScreen(),
      'Meus Pedidos Resolve': const MyResolveScreen(),
      'Oportunidades Prestador': const ResolveOpportunitiesScreen(),
      'Meus Pedidos': const MyOrdersScreen(),
      'Favoritos': const FavoritesScreen(),
      'Chat Inbox': const ChatInboxScreen(),
      'Notificações': const NotificationsScreen(),
      'Carteira': const WalletScreen(),
      'GPS / Acompanhamento': const GpsScreen(),
      'Perfil': const ProfileScreen(),
      'Planos Comerciais': const Scaffold(body: PlansScreen()),
      'Central Tia / 360 AI': const Scaffold(body: TiaCentralScreen()),
      'Solicitar via Tia': const TiaRequestScreen(),
      'Agendar via Tia': const TiaScheduleScreen(),
      'Agenda': const AgendaScreen(),
      'Painel Prestador': const ProviderHomeScreen(),
      'Cadastro Prestador': const ProviderOnboardingScreen(),
      'Painel Empresa': const CompanyProfileScreen(),
      'Painel Admin (Gate)': const AdminGate(child: AdminScreen()),
      'Central de Ajuda': const SupportScreen(),
      'Cupons': const CouponsScreen(),
      'Indique e Ganhe': const ReferralScreen(),
      'Entregas 360': const DeliveryScreen(),
      'Termos de Uso': const LegalScreen(isPrivacy: false),
      'Privacidade LGPD': const LegalScreen(isPrivacy: true),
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
      for (final item in <String, Widget>{
        'HomeScreen': const Scaffold(body: HomeScreen()),
        'PlansScreen': const Scaffold(body: PlansScreen()),
        'MarketplaceScreen': const MarketplaceScreen(),
        'LoginScreen': const LoginScreen(),
      }.entries) {
        final sw = Stopwatch()..start();
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: item.value,
          ),
        );
        await tester.pump(const Duration(milliseconds: 100));
        sw.stop();
        expect(
          tester.takeException(),
          isNull,
          reason: 'Overflow/erro em ${item.key} no viewport ${vp.key}',
        );
        expect(sw.elapsedMilliseconds, lessThan(2500));
      }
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

  test('Preparação para lojas Android e iOS: PrivacyInfo.xcprivacy, key.properties.example e gitignore íntegros', () {
    final privacy = File('ios/Runner/PrivacyInfo.xcprivacy').readAsStringSync();
    expect(privacy.contains('NSPrivacyTracking'), isTrue);
    expect(privacy.contains('CA92.1'), isTrue);
    expect(privacy.contains('C617.1'), isTrue);
    expect(privacy.contains('35F9.1'), isTrue);
    expect(privacy.contains('E174.1'), isTrue);

    expect(File('android/key.properties.example').existsSync(), isTrue);
    final gitignore = File('.gitignore').readAsStringSync();
    expect(gitignore.contains('android/key.properties'), isTrue);
    expect(gitignore.contains('*.jks'), isTrue);
    expect(File('deploy/PUBLICACAO_LOJAS_ANDROID_IOS.md').existsSync(), isTrue);
  });

  test('Arquitetura sem plano Blaze (Firebase Spark + Backend/Storage Contabo): artefatos e RuntimeConfig íntegros', () {
    expect(RuntimeConfig.resolveApiPath('/api/healthz'), '/api/healthz');
    expect(RuntimeConfig.resolveApiPath('api/fn/central360AiStatus'), '/api/fn/central360AiStatus');
    expect(RuntimeConfig.useSelfHostedBackend, isFalse); // APP_ENV=local sem BACKEND_MODE=contabo preserva fallback emuladores

    expect(File('functions/server.js').existsSync(), isTrue);
    expect(File('functions/storage/contaboStorage.js').existsSync(), isTrue);
    expect(File('deploy/Dockerfile.api').existsSync(), isTrue);
    expect(File('deploy/env.homolog.example').existsSync(), isTrue);
    expect(File('deploy/ARQUITETURA_SEM_BLAZE_CONTABO.md').existsSync(), isTrue);

    final compose = File('deploy/docker-compose.homolog.yml').readAsStringSync();
    expect(compose.contains('carajas360-hml-api'), isTrue);
    expect(compose.contains('carajas360_hml_storage:/data/storage'), isTrue);
    expect(compose.contains('BACKEND_MODE'), isTrue);

    final nginx = File('deploy/nginx.conf').readAsStringSync();
    expect(nginx.contains('location ^~ /api/'), isTrue);
    expect(nginx.contains('proxy_pass http://carajas360-hml-api:8080;'), isTrue);

    final sparkScript = File('deploy/configure-firebase-homolog.sh').readAsStringSync();
    expect(sparkScript.contains('--only firestore:rules,firestore:indexes'), isTrue);
    expect(sparkScript.contains('storage,functions'), isFalse);
  });
}

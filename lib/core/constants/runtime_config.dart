import 'package:flutter/foundation.dart';

/// Configuração de runtime via --dart-define (sem secrets no repositório).
///
/// Exemplos:
///   flutter run --dart-define=GOOGLE_MAPS_API_KEY=AIza...
///   flutter run --dart-define=MERCADOPAGO_PUBLIC_KEY=APP_USR-...
///
/// Android Maps nativo: defina MAPS_API_KEY em android/local.properties
/// (ver comentário em android/app/build.gradle).
abstract final class RuntimeConfig {
  /// local | homolog | prod. Não troca chaves sozinho: cada ambiente
  /// precisa do próprio `flutterfire configure`.
  static const appEnv = String.fromEnvironment('APP_ENV', defaultValue: 'local');

  /// Homologação web sem Firebase. Ignorado em release.
  static const devBypassLogin =
      bool.fromEnvironment('DEV_BYPASS_LOGIN', defaultValue: false);

  static bool firebaseReady = false;

  static bool get showLabeledDemo =>
      devBypassLogin && !kReleaseMode && !firebaseReady;

  /// ID do projeto Firebase exclusivo de homologação (diferente de carajas360-a17c5).
  static const firebaseHomologProject = String.fromEnvironment(
    'FIREBASE_HOMOLOG_PROJECT',
    defaultValue: '',
  );

  /// Modo do backend: 'contabo' (padrão em homolog/prod — sem plano Blaze) ou 'firebase' (emuladores locais).
  static const backendMode = String.fromEnvironment(
    'BACKEND_MODE',
    defaultValue: '',
  );

  /// URL base da API própria na VPS Contabo (ex.: https://carajas360.grupo360tech.com.br).
  /// Em Web PWA sob o mesmo domínio (Nginx proxy /api/*), pode permanecer vazia (mesma origem).
  static const apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  static bool get useSelfHostedBackend {
    final mode = backendMode.trim().toLowerCase();
    if (mode == 'contabo') return true;
    if (mode == 'firebase') return false;
    if (apiBaseUrl.trim().isNotEmpty) return true;
    return appEnv != 'local';
  }

  static bool get useSelfHostedStorage => useSelfHostedBackend;

  static String resolveApiPath(String path) {
    final cleanPath = path.startsWith('/') ? path : '/$path';
    final base = apiBaseUrl.trim().replaceAll(RegExp(r'/+$'), '');
    if (base.isEmpty) return cleanPath;
    return '$base$cleanPath';
  }

  /// App Check (ativado por ambiente após cadastro do site key / Play Integrity / App Attest).
  static const appCheckEnabled =
      bool.fromEnvironment('APP_CHECK_ENABLED', defaultValue: false);

  static const appCheckWebSiteKey = String.fromEnvironment(
    'APP_CHECK_WEB_SITE_KEY',
    defaultValue: '',
  );

  static const googleMapsApiKey = String.fromEnvironment(
    'GOOGLE_MAPS_API_KEY',
    defaultValue: 'COLE_SUA_GOOGLE_MAPS_API_KEY_AQUI',
  );

  static const mercadoPagoPublicKey = String.fromEnvironment(
    'MERCADOPAGO_PUBLIC_KEY',
    defaultValue: 'COLE_SUA_MERCADOPAGO_PUBLIC_KEY_AQUI',
  );

  static bool get hasPlaceholderMaps =>
      googleMapsApiKey.contains('COLE_SUA');

  static bool get hasPlaceholderMercadoPago =>
      mercadoPagoPublicKey.contains('COLE_SUA');

  static bool get hasAppCheckWebConfig =>
      appCheckEnabled && appCheckWebSiteKey.trim().isNotEmpty;
}

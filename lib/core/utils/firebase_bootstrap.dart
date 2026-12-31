import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';

import '../../firebase_options.dart';
import '../constants/runtime_config.dart';

/// Inicializa Firebase. Emuladores so em debug/profile com keys placeholder
/// ou dart-define — nunca em release de loja.
abstract final class FirebaseBootstrap {
  static const useEmulatorDefine =
      bool.fromEnvironment('USE_FIREBASE_EMULATOR', defaultValue: false);

  static bool get hasPlaceholderKeys {
    final key = DefaultFirebaseOptions.currentPlatform.apiKey;
    return key.contains('COLE_SUA') || key.contains('demo-api-key') ||
        DefaultFirebaseOptions.currentPlatform.projectId.startsWith('demo-');
  }

  static bool get shouldUseEmulator {
    if (kReleaseMode || RuntimeConfig.appEnv != 'local') return false;
    return useEmulatorDefine || hasPlaceholderKeys;
  }

  static String get _emulatorHost {
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return '10.0.2.2';
    }
    if (kIsWeb) return 'localhost';
    return '127.0.0.1';
  }

  static Future<void> initialize() async {
    final options = DefaultFirebaseOptions.currentPlatform;
    const productionProject = 'carajas360-a17c5';
    const expectedHomolog = String.fromEnvironment('FIREBASE_HOMOLOG_PROJECT');
    // Validar antes de inicializar qualquer SDK com um projeto real.
    switch (RuntimeConfig.appEnv) {
      case 'local':
        if (!shouldUseEmulator ||
            (!hasPlaceholderKeys && !options.projectId.startsWith('demo-')) ||
            options.projectId == productionProject) {
          throw StateError('Ambiente local exige emuladores e opções de teste.');
        }
        break;
      case 'homolog':
        if (useEmulatorDefine || hasPlaceholderKeys || expectedHomolog.isEmpty ||
            expectedHomolog == productionProject ||
            options.projectId != expectedHomolog) {
          throw StateError('Firebase de homologação separado não confirmado.');
        }
        break;
      case 'prod':
        if (useEmulatorDefine || hasPlaceholderKeys ||
            options.projectId != productionProject) {
          throw StateError('Configuração de produção não confirmada.');
        }
        break;
      default:
        throw StateError('APP_ENV inválido.');
    }
    // Android FirebaseInitProvider already initializes DEFAULT from the
    // compiled google-services resources. Reuse it; never create a second app.
    final FirebaseApp initialized;
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      initialized = await Firebase.initializeApp();
      final native = initialized.options;
      if (native.projectId != options.projectId ||
          native.appId != options.appId ||
          native.apiKey != options.apiKey ||
          native.messagingSenderId != options.messagingSenderId ||
          native.storageBucket != options.storageBucket) {
        throw StateError('Firebase nativo não corresponde à configuração Dart.');
      }
    } else {
      initialized = await Firebase.initializeApp(options: options);
    }

    if (!shouldUseEmulator) {
      if (hasPlaceholderKeys && kReleaseMode) {
        throw StateError(
          'firebase_options.dart ainda contém placeholders (COLE_SUA_*). '
          'Configure com `flutterfire configure` antes de um build de release/Play.',
        );
      }
      if (hasPlaceholderKeys) {
        debugPrint(
            'AVISO: firebase_options ainda tem placeholders — use emulador ou flutterfire configure.');
      }
      return;
    }

    final host = _emulatorHost;
    try {
      await FirebaseFirestore.instance.clearPersistence();
    } catch (e) {
      debugPrint('Firestore clearPersistence: $e');
    }

    await FirebaseAuth.instance.useAuthEmulator(host, 9099);
    FirebaseFirestore.instance.useFirestoreEmulator(host, 8080);
    if (!RuntimeConfig.useSelfHostedStorage) {
      await FirebaseStorage.instance.useStorageEmulator(host, 9199);
    }
    if (!RuntimeConfig.useSelfHostedBackend) {
      FirebaseFunctions.instanceFor(region: 'us-central1')
          .useFunctionsEmulator(host, 5001);
    }

    try {
      await FirebaseFirestore.instance.disableNetwork();
      await FirebaseFirestore.instance.enableNetwork();
    } catch (e) {
      debugPrint('Firestore network toggle: $e');
    }

    debugPrint(
        'Firebase emuladores: Auth/Firestore em $host (9099/8080) · backend=${RuntimeConfig.useSelfHostedBackend ? "contabo" : "functions-emulator"}');
  }
}

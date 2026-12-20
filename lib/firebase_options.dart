// ════════════════════════════════════════════════════════════════
// FIREBASE OPTIONS — ServiçoConecta
//
// Gere este arquivo automaticamente com:
//   dart pub global activate flutterfire_cli
//   flutterfire configure --project=SEU_PROJETO
//
// Depois substitua este arquivo pelo gerado.
// ════════════════════════════════════════════════════════════════
import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

class DefaultFirebaseOptions {
  static FirebaseOptions get currentPlatform {
    if (kIsWeb) return web;
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      case TargetPlatform.iOS:
        return ios;
      default:
        throw UnsupportedError('Plataforma não suportada');
    }
  }

  static const android = FirebaseOptions(
    apiKey: 'A00000000000000000000000000000000000000',
    appId: '1:000000000000:android:0000000000000000',
    messagingSenderId: '000000000000',
    projectId: 'demo-carajas360',
    storageBucket: 'demo-carajas360.appspot.com',
  );

  static const ios = FirebaseOptions(
    apiKey: 'COLE_SUA_IOS_API_KEY',
    appId: '1:000000000000:ios:0000000000000000',
    messagingSenderId: '000000000000',
    projectId: 'demo-carajas360',
    storageBucket: 'demo-carajas360.appspot.com',
    iosBundleId: 'br.com.servicoconecta',
  );

  static const web = FirebaseOptions(
    apiKey: 'COLE_SUA_WEB_API_KEY',
    appId: '1:000000000000:web:0000000000000000',
    messagingSenderId: '000000000000',
    projectId: 'demo-carajas360',
    storageBucket: 'demo-carajas360.appspot.com',
    authDomain: 'demo-carajas360.firebaseapp.com',
    measurementId: 'G-XXXXXXXXXX',
  );
}

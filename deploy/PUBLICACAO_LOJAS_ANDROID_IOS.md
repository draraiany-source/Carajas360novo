# Guia Completo de Publicação Futura — Google Play Store (Android) e Apple App Store (iOS)

> **Projeto:** Carajás 360 | Grupo 360 Tech  
> **Identificador único preservado:** `br.com.servicoconecta` (Android `applicationId` e iOS `CFBundleIdentifier`)  
> **Domínio definitivo (VPS Contabo + Coolify):** `https://carajas360.grupo360tech.com.br`  
> **Regra de segurança:** Nunca versionar keystores (`.jks`/`.keystore`), `android/key.properties`, `google-services.json` de produção ou `GoogleService-Info.plist` de produção no Git.

---

## 1. Pré-requisitos comuns (Android e iOS)

1. Aprovação prévia da homologação privada no iPhone ([HOMOLOGACAO_IPHONE_CHECKLIST.md](HOMOLOGACAO_IPHONE_CHECKLIST.md)).
2. Projeto Firebase alvo configurado **fora do Git** com `flutterfire configure --project=<ID_ALVO>` (para homologação use `deploy/configure-firebase-homolog.sh`; para produção somente na janela comercial aprovada).
3. Firebase App Check registrado para:
   - Web (reCAPTCHA v3 / Enterprise)
   - Android (**Play Integrity**)
   - iOS (**App Attest**)
4. Política de Privacidade (LGPD) e Termos de Uso acessíveis publicamente em `https://carajas360.grupo360tech.com.br` + contato oficial `privacidade@grupo360tech.com.br`.
5. **Governança comercial:**
   - Preços definitivos somente quando aprovados em `config/commercialPlans`.
   - `PAYMENTS_ENABLED=true` somente após homologação do gateway real em sandbox.
   - `AI_360_ENABLED=true` e `config/featureFlags.ai360Central=true` somente após autorização expressa.

---

## 2. Publicação Android (Google Play Store — AAB + APK)

### 2.1 Assinatura de Release (obrigatória — `android/app/build.gradle` bloqueia release sem keystore)
1. Gerar o keystore de upload fora do repositório (guardar backup criptografado com a diretoria):
   ```bash
   keytool -genkey -v -keystore ~/carajas360-upload-keystore.jks \
     -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```
2. Copiar o modelo `android/key.properties.example` para `android/key.properties` (já ignorado no `.gitignore`) e preencher:
   ```properties
   storePassword=<SENHA_FORTE>
   keyPassword=<SENHA_FORTE>
   keyAlias=upload
   storeFile=/caminho/absoluto/carajas360-upload-keystore.jks
   ```
3. Configurar `MAPS_API_KEY=<CHAVE_RESTRITA_ANDROID>` em `android/local.properties` se mapas nativos forem habilitados (`TRACKING_MAP_ENABLED=true`).

### 2.2 Compilação e verificação
```bash
# 1. Conferir versão e build number em pubspec.yaml (ex.: version: 1.0.0+1)
# 2. Gerar App Bundle (.aab) para Google Play Console:
flutter build appbundle --release \
  --dart-define=APP_ENV=prod \
  --dart-define=APP_CHECK_ENABLED=true \
  --dart-define=TRACKING_MAP_ENABLED=false

# 3. Gerar APK de distribuição/teste (quando necessário):
flutter build apk --release \
  --dart-define=APP_ENV=prod \
  --dart-define=APP_CHECK_ENABLED=true \
  --dart-define=TRACKING_MAP_ENABLED=false
```

### 2.3 Checklist Google Play Console
- [ ] Enviar `build/app/outputs/bundle/release/app-release.aab` primeiro na faixa **Teste Interno** → **Teste Fechado** → **Produção**.
- [ ] Ativar **Play App Signing** e cadastrar o SHA-256 da assinatura de aplicativo no console do Firebase (obrigatório para Google Sign-In e Play Integrity).
- [ ] Preencher **Segurança dos Dados (Data Safety)** coerente com a LGPD: coleta de nome, e-mail, telefone e localização aproximada para funcionalidade do app; exclusão de conta disponível dentro do aplicativo (`excluirMinhaConta`).
- [ ] Enviar capturas reais em verde e dourado (sem roxo), ícone 512×512 e gráfico de recursos 1024×500.

---

## 3. Publicação iOS (Apple App Store / TestFlight)

### 3.1 Preparação em Mac com Xcode (única etapa que exige macOS físico/Cloud autorizado)
1. Clonar o repositório na branch aprovada e regenerar o projeto Xcode preservando os arquivos já versionados (`Info.plist`, `PrivacyInfo.xcprivacy`, `AppDelegate.swift`, `Assets.xcassets`):
   ```bash
   flutter create --platforms=ios --org br.com --project-name servicoconecta .
   git checkout -- ios/Runner/Info.plist ios/Runner/PrivacyInfo.xcprivacy ios/Runner/AppDelegate.swift ios/Runner/Assets.xcassets
   ```
2. Abrir `ios/Runner.xcworkspace` no Xcode e conferir:
   - **Bundle Identifier:** `br.com.servicoconecta`
   - **Display Name:** `Carajás 360`
   - **Team & Signing:** Apple Developer Program (Automatic Signing)
   - **Privacy Manifest:** confirmar que `ios/Runner/PrivacyInfo.xcprivacy` está listado em *Build Phases → Copy Bundle Resources*.
   - **URL Schemes (`CFBundleURLTypes`):** substituir `COLE_SEU_REVERSED_CLIENT_ID_AQUI` em `ios/Runner/Info.plist` pelo `REVERSED_CLIENT_ID` real gerado no `GoogleService-Info.plist` pelo `flutterfire configure`.
   - **Capabilities:** adicionar *Sign in with Apple*, *Push Notifications* (quando habilitado) e *App Attest*.
3. Instalar Pods e compilar IPA assinado:
   ```bash
   cd ios && pod install && cd ..
   flutter build ipa --release \
     --dart-define=APP_ENV=prod \
     --dart-define=APP_CHECK_ENABLED=true \
     --dart-define=TRACKING_MAP_ENABLED=false
   ```

### 3.2 Checklist App Store Connect / TestFlight
- [ ] Subir o `.ipa` via Xcode Organizer ou Transporter para o **TestFlight**.
- [ ] Validar em iPhone físico: Sign in with Apple, recuperação de sessão, exclusão de conta LGPD dentro do app (exigência obrigatória da Diretriz 5.1.1(v) da Apple), câmera/galeria e notificações.
- [ ] Confirmar declarações de **App Privacy** alinhadas a `ios/Runner/PrivacyInfo.xcprivacy` (`NSPrivacyTracking = false`).
- [ ] Submeter para revisão da App Store somente após liberação comercial expressa.

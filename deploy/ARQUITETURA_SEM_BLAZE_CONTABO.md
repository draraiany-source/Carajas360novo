# Arquitetura Sem Plano Blaze — Carajás 360 (Firebase Spark + VPS Contabo/Coolify)

> **Objetivo:** Eliminar integralmente a exigência do plano pago **Firebase Blaze**, preservando 100% das funcionalidades do Carajás 360 com **orçamento adicional R\$ 0**, mantendo **Firebase Authentication** e **Cloud Firestore** no plano gratuito **Spark** e executando o backend + armazenamento privado persistente na **VPS Contabo via Coolify**.

---

## 1. Desenho da Arquitetura Substituta

```mermaid
flowchart LR
    U["Cliente / Prestador / Empresa / Admin\n(PWA iPhone/Android, Navegador, APK, iOS)"]
    U -->|HTTPS Auth + Firestore SDK| FB["Firebase Spark (Gratuito — R$ 0)\nAuthentication + Cloud Firestore\n(firestore.rules + firestore.indexes.json)"]
    U -->|HTTPS / + /api/*| TR["Traefik / Coolify (VPS Contabo)\nLet's Encrypt TLS + Basic Auth HML"]
    TR --> WEB["carajas360-hml-web (Nginx 1.27)\nFlutter Web PWA + proxy ^~ /api/"]
    WEB -->|HTTP interno :8080| API["carajas360-hml-api (Node.js 22)\nfunctions/server.js\n• 61 callables (/api/fn/:name)\n• Storage API (/api/storage/*)\n• Jobs internos agendados"]
    API -->|Firebase Admin SDK\nService Account JSON| FB
    API -->|Leitura/Escrita atômica| VOL[("Volume Persistente Contabo\ncarajas360_hml_storage\n/data/storage")]
```

### O que mudou (e o que foi 100% preservado)
- **Preservado no Firebase Spark gratuito (R\$ 0):**
  - `Firebase Authentication` (e-mail/senha, verificação de token real via `admin.auth().verifyIdToken`).
  - `Cloud Firestore` (todas as coleções, transações de concorrência/estoque, `firestore.rules` e `firestore.indexes.json`).
- **Migrado do Blaze para a VPS Contabo (R\$ 0 adicional):**
  - **Cloud Functions (`functions/index.js`) → `functions/server.js` (`carajas360-hml-api`):** todas as **61 callables** existentes são carregadas diretamente de `functions/index.js` e servidas em `POST /api/fn/:name`, reutilizando integralmente as regras de negócio (solicitações, idempotência, concorrência de estoque, comissão 15% configurável, cashback configurável, 5 planos comerciais sem preços definitivos, marketplace, logística, avaliações com atualização de nota/XP sem trigger Blaze, documentos privados de prestador, notificações, LGPD com exclusão real no Auth, 360 AI desativada).
  - **Firebase Storage → `functions/storage/contaboStorage.js`:** armazenamento persistente em disco no volume Docker `carajas360_hml_storage` (`/data/storage`), protegido por regras equivalentes e mais rígidas que `storage.rules`.
  - **Cloud Scheduler → Agendador interno + rotas protegidas:** `lembretesAgenda` e `cleanupOldOrders` rodam por `ENABLE_INTERNAL_SCHEDULER=true` ou cron do host via `POST /api/internal/jobs/{job}` com `X-Internal-Cron-Secret`.
- **Fallback local preservado para QA:** Em `APP_ENV=local` (sem `BACKEND_MODE=contabo`), os testes legados nos emuladores continuam funcionando normalmente sem quebrar compatibilidade; em `APP_ENV=homolog` ou `prod`, o cliente Flutter (`RuntimeConfig.useSelfHostedBackend` / `useSelfHostedStorage`) usa automaticamente `/api/fn/*` e `/api/storage/*` na Contabo.

---

## 2. Privacidade, Isolamento e Segurança do Armazenamento Contabo

| Escopo | Visibilidade | Tipos aceitos (magic bytes) | Limite | Regra de autorização |
| :--- | :--- | :--- | :--- | :--- |
| `users/{uid}/photo` | Público (`/api/storage/public/...`) | JPEG, PNG, WebP, GIF | 8 MB | Somente o próprio `uid` autenticado pode gravar |
| `providers/{uid}/photo` | Público (`/api/storage/public/...`) | JPEG, PNG, WebP, GIF | 8 MB | Somente o próprio `uid` autenticado pode gravar |
| `stores/{storeId}/{logo\|banner}` | Público (`/api/storage/public/...`) | JPEG, PNG, WebP, GIF | 8 MB | Somente `stores/{storeId}.ownerId == uid` ou `admin` |
| `rentals/{rentalId}` | Público (`/api/storage/public/...`) | JPEG, PNG, WebP, GIF | 8 MB | Somente `rentals/{rentalId}.ownerId == uid` ou `admin` |
| `chat_media/{roomId}` | **Estritamente Privado** (`/api/storage/private/...`) | JPEG, PNG, WebP, GIF, PDF, M4A, MP3, WAV, OGG | 15 MB | Somente participantes de `chatRooms/{roomId}` ou `admin`; requer Bearer ID Token ou URL assinada HMAC-SHA256 curta |
| `orders/{orderId}` | **Estritamente Privado** | JPEG, PNG, WebP, GIF, PDF, áudio | 15 MB | Somente `clientId`/`providerId` de `orders/{orderId}` ou `admin` |
| `service-requests/{requestId}` | **Estritamente Privado** | JPEG, PNG, WebP, GIF, PDF, áudio | 15 MB | Somente `clientId`/`providerId` de `service_requests/{requestId}` ou `admin` |
| `providers/{uid}/document` / `selfie` | **BLOQUEADO (HTTP 403) no storage HTTP** | N/A | N/A | Permanece exclusivamente nas callables `submitProviderDocuments` / `readProviderDocument` (coleção privada `provider_document_chunks` no Firestore) |

**Proteções adicionais comprovadas em teste:**
- Detecção real de **magic bytes** (bloqueia HTML/SVG/JS disfarçados com extensão `.png` ou `.pdf` com HTTP 400).
- Prevenção de **path traversal** (`..`, barras invertidas, segmentos inválidos) e escrita atômica via arquivo temporário + `rename`.
- Cabeçalhos `X-Content-Type-Options: nosniff` e `Cache-Control: private, no-store, max-age=0` em arquivos privados.

---

## 3. Auditoria Completa de Dependências (Custo R\$ 0 / Sem Serviços Pagos)

### Flutter (`pubspec.yaml`)
| Dependência / Serviço | Plano / Custo | Status na Arquitetura Sem Blaze |
| :--- | :--- | :--- |
| `firebase_core`, `firebase_auth`, `cloud_firestore` | **Spark Gratuito (R\$ 0)** | Ativo e respeitando cotas gratuitas (50k leituras/dia, 20k escritas/dia, 1 GiB) |
| `cloud_functions`, `firebase_storage` | **Não acionados em homologação/produção Contabo** | Mantidos apenas como fallback opcional para emuladores locais (`APP_ENV=local`); em `BACKEND_MODE=contabo` o app usa HTTP direto contra `/api/fn/*` e `/api/storage/*` |
| `firebase_analytics`, `firebase_crashlytics`, `firebase_messaging` | **Spark Gratuito (R\$ 0)** | Gratuitos no Spark; push real mantido desligado (`PUSH_ENABLED=false`) |
| `google_maps_flutter` | **API paga se ativada** | **Bloqueado por flag** (`TRACKING_MAP_ENABLED=false`) — zero chamadas faturáveis ao Google Maps |
| `google_sign_in`, `sign_in_with_apple`, `geolocator`, `image_picker`, `file_picker`, `record`, `audioplayers`, `pdf`, `qr_flutter`, `share_plus`, `speech_to_text`, `flutter_tts`, `lottie`, `flutter_svg`, `http`, `cached_network_image`, `shared_preferences` | **Gratuito / local no dispositivo (R\$ 0)** | Sem cobrança externa |

### Backend Node.js (`functions/package.json`)
| Dependência | Custo | Papel |
| :--- | :--- | :--- |
| `firebase-admin` (`^12.0.0`) | **Gratuito (R\$ 0)** | Validação de Firebase ID Token + acesso administrativo ao Firestore via Service Account do projeto Spark |
| `firebase-functions` (`^4.8.0`) | **Gratuito (R\$ 0 — uso apenas em biblioteca local)** | Invocado localmente via `.run(payload, context)` dentro do `functions/server.js`, sem deploy no Google Cloud Functions |
| `axios` (`^1.6.7`) | **Gratuito (R\$ 0)** | Cliente HTTP (gateway real permanece desligado com `PAYMENTS_ENABLED=false` e 360 AI desligada com `AI_360_ENABLED=false`) |

### Respeito às Cotas Gratuitas do Firebase Spark
- **Authentication:** até 50.000 MAU gratuitos (e-mail/senha).
- **Cloud Firestore:** 1 GiB armazenamento, 50.000 leituras/dia, 20.000 escritas/dia, 20.000 exclusões/dia, 10 GiB tráfego/mês.
- **Mídias pesadas (fotos, banners, áudios e PDFs de chat):** armazenadas integralmente na VPS Contabo (`/data/storage`), evitando consumo da cota do Firestore e dispensando o Firebase Storage.

---

## 4. Variáveis de Ambiente Obrigatórias

O modelo completo sem segredos está em [`deploy/env.homolog.example`](env.homolog.example). Resumo operacional no Coolify:

| Variável | Serviço | Obrigatória | Exemplo seguro |
| :--- | :--- | :--- | :--- |
| `APP_ENV` | API + Web | Sim | `homolog` |
| `FIREBASE_HOMOLOG_PROJECT` / `GCLOUD_PROJECT` | API + Web | Sim | `carajas360-hml` (nunca `carajas360-a17c5`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` (ou `FIREBASE_SERVICE_ACCOUNT_FILE`) | API | Sim | Chave JSON da Service Account Spark em Base64 (`base64 -w0`) |
| `BACKEND_MODE` | Web | Sim | `contabo` |
| `API_BASE_URL` | Web / Mobile | Web: vazio (same-origin `/api/`); Mobile: URL HTTPS da homologação | `""` (Web) / `https://hml.carajas360.grupo360tech.com.br` (APK/iOS) |
| `STORAGE_ROOT` | API | Sim | `/data/storage` (volume persistente `carajas360_hml_storage`) |
| `STORAGE_SIGNING_SECRET` | API | Sim | 64 caracteres hex (`openssl rand -hex 32`) |
| `INTERNAL_CRON_SECRET` | API | Sim | 64 caracteres hex (`openssl rand -hex 32`) |
| `ENABLE_INTERNAL_SCHEDULER` | API | Não | `true` |
| `CORS_ALLOWED_ORIGINS` | API | Sim | `https://hml.carajas360.grupo360tech.com.br,https://carajas360.grupo360tech.com.br` |
| `PAYMENTS_ENABLED`, `PUSH_ENABLED`, `AI_360_ENABLED`, `TRACKING_MAP_ENABLED` | API + Web | Sim | `false` |

---

## 5. Migração, Instalação, Backup e Reversão

1. **Firebase Spark (R\$ 0):** criar projeto isolado (ex.: `carajas360-hml`), habilitar apenas **Authentication** e **Cloud Firestore**, gerar a chave JSON da Service Account (fora do Git) e rodar:
   ```bash
   bash deploy/configure-firebase-homolog.sh --project <ID_HOMOLOG> --dry-run
   bash deploy/configure-firebase-homolog.sh --project <ID_HOMOLOG> --deploy
   ```
   *(O script implanta somente `firestore:rules,firestore:indexes` — nunca `functions` nem `storage`.)*
2. **Coolify (VPS Contabo):** criar recurso **Docker Compose** apontando para `deploy/docker-compose.homolog.yml` na branch `homologacao/finalizacao-comercial`, preencher as variáveis de `deploy/env.homolog.example`, ativar Basic Auth e fazer deploy.
3. **Verificações pós-deploy:**
   - `GET https://<DOMINIO_HML>/healthz` → `200 ok`
   - `GET https://<DOMINIO_HML>/api/healthz` → `{"ok":true,"blazeRequired":false,"callablesCount":61,"paymentsEnabled":false,"ai360RealEnabled":false,...}`
   - `GET https://<DOMINIO_HML>/manifest.json` → `theme_color: #146B34`
4. **Backup diário combinado (Firestore + Volume Contabo `/data/storage`):**
   ```bash
   BACKUP_SOURCE_DIR=/backups/carajas360-hml-firestore \
   STORAGE_SOURCE_DIR=/var/lib/docker/volumes/<stack>_carajas360_hml_storage/_data \
   GCLOUD_PROJECT=<ID_HOMOLOG> \
   bash deploy/backup-restore.sh backup /backups/carajas360-archives
   ```
5. **Reversão (Rollback):** via histórico de deployments do Coolify (ambos os containers voltam sincronizados sem perder o volume nomeado `carajas360_hml_storage`) + restauração verificada via `deploy/backup-restore.sh restore`.

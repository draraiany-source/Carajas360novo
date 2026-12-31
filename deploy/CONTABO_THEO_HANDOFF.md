# Handoff Técnico de Infraestrutura — Theo (VPS Contabo + Coolify + Firebase Spark Sem Blaze)

> **Objetivo:** Publicar o Carajás 360 (PR #6 / branch `homologacao/finalizacao-comercial`) em ambiente **privado de homologação** na **VPS Contabo via Coolify** (hospedagem exclusiva — **nunca utilizar Render nem Codespaces**), **SEM plano Firebase Blaze** (custo adicional **R\$ 0**), com HTTPS válido e Firebase Spark separado, sem alterar produção.
>
> **Conteúdo do pacote definitivo (`carajas360-homolog-contabo-latest.tar.gz`):** `build/web/` (PWA release apontando para `BACKEND_MODE=contabo`), `source/carajas360-source.tar.gz` (código-fonte íntegro incluindo `functions/server.js`, `functions/storage/contaboStorage.js` e `deploy/Dockerfile.api`), `deploy/` (Dockerfiles API+Web, Nginx com proxy `/api/`, Docker Compose 2 serviços, `env.homolog.example`, scripts de backup/restauração banco+storage, configurador Spark, manual sem Blaze, checklist iPhone e Matriz 360 Control), `firebase/` (`firestore.rules`, `firestore.indexes.json`) e `SHA256SUMS.txt`.

---

## 1. Resolução do Bloqueio do Plano Blaze (R\$ 0)
- **Firebase Spark (gratuito):** utilizado exclusivamente para **Authentication** e **Cloud Firestore** (`firestore:rules` + `firestore:indexes`).
- **Backend próprio na Contabo (`carajas360-hml-api`):** container Node.js 22 (`deploy/Dockerfile.api`) rodando `functions/server.js`, expondo todas as **61 callables** em `/api/fn/:name` com validação real de Firebase ID Token, além dos jobs internos (`lembretesAgenda`, `cleanupOldOrders`).
- **Armazenamento persistente na Contabo:** `functions/storage/contaboStorage.js` grava mídias públicas e privadas no volume Docker nomeado `carajas360_hml_storage` (`/data/storage`), com verificação de magic bytes, isolamento por Firestore e URLs privadas assinadas por HMAC-SHA256. Documentos de identidade de prestadores permanecem bloqueados no storage HTTP (403) e isolados nas callables privadas.
- Detalhes completos e auditoria de dependências em `deploy/ARQUITETURA_SEM_BLAZE_CONTABO.md`.

## 2. Diagnóstico atual do domínio definitivo
- Endereço definitivo de referência: `https://carajas360.grupo360tech.com.br` (apresentou erro TLS `net::ERR_CERT_AUTHORITY_INVALID` em 28/12/2026).
- **Ação no Coolify / Traefik (Contabo):**
  1. Confirmar DNS `A` do subdomínio privado de homologação (`hml.carajas360.grupo360tech.com.br`) e do domínio definitivo (`carajas360.grupo360tech.com.br`) apontando exclusivamente para o IPv4 da VPS Contabo.
  2. Garantir portas `80/tcp` e `443/tcp` abertas no firewall (`ufw status`) para o desafio HTTP-01 do Let's Encrypt.
  3. Validar `certresolver=letsencrypt` no proxy Traefik do Coolify.
  4. **Não alterar** o container/rota oficial de produção sem aprovação expressa.

## 3. Projeto Firebase Spark (Gratuito) separado de homologação
1. Criar projeto Firebase gratuito (**Spark / sem faturamento / sem Blaze**) dedicado à homologação (ex.: `carajas360-hml`).
2. Habilitar **somente** `Authentication` (E-mail/Senha e domínios autorizados `hml.carajas360.grupo360tech.com.br` e `carajas360.grupo360tech.com.br`) e `Cloud Firestore` (NÃO precisa ativar Storage nem Functions).
3. Gerar a chave privada da **Service Account** no Firebase Console (`Configurações do Projeto -> Contas de serviço -> Gerar nova chave privada`), converter em Base64 (`base64 -w0 service-account-hml.json`) e guardar **somente** nas variáveis de ambiente do Coolify (nunca no Git).
4. Executar o script fail-closed já validado no pacote (ele recusa automaticamente `carajas360-a17c5` e implanta **apenas** `firestore:rules,firestore:indexes` no Spark):
   ```bash
   bash deploy/configure-firebase-homolog.sh --project <ID_HOMOLOG> --dry-run
   bash deploy/configure-firebase-homolog.sh --project <ID_HOMOLOG> --deploy
   ```

## 4. Deploy da Stack Completa (API + Web PWA) no Coolify (VPS Contabo)
1. Criar novo recurso **Docker Compose** conectado a `draraiany-source/Carajas360novo`, branch `homologacao/finalizacao-comercial`, apontando para `deploy/docker-compose.homolog.yml`.
2. Configurar as variáveis de ambiente listadas em `deploy/env.homolog.example`, incluindo:
   - `APP_ENV=homolog`, `BACKEND_MODE=contabo`, `API_BASE_URL=` (vazio para same-origin `/api/`)
   - `FIREBASE_HOMOLOG_PROJECT=<ID_HOMOLOG>`, `GCLOUD_PROJECT=<ID_HOMOLOG>`
   - `FIREBASE_SERVICE_ACCOUNT_JSON=<BASE64_DA_CHAVE_SPARK>`
   - `STORAGE_SIGNING_SECRET=<openssl rand -hex 32>`, `INTERNAL_CRON_SECRET=<openssl rand -hex 32>`
   - `PAYMENTS_ENABLED=false`, `PUSH_ENABLED=false`, `AI_360_ENABLED=false`, `TRACKING_MAP_ENABLED=false`, `ENFORCE_APP_CHECK=false`
   - `HML_DOMAIN=hml.carajas360.grupo360tech.com.br`
3. Ativar **Basic Auth** no Coolify/Traefik para manter o ambiente estritamente privado.
4. Verificar após subir:
   - `https://hml.carajas360.grupo360tech.com.br/healthz` → `200 ok`
   - `https://hml.carajas360.grupo360tech.com.br/api/healthz` → `200` com `"blazeRequired":false`, `"callablesCount":61`, `"paymentsEnabled":false`, `"ai360RealEnabled":false`
   - `https://hml.carajas360.grupo360tech.com.br/manifest.json` → `theme_color: #146B34`
   - Validação real no iPhone seguindo `deploy/HOMOLOGACAO_IPHONE_CHECKLIST.md`.

## 5. Backup diário na VPS Contabo (Firestore + Volume Persistente `/data/storage`)
Agendar via cron (usuário não-root, retenção mínima 14 dias, sem apagar backups anteriores):
```bash
0 3 * * * BACKUP_SOURCE_DIR=/backups/carajas360-hml-export STORAGE_SOURCE_DIR=/var/lib/docker/volumes/carajas360_hml_storage/_data GCLOUD_PROJECT=<ID_HOMOLOG> /opt/carajas360/deploy/backup-restore.sh backup /backups/carajas360-archives
```

## 6. Build nativo Android/iOS apontando para a API Contabo
Para gerar APK ou IPA de homologação consumindo a API própria na Contabo (sem Blaze):
```bash
flutter build apk --release \
  --dart-define=APP_ENV=homolog \
  --dart-define=BACKEND_MODE=contabo \
  --dart-define=API_BASE_URL=https://hml.carajas360.grupo360tech.com.br \
  --dart-define=TRACKING_MAP_ENABLED=false
```

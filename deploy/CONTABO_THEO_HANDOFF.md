# Handoff Técnico de Infraestrutura — Theo (VPS Contabo + Coolify + Firebase Homologação)

> **Objetivo:** Publicar o Carajás 360 (PR #6 / branch `homologacao/finalizacao-comercial`) em ambiente **privado de homologação** na **VPS Contabo via Coolify** (hospedagem exclusiva — **nunca utilizar Render**), com HTTPS válido e Firebase separado, sem alterar produção e com custo adicional **R\$ 0**.
>
> **Conteúdo do pacote definitivo (`carajas360-homolog-contabo-latest.tar.gz`):** `build/web/` (PWA release), `source/carajas360-source.tar.gz` (código-fonte íntegro via `git archive`), `deploy/` (Dockerfiles, Nginx, Compose, scripts de backup/restauração, configurador Firebase, manual de instalação/reversão, checklist iPhone e Matriz 360 Control), `firebase/` (regras e índices) e `SHA256SUMS.txt`.

---

## 1. Diagnóstico atual do domínio definitivo
- Endereço definitivo de referência: `https://carajas360.grupo360tech.com.br` (apresentou erro TLS `net::ERR_CERT_AUTHORITY_INVALID` em 28/12/2026).
- **Ação no Coolify / Traefik (Contabo):**
  1. Confirmar DNS `A` do subdomínio privado de homologação (`hml.carajas360.grupo360tech.com.br`) e do domínio definitivo (`carajas360.grupo360tech.com.br`) apontando exclusivamente para o IPv4 da VPS Contabo.
  2. Garantir portas `80/tcp` e `443/tcp` abertas no firewall (`ufw status`) para o desafio HTTP-01 do Let's Encrypt.
  3. Validar `certresolver=letsencrypt` no proxy Traefik do Coolify (e conferir se não há proxy laranja com modo SSL flexível bloqueando renovação).
  4. **Não alterar** o container/rota oficial de produção sem aprovação expressa.

## 2. Projeto Firebase separado de homologação
1. Criar projeto Firebase gratuito (Spark / sem faturamento) dedicado à homologação (ex.: `carajas360-hml`).
2. Habilitar Authentication (E-mail/Senha e domínios autorizados incluindo `hml.carajas360.grupo360tech.com.br` e `carajas360.grupo360tech.com.br`), Firestore e Storage.
3. Executar o script fail-closed já validado no pacote (ele recusa automaticamente `carajas360-a17c5` e qualquer projeto `*prod*`):
   ```bash
   bash deploy/configure-firebase-homolog.sh --project <ID_HOMOLOG> --dry-run
   bash deploy/configure-firebase-homolog.sh --project <ID_HOMOLOG> --deploy
   ```
4. Variáveis nas Cloud Functions de homologação (sem segredos no Git):
   - `APP_ENV=homolog`
   - `PAYMENTS_ENABLED=false`
   - `PUSH_ENABLED=false`
   - `AI_360_ENABLED=false`
   - `ENFORCE_APP_CHECK=false` (habilitar para `true` somente após cadastrar App Check Web reCAPTCHA + Android Play Integrity + iOS App Attest).
5. Após publicar o PWA, seguir o roteiro real de validação em `deploy/HOMOLOGACAO_IPHONE_CHECKLIST.md`.

## 3. Deploy do PWA no Coolify (VPS Contabo)
1. Criar novo recurso **Docker Compose** (ou **Dockerfile**) conectado a `draraiany-source/Carajas360novo`, branch `homologacao/finalizacao-comercial`.
2. Apontar para `deploy/Dockerfile.web` (ou `deploy/docker-compose.homolog.yml`).
3. Definir Build Args / Environment Variables no Coolify:
   - `APP_ENV=homolog`
   - `FIREBASE_HOMOLOG_PROJECT=<ID_HOMOLOG>`
   - `TRACKING_MAP_ENABLED=false`
   - `APP_CHECK_ENABLED=false` (ou `true` + `APP_CHECK_WEB_SITE_KEY=<SITE_KEY>` quando cadastrado)
   - `HML_DOMAIN=hml.carajas360.grupo360tech.com.br`
4. Ativar **Basic Auth** no Coolify/Traefik para manter o ambiente estritamente privado.
5. Verificar:
   - `https://hml.carajas360.grupo360tech.com.br/healthz` → `200 ok`
   - `https://hml.carajas360.grupo360tech.com.br/manifest.json` → `theme_color: #146B34`
   - Teste de instalação PWA no iPhone (Safari → Compartilhar → Adicionar à Tela de Início) e Android (Chrome → Instalar app).

## 4. Backup diário na VPS Contabo
Agendar via cron (usuário não-root, retenção mínima 14 dias, sem apagar backups anteriores):
```bash
0 3 * * * BACKUP_SOURCE_DIR=/backups/carajas360-hml-export GCLOUD_PROJECT=<ID_HOMOLOG> /opt/carajas360/deploy/backup-restore.sh backup /backups/carajas360-archives
```

## 5. Auditoria de documentos legados (somente após criar cópia/homologação)
Antes de qualquer abertura comercial em produção, rodar `functions/tools/auditLegacyProviderDocs.js` em modo `dryRun: true` contra uma cópia isolada para inventariar eventuais campos legados (`documentUrl`, `selfieUrl`, `documents`, `certificates`) sem expor URLs.

# Procedimento de Instalação, Homologação Privada e Reversão — Carajás 360

> **Escopo:** VPS Contabo já contratada + Coolify + Firebase Spark gratuito (**sem plano Blaze**, orçamento adicional **R\$ 0**).  
> **Regra obrigatória:** Nunca sobrescrever o ambiente oficial de produção (`carajas360.grupo360tech.com.br` / Firebase `carajas360-a17c5`) durante homologação.

---

## 1. Diagnóstico do endereço atual (`https://carajas360.grupo360tech.com.br`)

Durante a auditoria em 28/12/2026, o acesso HTTPS ao endereço `https://carajas360.grupo360tech.com.br` retornou erro de certificado TLS (`net::ERR_CERT_AUTHORITY_INVALID`), típico de:
- certificado autoassinado padrão do Traefik/Coolify ainda não emitido pelo Let's Encrypt; ou
- DNS apontando para IP diferente / porta 80 bloqueada no firewall da Contabo durante o desafio HTTP-01.

**Ação recomendada na VPS Contabo (sem alterar produção sem aprovação):**
1. Conferir DNS do subdomínio privado de homologação (`hml.carajas360.grupo360tech.com.br`) apontando para o IPv4 da VPS Contabo.
2. Conferir no Coolify se o Traefik está com portas `80` e `443` liberadas no `ufw`/firewall e `certresolver=letsencrypt` ativo.

---

## 2. Pré-requisitos de Homologação Privada (Plano Firebase Spark — R\$ 0)

1. Criar projeto Firebase **separado** no plano **Spark gratuito** (nunca `carajas360-a17c5`, sem ativar Blaze):
   - Ativar apenas **Authentication** (E-mail/Senha) e **Cloud Firestore**.
   - NÃO ativar Cloud Functions nem Firebase Storage (ambos rodam no container próprio `carajas360-hml-api` na Contabo).
2. Executar o configurador fail-closed (recusa produção automaticamente):
   ```bash
   bash deploy/configure-firebase-homolog.sh --project <ID_DO_PROJETO_HOMOLOG> --dry-run
   bash deploy/configure-firebase-homolog.sh --project <ID_DO_PROJETO_HOMOLOG> --deploy
   ```
   O script executa `flutterfire configure` e `firebase deploy --only firestore:rules,firestore:indexes` (100% compatível com o plano Spark gratuito).
3. Gerar uma chave de **Service Account** no projeto Spark de homologação (Firebase Console → Contas de serviço) e armazená-la somente na variável `FIREBASE_SERVICE_ACCOUNT_JSON` (Base64) do Coolify.

---

## 3. Instalação no Coolify (VPS Contabo — Stack de 2 Containers)

1. No painel do Coolify, criar um **novo recurso** do tipo **Docker Compose** conectado ao repositório `draraiany-source/Carajas360novo`, branch `homologacao/finalizacao-comercial`, arquivo `deploy/docker-compose.homolog.yml`.
2. Configurar as variáveis conforme `deploy/env.homolog.example`:
   - `APP_ENV=homolog`, `BACKEND_MODE=contabo`, `API_BASE_URL=` (vazio para same-origin `/api/`)
   - `FIREBASE_HOMOLOG_PROJECT=<ID_DO_PROJETO_HOMOLOG>`, `GCLOUD_PROJECT=<ID_DO_PROJETO_HOMOLOG>`
   - `FIREBASE_SERVICE_ACCOUNT_JSON=<BASE64_SERVICE_ACCOUNT>`
   - `STORAGE_SIGNING_SECRET=<64_HEX>`, `INTERNAL_CRON_SECRET=<64_HEX>`
   - `PAYMENTS_ENABLED=false`, `PUSH_ENABLED=false`, `AI_360_ENABLED=false`, `TRACKING_MAP_ENABLED=false`, `ENFORCE_APP_CHECK=false`
   - `HML_DOMAIN=hml.carajas360.grupo360tech.com.br`
3. Confirmar o volume persistente nomeado `carajas360_hml_storage` montado em `/data/storage` no serviço `carajas360-hml-api`.
4. Ativar **proteção privada** no Coolify (Basic Auth no Traefik) para impedir acesso público antes da aprovação comercial.
5. Validar após o deploy:
   - `https://hml.carajas360.grupo360tech.com.br/healthz` → `200 ok`
   - `https://hml.carajas360.grupo360tech.com.br/api/healthz` → `200` (`blazeRequired: false`, `callablesCount: 61`)
   - `https://hml.carajas360.grupo360tech.com.br/manifest.json` → `theme_color: #146B34`, `name: Carajás 360`
   - Instalação PWA no Safari (iPhone → Compartilhar → Adicionar à Tela de Início) e Chrome (Android → Instalar app)
   - Recuperação de sessão após recarregar o PWA

---

## 4. Backup e Recuperação (Banco Firestore + Armazenamento Contabo)

O script `deploy/backup-restore.sh` cria pacotes `.tar.gz` combinados (exportação de banco + volume `/data/storage`) com verificação obrigatória de integridade SHA-256 e trava contra alterações acidentais no projeto de produção:

```bash
# 1. Criar backup verificado combinado (Firestore + Storage persistente Contabo)
BACKUP_SOURCE_DIR=/backups/export_firestore \
STORAGE_SOURCE_DIR=/var/lib/docker/volumes/carajas360_hml_storage/_data \
GCLOUD_PROJECT=<ID_HOMOLOG> \
  bash deploy/backup-restore.sh backup /backups/carajas360

# 2. Verificar integridade do arquivo e do hash SHA-256
bash deploy/backup-restore.sh verify /backups/carajas360/carajas360_<ID>_<STAMP>.tar.gz

# 3. Restaurar em diretórios isolados para validação/recuperação
RESTORE_DEST_DIR=/backups/restore_teste \
RESTORE_STORAGE_DEST_DIR=/backups/restore_storage_teste \
  bash deploy/backup-restore.sh restore /backups/carajas360/carajas360_<ID>_<STAMP>.tar.gz
```

Recomenda-se agendar execução diária via cron na VPS Contabo mantendo retenção mínima de 14 dias (nunca excluir backups anteriores manualmente).

---

## 5. Procedimento de Reversão (Rollback)

### Web PWA + Backend API Contabo (Coolify)
1. Abrir a stack no Coolify (`carajas360-hml-web` + `carajas360-hml-api`) → aba **Deployments**.
2. Selecionar o deployment anterior saudável e clicar em **Redeploy / Rollback** (ou reverter a tag/commit Git e acionar deploy). O volume nomeado `carajas360_hml_storage` é preservado intacto entre deploys.
3. Validar `GET /healthz`, `GET /api/healthz` e `GET /manifest.json` (servidos com `Cache-Control: no-cache, no-store, must-revalidate`).

### Regras Firestore e Armazenamento Persistente
1. Fazer checkout do commit anterior aprovado (`git checkout <SHA_ANTERIOR>`).
2. Reimplantar somente as regras Spark no projeto alvo:
   ```bash
   firebase use <ID_DO_PROJETO_HOMOLOG>
   firebase deploy --only firestore:rules,firestore:indexes
   ```
3. Se necessário restaurar dados/arquivos em homologação, utilizar o pacote verificado pelo `deploy/backup-restore.sh restore`.

---

## 6. Checklist de Lançamento Comercial

- [ ] Aprovação visual e funcional na homologação privada (`hml.carajas360.grupo360tech.com.br`)
- [ ] Certificado HTTPS válido (sem `ERR_CERT_AUTHORITY_INVALID`) em homologação e produção
- [ ] Projeto Firebase Spark de homologação separado + container `carajas360-hml-api` testados ponta a ponta (cliente, prestador, empresa, admin)
- [ ] `flutterfire configure --project=carajas360-a17c5` executado localmente (fora do Git) somente na janela de lançamento
- [ ] App Check habilitado (Web reCAPTCHA/Enterprise, Android Play Integrity, iOS App Attest) antes de `ENFORCE_APP_CHECK=true`
- [ ] Auditoria/migração de eventuais documentos legados em `providers` antes de expor produção
- [ ] Definição comercial de preços/condições em `config/commercialPlans` (quando autorizado)
- [ ] Gateway de pagamento real + webhook de estorno validados em sandbox antes de `PAYMENTS_ENABLED=true`
- [ ] Autorização explícita antes de ativar `AI_360_ENABLED=true` e `config/featureFlags.ai360Central=true`
- [ ] Projeto Xcode definitivo (`ios/Runner.xcodeproj`) recriado em Mac com bundle ID `br.com.servicoconecta` + keystore Android de upload fora do Git para publicação nas lojas

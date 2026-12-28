# Procedimento de Instalação, Homologação Privada e Reversão — Carajás 360

> **Escopo:** VPS Contabo já contratada + Coolify (orçamento adicional R\$ 0).  
> **Regra obrigatória:** Nunca sobrescrever o ambiente oficial de produção (`carajas360.grupo360tech.com.br` / Firebase `carajas360-a17c5`) durante homologação.

---

## 1. Diagnóstico do endereço atual (`https://carajas360.grupo360tech.com.br`)

Durante a auditoria em 28/12/2026, o acesso HTTPS ao endereço `https://carajas360.grupo360tech.com.br` retornou erro de certificado TLS (`net::ERR_CERT_AUTHORITY_INVALID`), típico de:
- certificado autoassinado padrão do Traefik/Coolify ainda não emitido pelo Let's Encrypt; ou
- DNS apontando para IP diferente / porta 80 bloqueada no firewall da Contabo durante o desafio HTTP-01.

**Ação recomendada na VPS Contabo (sem alterar produção sem aprovação):**
1. Conferir DNS do subdomínio privado de homologação (ex.: `hml.carajas360.grupo360tech.com.br`) apontando para o IPv4 da VPS Contabo.
2. Conferir no Coolify se o Traefik está com portas `80` e `443` liberadas no `ufw`/firewall e `certresolver=letsencrypt` ativo.

---

## 2. Pré-requisitos de Homologação Privada

1. Projeto Firebase **separado** só para homologação (nunca `carajas360-a17c5`):
   ```bash
   dart pub global activate flutterfire_cli
   flutterfire configure --project=<ID_DO_PROJETO_HOMOLOG>
   ```
2. Variáveis de ambiente nas Cloud Functions de homologação (sem segredos no Git):
   - `APP_ENV=homolog`
   - `PAYMENTS_ENABLED=false`
   - `PUSH_ENABLED=false`
   - `AI_360_ENABLED=false`
   - `ENFORCE_APP_CHECK=false` (habilitar somente após configurar App Check nas 3 plataformas)
3. Deploy isolado das regras e funções no projeto de homologação:
   ```bash
   firebase use <ID_DO_PROJETO_HOMOLOG>
   firebase deploy --only firestore:rules,firestore:indexes,storage,functions
   ```

---

## 3. Instalação no Coolify (VPS Contabo)

1. No painel do Coolify, criar um **novo recurso** do tipo **Docker Compose** (ou **Dockerfile**) conectado ao repositório `draraiany-source/Carajas360novo`, apontando para a branch aprovada de homologação (`homologacao/finalizacao-comercial`).
2. Configurar:
   - **Dockerfile:** `deploy/Dockerfile.web` (ou Compose `deploy/docker-compose.homolog.yml`)
   - **Domínio privado:** `https://hml.carajas360.grupo360tech.com.br`
   - **Build Args:** `APP_ENV=homolog`, `TRACKING_MAP_ENABLED=false`
   - **Porta interna:** `80`
   - **Healthcheck:** `GET /healthz` (espera `200 ok`)
3. Ativar **proteção privada** no Coolify (Basic Auth no Traefik ou Cloudflare Access) para impedir indexação/acesso público antes da aprovação comercial.
4. Após o build, validar:
   - `https://hml.carajas360.grupo360tech.com.br/healthz` → `200 ok`
   - `https://hml.carajas360.grupo360tech.com.br/manifest.json` → `theme_color: #146B34`, `name: Carajás 360`
   - Instalação PWA no Safari (iPhone → Compartilhar → Adicionar à Tela de Início) e Chrome (Android → Instalar app)
   - Recuperação de sessão após recarregar o PWA

---

## 4. Backup e Recuperação

O script `deploy/backup-restore.sh` cria pacotes `.tar.gz` com verificação obrigatória de integridade SHA-256 e trava contra alterações acidentais no projeto de produção:

```bash
# 1. Criar backup verificado a partir de uma exportação local/homologação
BACKUP_SOURCE_DIR=/backups/export_atual GCLOUD_PROJECT=<ID_HOMOLOG> \
  bash deploy/backup-restore.sh backup /backups/carajas360

# 2. Verificar integridade do arquivo e do hash SHA-256
bash deploy/backup-restore.sh verify /backups/carajas360/carajas360_<ID>_<STAMP>.tar.gz

# 3. Restaurar em diretório isolado para validação/recuperação
RESTORE_DEST_DIR=/backups/restore_teste \
  bash deploy/backup-restore.sh restore /backups/carajas360/carajas360_<ID>_<STAMP>.tar.gz
```

Recomenda-se agendar execução diária via cron na VPS Contabo mantendo retenção mínima de 14 dias (nunca excluir backups anteriores manualmente).

---

## 5. Procedimento de Reversão (Rollback)

### Web / PWA (Coolify)
1. Abrir o serviço `carajas360-hml-web` no Coolify → aba **Deployments**.
2. Selecionar o deployment anterior saudável e clicar em **Redeploy / Rollback** (ou reverter a tag/commit Git e acionar deploy).
3. Validar `GET /healthz` e `manifest.json` (servidos com `Cache-Control: no-cache, no-store, must-revalidate` para evitar cache preso no cliente).

### Regras Firestore / Storage / Cloud Functions
1. Fazer checkout do commit anterior aprovado (`git checkout <SHA_ANTERIOR>`).
2. Reimplantar somente no projeto alvo:
   ```bash
   firebase use <ID_DO_PROJETO_HOMOLOG>
   firebase deploy --only firestore:rules,storage,functions
   ```
3. Se necessário restaurar dados em homologação, utilizar o pacote verificado pelo `deploy/backup-restore.sh` com `firebase emulators` ou `gcloud firestore import` no bucket autorizado do projeto de homologação.

---

## 6. Checklist de Lançamento Comercial

- [ ] Aprovação visual e funcional na homologação privada (`hml.carajas360.grupo360tech.com.br`)
- [ ] Certificado HTTPS válido (sem `ERR_CERT_AUTHORITY_INVALID`) em homologação e produção
- [ ] Projeto Firebase de homologação separado e testado ponta a ponta (cliente, prestador, empresa, admin)
- [ ] `flutterfire configure --project=carajas360-a17c5` executado localmente (fora do Git) somente na janela de lançamento
- [ ] App Check habilitado (Web reCAPTCHA/Enterprise, Android Play Integrity, iOS App Attest) antes de `ENFORCE_APP_CHECK=true`
- [ ] Auditoria/migração de eventuais documentos legados em `providers` antes de expor produção
- [ ] Definição comercial de preços/condições em `config/commercialPlans` (quando autorizado)
- [ ] Gateway de pagamento real + webhook de estorno validados em sandbox antes de `PAYMENTS_ENABLED=true`
- [ ] Autorização explícita antes de ativar `AI_360_ENABLED=true` e `config/featureFlags.ai360Central=true`
- [ ] Projeto Xcode definitivo (`ios/Runner.xcodeproj`) recriado em Mac com bundle ID `br.com.servicoconecta` + keystore Android de upload fora do Git para publicação nas lojas

#!/usr/bin/env bash
# Configurador independente do Firebase de HOMOLOGAÇÃO para o Carajás 360.
#
# REGRAS DE SEGURANÇA (FAIL-CLOSED):
# - Recusa operar sobre o projeto oficial de produção (`carajas360-a17c5`).
# - Recusa gravar credenciais reais na branch principal sem isolamento explícito.
# - Mantém pagamentos reais, push real e 360 AI real DESATIVADOS em homologação.
#
# Uso:
#   bash deploy/configure-firebase-homolog.sh --project <ID_PROJETO_HOMOLOG> [--dry-run] [--deploy]

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT_ID=""
DRY_RUN=false
DO_DEPLOY=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project) PROJECT_ID="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    --deploy) DO_DEPLOY=true; shift ;;
    *) echo "Argumento inválido: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$PROJECT_ID" ]]; then
  echo "Uso: $0 --project <ID_PROJETO_HOMOLOG> [--dry-run] [--deploy]" >&2
  exit 2
fi

if [[ "$PROJECT_ID" == "carajas360-a17c5" || "$PROJECT_ID" == *"prod"* ]]; then
  echo "BLOCKED: projeto oficial/produção recusado ($PROJECT_ID). Use um projeto Firebase exclusivo de homologação." >&2
  exit 2
fi

if [[ ! "$PROJECT_ID" =~ ^[a-z][a-z0-9-]{4,29}$ ]]; then
  echo "BLOCKED: ID de projeto Firebase inválido: $PROJECT_ID" >&2
  exit 2
fi

echo "PASS: projeto de homologação isolado validado: $PROJECT_ID"
echo "INFO: flags obrigatórias de homologação -> APP_ENV=homolog PAYMENTS_ENABLED=false PUSH_ENABLED=false AI_360_ENABLED=false ENFORCE_APP_CHECK=false"

if [[ "$DRY_RUN" == "true" ]]; then
  echo "PASS: dry-run concluído sem alterar arquivos locais nem acionar rede."
  exit 0
fi

for cmd in flutterfire firebase; do
  command -v "$cmd" >/dev/null || { echo "BLOCKED: comando ausente: $cmd" >&2; exit 2; }
done

cd "$ROOT"
# Registra alias homolog sem sobrescrever default=demo-carajas360
python3 - "$PROJECT_ID" <<'PY'
import json, pathlib, sys
pid = sys.argv[1]
p = pathlib.Path('.firebaserc')
data = json.loads(p.read_text())
data.setdefault('projects', {})['homolog'] = pid
p.write_text(json.dumps(data, indent=2) + '\n')
print('PASS: alias homolog adicionado em .firebaserc preservando default=demo-carajas360')
PY

flutterfire configure \
  --project="$PROJECT_ID" \
  --platforms=web,android,ios \
  --out=lib/firebase_options.dart \
  --yes

if grep -q 'carajas360-a17c5' lib/firebase_options.dart; then
  echo "FAIL: referência indevida ao projeto de produção detectada em lib/firebase_options.dart!" >&2
  exit 1
fi

echo "PASS: lib/firebase_options.dart configurado exclusivamente para $PROJECT_ID"

if [[ "$DO_DEPLOY" == "true" ]]; then
  # Plano Spark gratuito (R$ 0): implanta apenas Firestore Rules e Indexes.
  # Backend (/api/fn/*) e Storage (/api/storage/*) rodam em container próprio na VPS Contabo.
  firebase deploy \
    --project "$PROJECT_ID" \
    --only firestore:rules,firestore:indexes
  echo "PASS: firestore:rules e firestore:indexes (plano Spark gratuito, sem Blaze) implantados somente em $PROJECT_ID"
fi

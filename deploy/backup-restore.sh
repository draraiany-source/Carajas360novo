#!/usr/bin/env bash
# Backup e recuperação verificados com SHA-256 para Carajás 360 (homologação / Contabo VPS).
# Suporta:
#   - Exportação de banco de dados (BACKUP_SOURCE_DIR — ex.: exportação Firestore/Auth)
#   - Volume persistente Contabo (STORAGE_SOURCE_DIR — ex.: /data/storage do carajas360-hml-api)
#   - Backup combinado (ambos no mesmo arquivo .tar.gz com manifest.json e SHA-256)
#
# Trava fail-closed: recusa operar em produção (carajas360-a17c5) sem confirmação explícita
# fora de scripts automatizados. Nunca apaga backups anteriores.

set -euo pipefail

ACTION="${1:-}"
TARGET_DIR="${2:-}"
PROJECT_ID="${GCLOUD_PROJECT:-demo-carajas360}"

if [[ -z "$ACTION" || -z "$TARGET_DIR" ]]; then
  echo "Uso: $0 <backup|restore|verify> <diretorio_destino_ou_arquivo_tar_gz>" >&2
  exit 2
fi

if [[ "$PROJECT_ID" == "carajas360-a17c5" && "${ALLOW_PROD_BACKUP_READ:-false}" != "true" ]]; then
  echo "BLOCKED: projeto oficial de produção bloqueado por padrão." >&2
  exit 2
fi

case "$ACTION" in
  backup)
    SRC_DB="${BACKUP_SOURCE_DIR:-}"
    SRC_STORAGE="${STORAGE_SOURCE_DIR:-}"
    if [[ -z "$SRC_DB" && -z "$SRC_STORAGE" ]]; then
      echo "BLOCKED: defina BACKUP_SOURCE_DIR (banco Firestore/Auth) e/ou STORAGE_SOURCE_DIR (volume Contabo /data/storage)." >&2
      exit 2
    fi
    if [[ -n "$SRC_DB" && ! -d "$SRC_DB" ]]; then
      echo "BLOCKED: BACKUP_SOURCE_DIR inexistente: $SRC_DB" >&2
      exit 2
    fi
    if [[ -n "$SRC_STORAGE" && ! -d "$SRC_STORAGE" ]]; then
      echo "BLOCKED: STORAGE_SOURCE_DIR inexistente: $SRC_STORAGE" >&2
      exit 2
    fi

    mkdir -p "$TARGET_DIR"
    STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
    ARCHIVE="${TARGET_DIR}/carajas360_${PROJECT_ID}_${STAMP}.tar.gz"

    if [[ -n "$SRC_DB" && -z "$SRC_STORAGE" ]]; then
      # Modo compatível legado: apenas diretório de banco
      tar -czf "$ARCHIVE" -C "$SRC_DB" .
    else
      # Modo Contabo completo: banco (opcional) + volume de storage persistente + manifest.json
      STAGE="$(mktemp -d)"
      trap 'rm -rf "$STAGE"' EXIT
      HAS_DB=false
      HAS_STORAGE=false
      if [[ -n "$SRC_DB" ]]; then
        mkdir -p "$STAGE/firestore"
        cp -a "$SRC_DB/." "$STAGE/firestore/"
        HAS_DB=true
      fi
      if [[ -n "$SRC_STORAGE" ]]; then
        mkdir -p "$STAGE/storage"
        cp -a "$SRC_STORAGE/." "$STAGE/storage/"
        HAS_STORAGE=true
      fi
      cat > "$STAGE/manifest.json" <<EOF
{
  "projectId": "${PROJECT_ID}",
  "timestampUtc": "${STAMP}",
  "includesFirestoreExport": ${HAS_DB},
  "includesContaboStorage": ${HAS_STORAGE},
  "blazeRequired": false
}
EOF
      tar -czf "$ARCHIVE" -C "$STAGE" .
    fi

    sha256sum "$ARCHIVE" > "${ARCHIVE}.sha256"
    echo "PASS: backup criado em ${ARCHIVE}"
    cat "${ARCHIVE}.sha256"
    ;;
  verify)
    if [[ ! -f "$TARGET_DIR" || ! -f "${TARGET_DIR}.sha256" ]]; then
      echo "FAIL: arquivo de backup ou checksum ausente: $TARGET_DIR" >&2
      exit 1
    fi
    sha256sum -c "${TARGET_DIR}.sha256"
    tar -tzf "$TARGET_DIR" >/dev/null
    echo "PASS: integridade SHA-256 e estrutura tar.gz verificadas."
    ;;
  restore)
    DEST_DIR="${RESTORE_DEST_DIR:-}"
    if [[ -z "$DEST_DIR" ]]; then
      echo "BLOCKED: defina RESTORE_DEST_DIR com diretório isolado de recuperação." >&2
      exit 2
    fi
    if [[ ! -f "$TARGET_DIR" || ! -f "${TARGET_DIR}.sha256" ]]; then
      echo "FAIL: backup ou checksum ausente: $TARGET_DIR" >&2
      exit 1
    fi
    sha256sum -c "${TARGET_DIR}.sha256"
    mkdir -p "$DEST_DIR"
    tar -xzf "$TARGET_DIR" -C "$DEST_DIR"
    if [[ -n "${RESTORE_STORAGE_DEST_DIR:-}" && -d "${DEST_DIR}/storage" ]]; then
      mkdir -p "${RESTORE_STORAGE_DEST_DIR}"
      cp -a "${DEST_DIR}/storage/." "${RESTORE_STORAGE_DEST_DIR}/"
      echo "PASS: volume Contabo restaurado em ${RESTORE_STORAGE_DEST_DIR}"
    fi
    echo "PASS: backup restaurado e verificado em ${DEST_DIR}"
    ;;
  *)
    echo "Ação inválida: $ACTION (use backup, verify ou restore)" >&2
    exit 2
    ;;
esac

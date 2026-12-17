#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${PGSERVICE:?Configure uma conexão PostgreSQL do Phone Center em pg_service.conf}"
: "${SUPABASE_STORAGE_REMOTE:?Configure o remoto S3 de origem no rclone}"
: "${RESTIC_REPOSITORY:?Configure o repositório externo criptografado}"
: "${RESTIC_PASSWORD_FILE:?Configure o arquivo protegido com a chave do restic}"
: "${BACKUP_WORKDIR:?Configure um diretório de staging em volume criptografado}"
export PGSERVICE RESTIC_REPOSITORY RESTIC_PASSWORD_FILE

for tool in pg_dump pg_restore rclone restic flock; do
  command -v "$tool" >/dev/null
done

staging="$BACKUP_WORKDIR/phonecenter"
mkdir -p "$staging/storage"
exec 9>"$staging/.lock"
flock -n 9
trap 'printf "Backup Phone Center falhou na linha %s\n" "$LINENO" >&2' ERR

# Arquivo lógico consistente do PostgreSQL, incluindo schemas de Auth e Storage.
# Validar a versão do cliente e o procedimento de restore no destino de ensaio.
pg_dump --format=custom --file="$staging/phonecenter.dump.partial"
pg_restore --list "$staging/phonecenter.dump.partial" >"$staging/postgres-toc.txt"
mv "$staging/phonecenter.dump.partial" "$staging/phonecenter.dump"

# O dump guarda o catálogo do Storage. A cópia S3 guarda os arquivos em si.
# copy mantém no staging objetos removidos, para proteger referências do dump.
rclone copy "$SUPABASE_STORAGE_REMOTE" "$staging/storage"
rclone check --one-way "$SUPABASE_STORAGE_REMOTE" "$staging/storage"

cd "$staging"
restic backup --tag phonecenter-supabase phonecenter.dump postgres-toc.txt storage
restic snapshots --tag phonecenter-supabase --latest 1

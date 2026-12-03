#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Instalador Seguro do n8n para PhoneCenterCRM (VPS 13.140.36.50)
# Uso:
#   curl -fsSL https://raw.githubusercontent.com/messiasgmgc-max/PAINELCELULAR/main/infra/crm/n8n/install-n8n.sh | bash
#   (ou informe domínio customizado: N8N_DOMAIN=flow.phonecenter.tech bash install-n8n.sh)
# =============================================================================

N8N_DIR="/opt/phonecenter-n8n"
N8N_DOMAIN="${N8N_DOMAIN:-n8n.phonecenter.tech}"
COMPOSE_URL="https://raw.githubusercontent.com/messiasgmgc-max/PAINELCELULAR/main/infra/crm/n8n/docker-compose.yml"

echo "==> 1. Auditando recursos da VPS (somente leitura)..."
free -h
df -h /

echo "==> 2. Verificando redes Docker necessárias..."
for net in coolify phonecenter-crm_evocrm_net evolution_default; do
  if ! docker network inspect "$net" >/dev/null 2>&1; then
    echo "ERRO: Rede Docker '$net' não encontrada. Abortando com segurança."
    exit 1
  fi
done

echo "==> 3. Preparando diretório $N8N_DIR..."
mkdir -p "$N8N_DIR"
cd "$N8N_DIR"

curl -fsSL "$COMPOSE_URL" -o "$N8N_DIR/docker-compose.yml"

if [ ! -f "$N8N_DIR/.env" ]; then
  ENC_KEY="$(openssl rand -hex 32)"
  cat > "$N8N_DIR/.env" <<EOF
N8N_DOMAIN=${N8N_DOMAIN}
N8N_ENCRYPTION_KEY=${ENC_KEY}
EOF
  chmod 600 "$N8N_DIR/.env"
  echo "==> .env criado com N8N_ENCRYPTION_KEY segura (chmod 600)."
else
  echo "==> .env existente preservado."
fi

echo "==> 4. Subindo container phonecenter_n8n (mem_limit 512m, sem tocar em outros containers)..."
docker compose up -d

echo ""
echo "✅ n8n instalado com sucesso!"
echo "🌐 Acesse: https://${N8N_DOMAIN}"
echo "📌 Certifique-se de que o DNS A '${N8N_DOMAIN}' aponta para 13.140.36.50."

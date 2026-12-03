# STATE.md — Estado Vivo do PhoneCenterCRM

> **Regra:** Mantenha este arquivo curto (máx. ~100 linhas). Atualize no fim de toda sessão.

## 1. Infraestrutura & Acessos (Sem Segredos)
- **VPS IP:** `13.140.36.50` · **SSH:** `root@13.140.36.50:2222` ✅
- **Orquestrador:** Coolify `4.7.6` + `coolify-proxy` (`traefik:v3.6`, rede `coolify`, certresolver `letsencrypt`)
- **Apps pré-existentes (100% INTOCADOS):** `app.phonecenter.tech` (`PAINELCELULAR`), `evolution_api` (v2.3.7, rede `evolution_default`), `evolution_postgres`, `aster-*`
- **Monitoramento VPS:** `/opt/phonecenter-crm/health-monitor.sh` ativo a cada 5 min

## 2. Domínios & Endpoints Ativos
- **CRM (White-Label PhoneCenterCRM):** `https://crm.phonecenter.tech` (`HTTP 200` + TLS ✅)
- **CRM API Gateway:** `https://api-crm.phonecenter.tech` (`HTTP 200` + TLS ✅)
- **PhoneCenter ERP:** `https://app.phonecenter.tech` (`HTTP 200` + TLS ✅)
- **Suite Gerencial PhoneCenter CRM (`/crm-hub`):** `https://app.phonecenter.tech/crm-hub` *(Pós-Venda Turbo, Telefonia, Rodízio, Campanhas Anti-Ban, Kanban Grupos, Academy, Financeiro, Multi-Loja)*
- **Configuração Isolada por Loja (`/crm-config`):** `https://app.phonecenter.tech/crm-config` *(sessão ERP nativa + `bridge_token` / `webhook_token` isolados + Pós-Venda + SLA + Telefonia)*
- **Dashboard App Lateral (`/crm-sidebar`):** `https://app.phonecenter.tech/crm-sidebar?loja_id=<LOJA>&token=<BRIDGE_TOKEN_LOJA>` *(Estoque 1-clique + Reserva IMEI + Troca/Vision + Ranking/Evolução + Telefonia/Pix/Ops)*
- **Proposta Pública (`/proposta/<token>`)** & **Link na Bio (`/bio`)**: rotas públicas liberadas em `AuthContext.tsx` (vitrine `/bio` oculta aparelhos reservados)
- **MCP PhoneCenter (Streamable HTTP v3.0, 15 tools + 3 resources + 3 prompts):** `https://crmapi.phonecenter.tech/mcp` *(fallback imediato `https://app.phonecenter.tech/mcp` e alias `/api/crm-bridge/mcp` — compatível com Claude, ChatGPT, Antigravity, Gemini, Cursor e EvoCRM)*
- **APIs CRM Bridge (`/api/crm-bridge/*`):**
  - Core & Segurança: `health`, `minha-loja`, `config-loja`, `estoque`, `clientes/lookup`, `imei`, `simular`, `avaliar-foto-troca`
  - Vendas & Pós-Venda: `enviar-mensagem`, `pre-venda`, `propostas`, `pix-reserva`, `ranking`, `metas`, `pos-venda`, `notificar-os`
  - Canais, Operação & SaaS: `conexoes`, `tickets-ops`, `chat-interno`, `leads-anuncio`, `rodizio`, `campanhas`, `kanban-grupos`, `academy`, `telefonia`, `multi-loja/provisionar`
  - Webhooks: `webhooks/evo`, `webhooks/pagamento` (validação real API MP), `webhooks/telefonia`
- **Migrations SQL no Supabase:** `20261120_phonecenter_crm_modulos.sql`, `20261120_phonecenter_crm_fase6.sql`, `20261120_phonecenter_crm_loja_configs.sql`, **`20261121_phonecenter_crm_completo.sql`** *(rodar no SQL Editor)*
- **Gate & Multi-Loja SaaS:** exclusivo do plano `avancado` (R\$ 299/mês) + `vitalicio` + `super_admin`; provisionamento padrão `compartilhado` (tokens isolados + Time EvoCRM) e `isolado` Enterprise (`infra/crm/docker-compose.tenant.yml` via Coolify API).

## 3. O que Já Está Rodando em Produção
- **Stack EvoCRM Full (14 containers, `/opt/phonecenter-crm/`):** rodando com `EVOLUTION_API_URL=http://evolution_api:8080` (`hasEvolutionConfig: true`) e backup diário `03:30 UTC`.
- **Instagram Unified Login ATIVO em Produção (`infra/crm/patches/`):** patch Rails [instagram_unified_login.rb](../../infra/crm/patches/instagram_unified_login.rb) + `INSTAGRAM_CONFIG_ID` (`1715746990110674`) aplicados via [apply-instagram-unified.sh](../../infra/crm/patches/apply-instagram-unified.sh) em `evocrm_crm` e `evocrm_crm_sidekiq` (`enabled=true`, `evocrm_crm` `healthy`, `graph.facebook.com/v25.0`). Webhooks validados ao vivo: `https://api-crm.phonecenter.tech/webhooks/instagram` (`200 OK`), `/bot` (`200 OK`).
- **White-Label Atualizado ATIVO em `crm.phonecenter.tech`:** [infra/crm/branding/](../../infra/crm/branding/) sincronizado em `/opt/phonecenter-crm/branding/` e validado com `nginx -t` + `nginx -s reload` (badges SLA, launcher `Ctrl+K`, status real pós-login, logos oficiais, Dark/Light-Navy).
- **Suite ERP + CRM Bridge (`app.phonecenter.tech`):** rotas `/crm-hub`, `/crm-config`, `/crm-sidebar`, `/mcp` e `/api/crm-bridge/health` prontas.

## 4. Ações Rápidas para Ativar 100%
1. **Ativar domínio `crmapi.phonecenter.tech`:** criar registro DNS `A crmapi -> 13.140.36.50` e adicionar `https://crmapi.phonecenter.tech` nos domínios do app no Coolify (ou aplicar `infra/crm/traefik-crmapi-mcp.yml`). Sincronizar `infra/crm/branding/phonecenter-brand.js` em `/opt/phonecenter-crm/branding/`.
2. Conectar WhatsApp QR Code (Evolution) em `https://crm.phonecenter.tech/channels/new` e testar resposta no Instagram (`@astrogeekbh`).
3. Aplicar as migrations SQL pendentes no Supabase (especialmente `20261121_phonecenter_crm_completo.sql`).
4. Abrir `https://app.phonecenter.tech/crm-hub?tab=mcp` ou **🔌 MCP PhoneCenter** na sidebar do CRM para copiar o token e vincular Claude, ChatGPT, Antigravity e Gemini.

## 5. Log Compacto de Sessões
- **2026-11-20 (Sessão 1):** Infra EvoCRM 14 containers na VPS, SSL, Evolution API vinculada, White-Label Camada 3A e CRM Bridge inicial (Fases 4, 5 parcial, 6).
- **2026-11-21 (Sessão 2):** Correções/blindagem multi-loja, funções matadoras (1-clique chat/PDF, Pós-Venda Turbo, 8 tools MCP, IA Vision, IMEI Luhn, Telefonia), Suite `/crm-hub`, SaaS Multi-Loja e patch Instagram Unified Login (`instagram_unified_login.rb`), 586/586 testes verdes.
- **2026-11-23 (Sessão 3):** Ativado na VPS `13.140.36.50:2222` o patch **Instagram Unified Login** (`CONFIG_ID` `1715746990110674`), atualizado **White-Label** `/opt/phonecenter-crm/branding/`, e criadas páginas públicas `/privacidade`, `/termos` e `/exclusao-dados`.
- **2026-11-24 (Sessão 4):** Diagnosticado webhook Meta pendente + caixa sem agente; implementado em `instagram_unified_login.rb` sync híbrido a cada 30s (`PhoneCenter::InstagramUnifiedSyncJob` via `Sidekiq::Cron`), vínculo automático de agentes na caixa (`@astrogeekbh`) e fallback automático de envio sem tag `HUMAN_AGENT` no erro `#10` — conversas de `@messiasgc_` importadas e validadas ao vivo.
- **2026-12-01 (Sessão 5):** Implementado **MCP PhoneCenter v3.0** (Streamable HTTP `2025-06-18`/`2025-03-26`/`2024-11-05`) em `/mcp` (`crmapi.phonecenter.tech/mcp`) + **OAuth 2.1 PKCE + Dynamic Client Registration** (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/mcp-oauth/authorize`, `/api/mcp-oauth/*`) para login 1-clique no Claude/ChatGPT; **15 tools + 3 resources + 3 prompts**; tela guiada **1 · 2 · 3 + "O que você pode perguntar"** no CRM (`phonecenter-brand.js` + `phonecenter-theme.css`) e em `/crm-hub?tab=mcp`.
- **2026-12-03 (Sessão 6):** Instalado **n8n** na VPS (`/opt/phonecenter-n8n/`, container `phonecenter_n8n`, `mem_limit: 512m`, SSL Traefik em `https://n8n.phonecenter.tech`, redes `coolify` + `phonecenter-crm_evocrm_net` + `evolution_default`), sincronizado branding MCP em `/opt/phonecenter-crm/branding/` e aplicado roteamento Traefik `crmapi.phonecenter.tech` em `/data/coolify/proxy/dynamic/crmapi-mcp.yaml`.

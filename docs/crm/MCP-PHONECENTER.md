# MCP PhoneCenter (`https://crmapi.phonecenter.tech/mcp`)

O **MCP PhoneCenter** é o servidor oficial **Model Context Protocol (Streamable HTTP — specs `2025-06-18`, `2025-03-26` e `2024-11-05`)** integrado ao PhoneCenterCRM & PhoneCenter ERP.

Permite vincular sua loja (com **token isolado por tenant**) a qualquer IA com suporte a conectores MCP:
- **Claude** (Claude.ai Conectores, Claude Desktop, Claude Code CLI)
- **ChatGPT** (Conectores / Modo Desenvolvedor MCP)
- **Antigravity** (`mcp_config.json`)
- **Gemini** (Gemini CLI `~/.gemini/settings.json` & SDKs Google AI)
- **Cursor, Windsurf, VS Code, n8n, EvoCRM** e qualquer cliente HTTP MCP.

---

## 1. Endpoints & Autenticação

- **Endpoint Oficial:** `https://crmapi.phonecenter.tech/mcp`
- **Endpoint Alternativo Imediato:** `https://app.phonecenter.tech/mcp` *(e alias legado `/api/crm-bridge/mcp`)*
- **Métodos de Token aceitos (isolado por loja em `crm_loja_configs.bridge_token`):**
  1. `Authorization: Bearer <BRIDGE_TOKEN>` *(padrão recomendado)*
  2. `X-PhoneCenter-CRM-Key: <BRIDGE_TOKEN>`
  3. `X-API-Key: <BRIDGE_TOKEN>`
  4. Query string `?token=<BRIDGE_TOKEN>` *(ideal para conectores web sem campo de Header)*

Onde gerenciar, copiar, testar e rotacionar o token:
- **Dentro do CRM (`crm.phonecenter.tech`):** Sidebar → **🔌 MCP PhoneCenter** (ou `Ctrl+K` → aba **🔌 MCP PhoneCenter**)
- **Central Suite:** `https://app.phonecenter.tech/crm-hub?tab=mcp`
- **Configurações da Loja:** `https://app.phonecenter.tech/crm-config`

---

## 2. Capacidades Expostas (15 Tools + 3 Resources + 3 Prompts)

### Tools de Leitura (`readOnlyHint: true`)
1. `consultar_estoque` — Estoque ao vivo com atalhos (`15pm`, `16 pro`), bateria, cor, preço e texto WhatsApp
2. `simular_troca_e_parcelas` — Avaliação de iPhone usado + taxas reais da maquininha (1x–18x)
3. `consultar_cliente_garantia` — Perfil Cliente 360º (compras, garantias ativas, OS)
4. `consultar_imei` — Validação Luhn GSMA 15 dígitos + histórico no estoque/vendas/OS
5. `resumo_ranking_vendas` — Faturamento, ticket médio, top modelos e ranking por vendedor
6. `listar_vendas_recentes` — Vendas recentes filtráveis por período/busca
7. `listar_ordens_servico` — Ordens de Serviço da assistência técnica
8. `listar_agendamentos` — Visitas, retiradas e avaliações de troca agendadas
9. `listar_conversas_crm` — Conversas ativas do PhoneCenterCRM (WhatsApp/Instagram)
10. `ler_mensagens_conversa_crm` — Histórico de mensagens de uma conversa do CRM

### Tools de Ação (`readOnlyHint: false`)
11. `gerar_proposta_oficial` — Cria proposta comercial salva com link público (`/proposta/...`)
12. `gerar_pix_reserva` — Gera Pix Copia e Cola / Mercado Pago / Asaas de sinal de reserva
13. `agendar_visita_loja` — Cria agendamento de visita/retirada no ERP
14. `enviar_mensagem_crm` — Envia mensagem ou nota interna no CRM / WhatsApp Evolution API
15. `transferir_para_vendedor` — Escala via rodízio do setor e registra resumo no chat interno

### Resources & Prompts
- **Resources:** `phonecenter://loja/resumo`, `phonecenter://estoque/disponivel`, `phonecenter://taxas/maquininha`
- **Prompts:** `atendimento_cliente_iphone`, `relatorio_gerencial_loja`, `orcamento_troca_whatsapp`

---

## 3. Ativação do Domínio `crmapi.phonecenter.tech` na Produção (1 minuto)

1. **DNS:** Crie o registro `A`:
   - Nome: `crmapi`
   - IPv4: `13.140.36.50`
2. **Coolify (Recomendado — 1 clique):**
   - Abra o app `PAINELCELULAR` no Coolify (`https://app.phonecenter.tech`).
   - Em **Domains**, adicione `,https://crmapi.phonecenter.tech` ao lado de `https://app.phonecenter.tech`.
   - Salve e faça **Redeploy** (Traefik emite SSL Let's Encrypt automaticamente).
   - *(Alternativa sem redeploy: copie `infra/crm/traefik-crmapi-mcp.yml` para `/data/coolify/proxy/dynamic/crmapi-mcp.yaml` na VPS.)*
3. **Atualizar White-Label no CRM (`crm.phonecenter.tech`):**
   - Sincronize `infra/crm/branding/phonecenter-brand.js` para `/opt/phonecenter-crm/branding/phonecenter-brand.js` na VPS (o Nginx serve com `no-cache`, sem reiniciar o CRM).
4. **Teste rápido via `curl`:**
   ```bash
   curl -s https://crmapi.phonecenter.tech/mcp \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer <SEU_TOKEN>" \
     -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
   ```

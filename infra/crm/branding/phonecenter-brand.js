(function () {
  'use strict';

  const BRAND_NAME = 'PhoneCenterCRM';
  const ERP_URL = 'https://app.phonecenter.tech';
  const HUB_URL = ERP_URL + '/crm-hub';
  const BIO_URL = ERP_URL + '/bio';
  const API_BASE = 'https://api-crm.phonecenter.tech';
  const MCP_OFFICIAL_URL = 'https://crmapi.phonecenter.tech/mcp';
  const STATUS_KEY = 'pc_crm_login_status';
  const STATUS_PENDING_KEY = 'pc_crm_login_status_pending';
  const THEME_KEY = 'pc_crm_workspace_theme';
  const DOCK_COLLAPSED_KEY = 'pc_crm_dock_collapsed';
  const RATES_KEY = 'pc_crm_installment_rates_v1';
  const STORE_CFG_KEY = 'pc_crm_store_cfg_v1';
  const GEMINI_CFG_KEY = 'pc_crm_gemini_cfg_v1';
  const TROCA_TPL_KEY = 'pc_crm_troca_template_v1';
  const LUCAS_IMPORTS_LOJA_ID = 'e2858e7b-3046-4211-ac06-3ad45e3ea6af';
  const DEFAULT_TROCA_TEMPLATE = [
    '📱 *Orçamento de Troca*',
    '',
    'Pegamos o seu *{{modelo_usado}}* com *{{valor_volta}}* de volta no *{{modelo_novo}}* (valor à vista {{valor_novo}}).',
    '',
    '💳 *No cartão:* 12x de {{parcela_12x}}',
    '',
    '✅ *6 meses de garantia*',
    '🎁 *Brindes inclusos:* capa, película e carregador',
    '',
    '_Avaliação sujeita à conferência presencial do aparelho._',
    'Bora fechar? 🚀',
  ].join('\n');

  const DEFAULT_RATES = {
    debito: 1.99,
    1: 3.15,
    2: 4.99,
    3: 5.99,
    4: 6.99,
    5: 7.99,
    6: 8.99,
    7: 9.99,
    8: 10.99,
    9: 11.99,
    10: 12.99,
    11: 13.99,
    12: 14.99,
    15: 17.99,
    18: 20.99,
  };

  function showToast(msg) {
    const old = document.querySelector('.pc-toast');
    if (old) old.remove();
    const t = document.createElement('div');
    t.className = 'pc-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  function formatBRL(v) {
    return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function loadRates() {
    try {
      const raw = window.localStorage.getItem(RATES_KEY);
      if (!raw) return Object.assign({}, DEFAULT_RATES);
      return Object.assign({}, DEFAULT_RATES, JSON.parse(raw));
    } catch {
      return Object.assign({}, DEFAULT_RATES);
    }
  }

  function saveRates(rates) {
    try {
      window.localStorage.setItem(RATES_KEY, JSON.stringify(rates));
    } catch {
      // ignora
    }
  }

  function loadStoreCfg() {
    try {
      const raw = window.localStorage.getItem(STORE_CFG_KEY);
      if (!raw) return { lojaId: '', token: '', lojas: [] };
      const parsed = JSON.parse(raw);
      return {
        lojaId: parsed.lojaId || '',
        token: parsed.token || '',
        lojas: Array.isArray(parsed.lojas) ? parsed.lojas : [],
      };
    } catch {
      return { lojaId: '', token: '', lojas: [] };
    }
  }

  function saveStoreCfg(cfg) {
    try {
      window.localStorage.setItem(STORE_CFG_KEY, JSON.stringify(cfg));
    } catch {
      // ignora
    }
  }

  function insertTextIntoChat(text) {
    const editable =
      document.querySelector('[contenteditable="true"][role="textbox"]') ||
      document.querySelector('.ProseMirror[contenteditable="true"]') ||
      document.querySelector('textarea[placeholder*="mensagem" i], textarea[placeholder*="message" i], textarea');

    if (editable) {
      editable.focus();
      if (editable.tagName === 'TEXTAREA' || editable.tagName === 'INPUT') {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        if (nativeSetter) {
          nativeSetter.call(editable, text);
        } else {
          editable.value = text;
        }
        editable.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        document.execCommand('insertText', false, text);
        editable.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const ov = document.getElementById('pc-suite-overlay');
      if (ov) ov.classList.remove('open');
      showToast('Texto inserido na caixa de mensagem!');
      return true;
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    showToast('Copiado! Abra uma conversa e pressione Ctrl+V.');
    return false;
  }

  const SUITE_ITEMS = [
    { sec: 'PRINCIPAL', title: 'Central CRM Suite', desc: 'Visão geral e KPIs reais', url: HUB_URL + '?tab=visao-geral' },
    { sec: 'INTEGRAÇÕES IA', title: 'MCP PhoneCenter', desc: 'Claude, ChatGPT, Antigravity & Gemini', url: HUB_URL + '?tab=mcp' },
    { sec: 'AUTOMAÇÃO IA', title: 'Pós-Venda Turbo IA', desc: 'D+7 Google, Upgrade D+90/180/300', url: HUB_URL + '?tab=pos-venda' },
    { sec: 'ATENDIMENTO', title: 'Rodízio Inteligente', desc: 'Setores, horário e limite', url: HUB_URL + '?tab=rodizio' },
    { sec: 'TELEFONIA', title: 'CRM Phone (VoIP)', desc: 'Discador e popup Cliente 360º', url: HUB_URL + '?tab=telefonia' },
    { sec: 'CAMPANHAS', title: 'Campanhas Anti-Ban', desc: 'Segmentos ERP + delay seguro', url: HUB_URL + '?tab=campanhas' },
    { sec: 'KANBAN', title: 'Kanban Grupos WhatsApp', desc: 'Fornecedores & Atacado VIP', url: HUB_URL + '?tab=kanban-grupos' },
    { sec: 'CRM & METAS', title: 'Ranking & Minha Evolução', desc: 'Metas, ticket médio e comissão', url: HUB_URL + '?tab=metas' },
    { sec: 'TREINAMENTO', title: 'CRM Academy', desc: 'Playbooks e scripts de iPhone', url: HUB_URL + '?tab=academy' },
    { sec: 'SISTEMA', title: 'Configurações & Tokens', desc: 'Instância, Pix, Meta CAPI, SLA', url: ERP_URL + '/crm-config' },
    { sec: 'SISTEMA', title: 'PhoneCenter ERP', desc: 'Estoque, PDV, OS e Garantias', url: ERP_URL },
    { sec: 'VITRINE', title: 'Link na Bio Dinâmico', desc: 'Catálogo ao vivo da loja', url: BIO_URL },
  ];

  function enforceTitle() {
    if (!document.title || /(evo\s*(crm|ai)|evolution\s*(crm|ai))/i.test(document.title)) {
      document.title = BRAND_NAME + ' — Central de Atendimento & Vendas';
    }
  }

  function applySavedWorkspaceTheme() {
    const saved = window.localStorage.getItem(THEME_KEY) || 'dark';
    if (saved === 'light-navy') {
      document.documentElement.classList.add('pc-light-workspace');
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.remove('pc-light-workspace');
    }
  }

  function replaceBrandAssets(root) {
    const imgs = (root || document).querySelectorAll('img');
    imgs.forEach((img) => {
      const src = img.getAttribute('src') || '';
      const alt = img.getAttribute('alt') || '';
      if (
        src.includes('logo.svg') ||
        src.includes('hover-evolution') ||
        /evo\s*(crm|ai|foundation)/i.test(alt)
      ) {
        if (img.dataset.pcBranded) return;
        img.dataset.pcBranded = '1';
        img.setAttribute('src', '/phonecenter-logo.png');
        img.setAttribute('alt', BRAND_NAME);
        img.style.objectFit = 'contain';
        img.style.borderRadius = '8px';
      }
    });

    const walker = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.parentElement) return NodeFilter.FILTER_REJECT;
        const tag = node.parentElement.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT') {
          return NodeFilter.FILTER_REJECT;
        }
        return /(evo\s*(crm|ai)|evolution\s*(crm|ai))/i.test(node.nodeValue || '')
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });
    const toUpdate = [];
    let current;
    while ((current = walker.nextNode())) toUpdate.push(current);
    toUpdate.forEach((node) => {
      node.nodeValue = (node.nodeValue || '')
        .replace(/Evo\s*CRM\s*Community/gi, BRAND_NAME)
        .replace(/Evolution\s*CRM/gi, BRAND_NAME)
        .replace(/Evolution\s*AI/gi, BRAND_NAME)
        .replace(/Evo\s*CRM/gi, BRAND_NAME)
        .replace(/Evo\s*AI/gi, BRAND_NAME);
    });

    (root || document).querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => {
      ['placeholder', 'title', 'aria-label'].forEach((attr) => {
        const val = el.getAttribute(attr);
        if (val && /(evo\s*(crm|ai)|evolution\s*(crm|ai))/i.test(val)) {
          el.setAttribute(
            attr,
            val
              .replace(/Evo\s*CRM\s*Community/gi, BRAND_NAME)
              .replace(/Evolution\s*CRM/gi, BRAND_NAME)
              .replace(/Evolution\s*AI/gi, BRAND_NAME)
              .replace(/Evo\s*CRM/gi, BRAND_NAME)
              .replace(/Evo\s*AI/gi, BRAND_NAME)
          );
        }
      });
    });
  }

  // Descobre Bearer token da sessão do EvoCRM no localStorage/cookies para aplicar status real
  function extractCrmAuthToken() {
    const directKeys = ['token', 'access_token', 'auth_token', 'jwt', 'cw_auth_token', 'evo_token'];
    for (let i = 0; i < directKeys.length; i++) {
      const v = window.localStorage.getItem(directKeys[i]);
      if (v && v.length > 16) return v.replace(/^"|"$/g, '');
    }
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k || k.startsWith('pc_')) continue;
        const raw = window.localStorage.getItem(k) || '';
        if (raw.startsWith('{')) {
          const obj = JSON.parse(raw);
          const candidate = obj?.access_token || obj?.token || obj?.jwt || obj?.accessToken;
          if (typeof candidate === 'string' && candidate.length > 16) return candidate;
        }
      }
    } catch {
      // ignora
    }
    return '';
  }

  let applyingStatus = false;
  async function syncAvailabilityAfterLogin() {
    const isLogin = /\/(login|auth|sign[-_]?in)/i.test(window.location.pathname);
    if (isLogin) return;
    if (window.localStorage.getItem(STATUS_PENDING_KEY) !== '1') return;
    if (applyingStatus) return;

    const status = window.localStorage.getItem(STATUS_KEY) || 'online';
    applyingStatus = true;

    const headers = { 'Content-Type': 'application/json' };
    const authToken = extractCrmAuthToken();
    if (authToken) headers.Authorization = 'Bearer ' + authToken;

    try {
      let ok = false;
      const res1 = await fetch(API_BASE + '/api/v1/profile/availability', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ availability: status }),
      }).catch(() => null);
      if (res1 && res1.ok) ok = true;

      if (!ok) {
        const res2 = await fetch(API_BASE + '/api/v1/profile', {
          method: 'PATCH',
          headers,
          credentials: 'include',
          body: JSON.stringify({ availability: status, availability_status: status }),
        }).catch(() => null);
        if (res2 && res2.ok) ok = true;
      }

      if (ok) {
        window.localStorage.removeItem(STATUS_PENDING_KEY);
      }
    } finally {
      applyingStatus = false;
    }
  }

  // Seletor "Entrar como: Online / Ausente / Offline" na tela de Login
  function enhanceLoginScreen() {
    const isLogin = /\/(login|auth|sign[-_]?in)/i.test(window.location.pathname);
    if (!isLogin) return;
    if (document.getElementById('pc-login-status-box')) return;

    const form = document.querySelector('form');
    const submitBtn = form && form.querySelector('button[type="submit"]');
    if (!form || !submitBtn) return;

    const saved = window.localStorage.getItem(STATUS_KEY) || 'online';
    const box = document.createElement('div');
    box.id = 'pc-login-status-box';
    box.innerHTML =
      '<label for="pc-login-status-select">Entrar como</label>' +
      '<select id="pc-login-status-select">' +
      '<option value="online">🟢 Online (recebe atendimentos do rodízio)</option>' +
      '<option value="busy">🟡 Ausente / Ocupado</option>' +
      '<option value="offline">⚫ Offline</option>' +
      '</select>' +
      '<div class="pc-hint">Ausente e Offline não recebem novos atendimentos automáticos do rodízio.</div>';

    const select = box.querySelector('#pc-login-status-select');
    if (select) {
      select.value = saved;
      select.addEventListener('change', (e) => {
        window.localStorage.setItem(STATUS_KEY, e.target.value);
        window.localStorage.setItem(STATUS_PENDING_KEY, '1');
      });
    }

    form.addEventListener('submit', () => {
      window.localStorage.setItem(STATUS_PENDING_KEY, '1');
    });

    submitBtn.parentElement.insertBefore(box, submitBtn);
  }

  // Converte tempos relativos em badges visuais de SLA (amarelo >= 15m, vermelho >= 2h / 1d+)
  function parseRelativeMinutes(txt) {
    const s = (txt || '').trim().toLowerCase();
    let m = s.match(/^(?:há\s*)?(\d+)\s*(?:d|dia|dias)$/i);
    if (m) return Number(m[1]) * 1440;
    m = s.match(/^(?:há\s*)?(\d+)\s*(?:h|hr|hora|horas)$/i);
    if (m) return Number(m[1]) * 60;
    m = s.match(/^(?:há\s*)?(\d+)\s*(?:m|min|minuto|minutos)$/i);
    if (m) return Number(m[1]);
    return null;
  }

  function applySlaVisualBadges() {
    if (/\/(login|auth|widget)/i.test(window.location.pathname)) return;
    const candidates = document.querySelectorAll('time, span, small');
    for (let i = 0; i < candidates.length && i < 600; i++) {
      const el = candidates[i];
      if (el.dataset.pcSla || el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 16) continue;
      const mins = parseRelativeMinutes(txt);
      if (mins == null) continue;
      el.dataset.pcSla = '1';
      if (mins >= 120) {
        el.classList.add('pc-sla-crit');
        el.title = 'SLA Crítico: conversa aguardando há ' + txt;
      } else if (mins >= 15) {
        el.classList.add('pc-sla-warn');
        el.title = 'SLA Atenção: conversa aguardando há ' + txt;
      }
    }
  }

  function openSuiteTab(tabName) {
    const ov = document.getElementById('pc-suite-overlay');
    if (!ov) return;
    ov.classList.add('open');
    ov.querySelectorAll('.pc-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    ov.querySelectorAll('.pc-suite-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.pane === tabName);
    });
    if (tabName === 'atalhos') {
      const inp = ov.querySelector('#pc-suite-search');
      if (inp) setTimeout(() => inp.focus(), 40);
    } else if (tabName === 'taxas') {
      const val = ov.querySelector('#pc-calc-valor');
      if (val) setTimeout(() => val.focus(), 40);
    } else if (tabName === 'lojas') {
      const q = ov.querySelector('#pc-store-search');
      if (q) setTimeout(() => q.focus(), 40);
    }
  }

  // Modal Launcher PT-BR (Ctrl+K) com Abas: Atalhos, Taxas de Parcelamento e Lojas PhoneCenter
  function ensureSuiteModal() {
    if (document.getElementById('pc-suite-overlay')) return;
    if (!document.body) return;

    const overlay = document.createElement('div');
    overlay.id = 'pc-suite-overlay';
    overlay.innerHTML =
      '<div id="pc-suite-modal">' +
      '<div class="pc-suite-head">' +
      '<img src="/phonecenter-logo.png" alt="" style="width:24px;height:24px;border-radius:6px" />' +
      '<input id="pc-suite-search" placeholder="Buscar função do PhoneCenterCRM (Pós-Venda, Rodízio, Telefonia, Campanhas...)" />' +
      '<button id="pc-suite-theme-btn" type="button" title="Alternar Tema Dark / Light Navy" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;border-radius:8px;padding:4px 9px;font-size:11px;cursor:pointer">Tema</button>' +
      '<button id="pc-suite-close" type="button" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;border-radius:8px;padding:4px 9px;font-size:11px;cursor:pointer">ESC</button>' +
      '</div>' +
      '<div class="pc-suite-tabs">' +
      '<button type="button" class="pc-tab-btn active" data-tab="atalhos">⚡ Atalhos</button>' +
      '<button type="button" class="pc-tab-btn" data-tab="mcp">🔌 MCP PhoneCenter</button>' +
      '<button type="button" class="pc-tab-btn" data-tab="taxas">💳 Parcelamento</button>' +
      '<button type="button" class="pc-tab-btn" data-tab="troca">🔄 Avaliação Troca</button>' +
      '<button type="button" class="pc-tab-btn" data-tab="gemini">🤖 IA Google Gemini</button>' +
      '<button type="button" class="pc-tab-btn" data-tab="lojas">🏪 Estoque</button>' +
      '</div>' +
      '<div class="pc-suite-pane active" data-pane="atalhos">' +
      '<div class="pc-suite-grid" id="pc-suite-grid"></div>' +
      '</div>' +
      '<div class="pc-suite-pane" data-pane="taxas">' +
      '<div class="pc-form-row">' +
      '<div class="pc-field"><label>Aparelho / Produto (opcional)</label><input id="pc-calc-produto" placeholder="Ex: iPhone 15 Pro 256GB" /></div>' +
      '<div class="pc-field"><label>Valor à Vista (R$)</label><input id="pc-calc-valor" type="number" step="0.01" min="0" value="3500" /></div>' +
      '<div class="pc-field"><label>Entrada / Troca (R$)</label><input id="pc-calc-entrada" type="number" step="0.01" min="0" value="0" /></div>' +
      '<div class="pc-field"><label>Modo da Taxa</label><select id="pc-calc-modo"><option value="repassar">Repassar ao cliente (loja recebe 100%)</option><option value="absorver">Absorver taxa (desconta do lojista)</option></select></div>' +
      '</div>' +
      '<div class="pc-form-row" style="margin-top:6px">' +
      '<div class="pc-field"><label>Formato de Envio</label><select id="pc-calc-formato"><option value="resumo">Resumo (6x, 10x, 12x, 18x)</option><option value="completa">Tabela Completa (1x até 18x)</option><option value="selecionadas">Apenas Parcelas Marcadas</option></select></div>' +
      '<div class="pc-field" style="display:flex;align-items:flex-end;gap:8px"><label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:11px;color:#cbd5e1"><input id="pc-calc-show-total" type="checkbox" /> Mostrar total com juros</label></div>' +
      '</div>' +
      '<div class="pc-actions-row">' +
      '<button type="button" class="pc-btn pc-btn-primary" id="pc-calc-insert">💬 Colar Simulação no Chat</button>' +
      '<button type="button" class="pc-btn" id="pc-calc-copy">📋 Copiar Texto</button>' +
      '<button type="button" class="pc-btn" id="pc-calc-sync-loja">🔄 Taxas da Loja</button>' +
      '<button type="button" class="pc-btn" id="pc-calc-reset">↺ Padrão</button>' +
      '</div>' +
      '<table class="pc-calc-table"><thead><tr><th>Sel</th><th>Forma</th><th>Taxa (%)</th><th>Parcela</th><th>Total</th><th>Líquido</th><th>Enviar</th></tr></thead><tbody id="pc-calc-tbody"></tbody></table>' +
      '</div>' +
      '<div class="pc-suite-pane" data-pane="troca">' +
      '<div class="pc-form-row">' +
      '<div class="pc-field"><label>Modelo Usado (Cliente)</label><input id="pc-troca-usado" placeholder="Ex: iPhone 13 128GB" /></div>' +
      '<div class="pc-field"><label>Valor Avaliado do Usado (R$)</label><input id="pc-troca-valor" type="number" step="0.01" min="0" placeholder="2100" /></div>' +
      '<div class="pc-field"><label>Modelo Novo (Loja)</label><input id="pc-troca-novo" placeholder="Ex: iPhone 15 Pro 256GB" /></div>' +
      '<div class="pc-field"><label>Valor do Modelo Novo (R$)</label><input id="pc-troca-valor-novo" type="number" step="0.01" min="0" placeholder="5490" /></div>' +
      '</div>' +
      '<div class="pc-form-row" style="margin-top:6px">' +
      '<div class="pc-field"><label>Ou Valor da Volta Direto (R$ — opcional)</label><input id="pc-troca-volta" type="number" step="0.01" min="0" placeholder="Calcula automático se vazio" /></div>' +
      '<div class="pc-field"><label>Nome do Cliente (opcional)</label><input id="pc-troca-cliente" placeholder="Ex: João" /></div>' +
      '</div>' +
      '<div class="pc-actions-row">' +
      '<button type="button" class="pc-btn pc-btn-green" id="pc-troca-enviar-avaliacao">🔄 Gerar Orçamento de Troca</button>' +
      '<button type="button" class="pc-btn pc-btn-primary" id="pc-troca-pedir">📋 Pedir Dados da Volta</button>' +
      '<button type="button" class="pc-btn" id="pc-troca-agendar">📍 Agendar Conferência</button>' +
      '<button type="button" class="pc-btn" id="pc-troca-edit-tpl">✏️ Editar Texto Fixo</button>' +
      '</div>' +
      '<div id="pc-troca-tpl-box" style="display:none;margin-top:8px;padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--muted)">' +
      '<div style="font-size:11px;color:var(--muted-foreground);margin-bottom:6px">Variáveis: <code>{{modelo_usado}}</code>, <code>{{valor_volta}}</code>, <code>{{modelo_novo}}</code>, <code>{{valor_novo}}</code>, <code>{{valor_troca}}</code>, <code>{{parcela_12x}}</code></div>' +
      '<textarea id="pc-troca-tpl-input" rows="6" style="width:100%"></textarea>' +
      '<div class="pc-actions-row" style="margin-top:6px;margin-bottom:0"><button type="button" class="pc-btn pc-btn-primary" id="pc-troca-save-tpl">💾 Salvar Texto Fixo</button><button type="button" class="pc-btn" id="pc-troca-reset-tpl">↺ Restaurar Padrão</button></div>' +
      '</div>' +
      '<textarea id="pc-troca-preview" rows="8" style="width:100%;margin-top:8px;line-height:1.45" placeholder="A prévia da mensagem pronta aparecerá aqui..."></textarea>' +
      '<div class="pc-actions-row" style="margin-top:6px;margin-bottom:0">' +
      '<button type="button" class="pc-btn pc-btn-primary" id="pc-troca-colar-preview">💬 Colar no Chat</button>' +
      '<button type="button" class="pc-btn" id="pc-troca-copiar-preview">📋 Copiar</button>' +
      '</div>' +
      '</div>' +
      '<div class="pc-suite-pane" data-pane="gemini">' +
      '<div class="pc-form-row">' +
      '<div class="pc-field"><label>Ação Google Gemini</label><select id="pc-gem-acao"><option value="responder">💬 Responder Cliente</option><option value="melhorar">✨ Melhorar / Corrigir Texto</option><option value="objecao">🛡️ Quebrar Objeção de Preço</option><option value="avaliar_troca_texto">🔄 Analisar Descrição de Troca</option><option value="livre">🧠 Prompt Livre</option></select></div>' +
      '<div class="pc-field"><label>Modelo Google IA</label><select id="pc-gem-modelo"><option value="gemini-2.5-flash">Gemini 2.5 Flash (Rápido)</option><option value="gemini-2.5-pro">Gemini 2.5 Pro (Avançado)</option><option value="gemini-2.0-flash">Gemini 2.0 Flash</option></select></div>' +
      '<div class="pc-field"><label>Chave Google AI Studio (opcional — vazio usa servidor)</label><input id="pc-gem-key" type="password" placeholder="AIza... (opcional)" /></div>' +
      '</div>' +
      '<textarea id="pc-gem-input" rows="4" style="width:100%;margin-top:4px" placeholder="Cole aqui a mensagem do cliente ou seu rascunho..."></textarea>' +
      '<div class="pc-actions-row" style="margin-top:8px">' +
      '<button type="button" class="pc-btn pc-btn-primary" id="pc-gem-run">✨ Gerar com Google Gemini</button>' +
      '<button type="button" class="pc-btn pc-btn-green" id="pc-gem-insert">💬 Colar Resposta no Chat</button>' +
      '<button type="button" class="pc-btn" id="pc-gem-copy">📋 Copiar</button>' +
      '</div>' +
      '<div id="pc-gem-status" style="font-size:11.5px;color:var(--muted-foreground);margin-bottom:6px">IA Google Gemini pronta (alternativa nativa ao ChatGPT).</div>' +
      '<textarea id="pc-gem-output" rows="6" style="width:100%;line-height:1.45" placeholder="A resposta gerada pelo Google Gemini aparecerá aqui..."></textarea>' +
      '</div>' +
      '<div class="pc-suite-pane" data-pane="lojas">' +
      '<div class="pc-form-row">' +
      '<div class="pc-field"><label>Loja / ID (opcional — vazio usa padrão)</label><input id="pc-store-id" placeholder="ID ou slug da loja no PhoneCenter" /></div>' +
      '<div class="pc-field"><label>Token Bridge (opcional para estoque privado)</label><input id="pc-store-token" type="password" placeholder="x-crm-bridge-token" /></div>' +
      '</div>' +
      '<div class="pc-actions-row">' +
      '<input id="pc-store-search" placeholder="Buscar aparelho no estoque (ex: iPhone 14, 128GB, Pro Max)..." style="flex:1;min-width:180px;padding:7px 10px;border-radius:9px;border:1px solid rgba(255,255,255,0.14);background:#090d16;color:#fff;font-size:12px" />' +
      '<button type="button" class="pc-btn pc-btn-primary" id="pc-store-load">🔄 Buscar Estoque</button>' +
      '<button type="button" class="pc-btn pc-btn-green" id="pc-store-send-bio">🔗 Colar Vitrine no Chat</button>' +
      '</div>' +
      '<div id="pc-store-status" style="font-size:11px;color:#94a3b8;margin-bottom:8px">Clique em "Buscar Estoque" para carregar aparelhos ao vivo do PhoneCenter ERP.</div>' +
      '<div class="pc-stock-list" id="pc-stock-list"></div>' +
      '</div>' +
      '<div class="pc-suite-pane" data-pane="mcp">' +
      '<div class="pc-mcp-card">' +
      '<div class="pc-mcp-step">' +
      '<div class="pc-mcp-step-head">' +
      '<div class="pc-mcp-step-title"><span class="pc-mcp-badge">1</span><span>Copie o endereço do servidor MCP</span></div>' +
      '<button type="button" class="pc-btn" id="pc-mcp-test" style="padding:4px 9px;font-size:11px">⚡ Testar servidor</button>' +
      '</div>' +
      '<div class="pc-mcp-step-body">' +
      '<div class="pc-mcp-url-row">' +
      '<code class="pc-mcp-url-code" id="pc-mcp-url-display">' + MCP_OFFICIAL_URL + '</code>' +
      '<button type="button" class="pc-btn pc-btn-primary" id="pc-mcp-copy-url">📋 Copiar</button>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px">' +
      '<button type="button" id="pc-mcp-open-token" style="background:none;border:none;color:#3b82f6;font-weight:600;cursor:pointer;padding:0">🔑 Prefere token? Ver / copiar token</button>' +
      '<button type="button" id="pc-mcp-switch-ep" style="background:none;border:none;color:var(--muted-foreground,#94a3b8);text-decoration:underline;cursor:pointer;font-size:11px;padding:0">Usar app.phonecenter.tech/mcp agora</button>' +
      '</div>' +
      '<div id="pc-mcp-token-box" style="display:none;margin-top:8px;padding:10px;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,0.12));background:var(--background,#090d16)">' +
      '<div class="pc-mcp-url-row" style="margin-bottom:6px">' +
      '<input id="pc-mcp-token" type="password" placeholder="Sincronizando token da loja..." style="flex:1;min-width:0" />' +
      '<button type="button" class="pc-btn" id="pc-mcp-toggle-token">👁️</button>' +
      '<button type="button" class="pc-btn pc-btn-green" id="pc-mcp-copy-token">📋 Token</button>' +
      '</div>' +
      '<button type="button" class="pc-btn" id="pc-mcp-copy-url-token" style="width:100%;justify-content:center">🔗 Copiar endereço já com o token (?token=...)</button>' +
      '</div>' +
      '<div id="pc-mcp-status" style="font-size:11px;margin-top:6px;color:var(--muted-foreground,#94a3b8)"></div>' +
      '</div>' +
      '</div>' +
      '<div class="pc-mcp-step">' +
      '<div class="pc-mcp-step-head">' +
      '<div class="pc-mcp-step-title"><span class="pc-mcp-badge">2</span><span id="pc-mcp-step2-title">Cole no Claude</span></div>' +
      '<div class="pc-mcp-pills" id="pc-mcp-pills">' +
      '<button type="button" class="pc-mcp-pill active" data-mcp-ai="claude">Claude</button>' +
      '<button type="button" class="pc-mcp-pill" data-mcp-ai="chatgpt">ChatGPT</button>' +
      '<button type="button" class="pc-mcp-pill" data-mcp-ai="antigravity">Antigravity</button>' +
      '<button type="button" class="pc-mcp-pill" data-mcp-ai="gemini">Gemini</button>' +
      '<button type="button" class="pc-mcp-pill" data-mcp-ai="universal">Outro</button>' +
      '</div>' +
      '</div>' +
      '<div class="pc-mcp-step-body" id="pc-mcp-step2-body"></div>' +
      '</div>' +
      '<div class="pc-mcp-step">' +
      '<div class="pc-mcp-step-head">' +
      '<div class="pc-mcp-step-title"><span class="pc-mcp-badge">3</span><span>Faça a primeira pergunta</span></div>' +
      '</div>' +
      '<div class="pc-mcp-step-body">Numa conversa nova, confira no ícone de ferramentas se <strong>PhoneCenter</strong> está ativado e pergunte: <em>"Quais aparelhos tenho disponíveis no estoque hoje?"</em></div>' +
      '</div>' +
      '</div>' +
      '<div class="pc-mcp-card">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
      '<strong style="font-size:14px;color:var(--foreground,#fff)">O que você pode perguntar</strong>' +
      '<span style="font-size:11px;color:var(--muted-foreground,#94a3b8)">Clique para copiar</span>' +
      '</div>' +
      '<div class="pc-mcp-prompt-group">' +
      '<div class="pc-mcp-prompt-cat">Desempenho da equipe</div>' +
      '<button type="button" class="pc-mcp-prompt-btn" data-mcp-q="Qual vendedor mais vendeu esta semana?"><span>"Qual vendedor mais vendeu esta semana?"</span><span>📋</span></button>' +
      '<button type="button" class="pc-mcp-prompt-btn" data-mcp-q="Faça um ranking dos vendedores do mês com faturamento e ticket médio."><span>"Faça um ranking dos vendedores do mês com faturamento e ticket médio."</span><span>📋</span></button>' +
      '</div>' +
      '<div class="pc-mcp-prompt-group">' +
      '<div class="pc-mcp-prompt-cat">Estoque &amp; Trocas</div>' +
      '<button type="button" class="pc-mcp-prompt-btn" data-mcp-q="Quais iPhones 15 Pro Max tenho disponíveis no estoque agora?"><span>"Quais iPhones 15 Pro Max tenho disponíveis no estoque agora?"</span><span>📋</span></button>' +
      '<button type="button" class="pc-mcp-prompt-btn" data-mcp-q="Simule a troca de um iPhone 13 128GB bateria 86% por um iPhone 16 Pro em 12x."><span>"Simule a troca de um iPhone 13 128GB bateria 86% por um iPhone 16 Pro em 12x."</span><span>📋</span></button>' +
      '</div>' +
      '<div class="pc-mcp-prompt-group">' +
      '<div class="pc-mcp-prompt-cat">Atendimento, CRM &amp; Assistência</div>' +
      '<button type="button" class="pc-mcp-prompt-btn" data-mcp-q="Quais conversas estão abertas aguardando resposta no CRM?"><span>"Quais conversas estão abertas aguardando resposta no CRM?"</span><span>📋</span></button>' +
      '<button type="button" class="pc-mcp-prompt-btn" data-mcp-q="Quais ordens de serviço estão prontas para entrega hoje?"><span>"Quais ordens de serviço estão prontas para entrega hoje?"</span><span>📋</span></button>' +
      '</div>' +
      '</div>' +
      '<div class="pc-actions-row" style="margin-top:4px;margin-bottom:0;justify-content:space-between">' +
      '<a class="pc-btn" href="' + HUB_URL + '?tab=mcp" target="_blank" rel="noopener noreferrer" style="text-decoration:none">🔌 Abrir Painel Completo MCP</a>' +
      '<a class="pc-btn" href="' + ERP_URL + '/crm-config" target="_blank" rel="noopener noreferrer" style="text-decoration:none">🔄 Gerenciar / Rotacionar Token</a>' +
      '</div>' +
      '</div>' +
      '</div>';

    document.body.appendChild(overlay);

    const grid = overlay.querySelector('#pc-suite-grid');
    const search = overlay.querySelector('#pc-suite-search');
    const renderList = (filtro) => {
      const q = (filtro || '').trim().toLowerCase();
      const itens = SUITE_ITEMS.filter(
        (it) =>
          !q ||
          it.title.toLowerCase().includes(q) ||
          it.sec.toLowerCase().includes(q) ||
          it.desc.toLowerCase().includes(q)
      );
      grid.innerHTML = itens
        .map(
          (it) =>
            '<a class="pc-suite-item" href="' +
            it.url +
            '" target="_blank" rel="noopener noreferrer">' +
            '<span class="pc-suite-sec">' +
            it.sec +
            '</span>' +
            '<span class="pc-suite-title">' +
            it.title +
            '</span>' +
            '<span class="pc-suite-desc">' +
            it.desc +
            '</span></a>'
        )
        .join('');
    };

    renderList('');
    search.addEventListener('input', (e) => {
      openSuiteTab('atalhos');
      renderList(e.target.value);
    });

    overlay.querySelectorAll('.pc-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => openSuiteTab(btn.dataset.tab));
    });

    // --- Calculadora de Taxas & Parcelamento ---
    const calcProduto = overlay.querySelector('#pc-calc-produto');
    const calcValor = overlay.querySelector('#pc-calc-valor');
    const calcEntrada = overlay.querySelector('#pc-calc-entrada');
    const calcModo = overlay.querySelector('#pc-calc-modo');
    const calcFormato = overlay.querySelector('#pc-calc-formato');
    const calcShowTotal = overlay.querySelector('#pc-calc-show-total');
    const calcTbody = overlay.querySelector('#pc-calc-tbody');
    let rates = loadRates();
    let selectedInstallments = new Set([6, 10, 12, 18]);

    function computeRow(base, ratePct, parcelas, modo) {
      const taxa = Math.max(0, Number(ratePct) || 0) / 100;
      let totalCliente = base;
      let liquido = base;
      if (modo === 'repassar') {
        totalCliente = taxa < 0.99 ? base / (1 - taxa) : base;
        liquido = base;
      } else {
        totalCliente = base;
        liquido = base * (1 - taxa);
      }
      return {
        parcela: totalCliente / parcelas,
        totalCliente,
        liquido,
      };
    }

    function renderCalc() {
      const valor = Math.max(0, Number(calcValor.value) || 0);
      const entrada = Math.max(0, Math.min(valor, Number(calcEntrada.value) || 0));
      const financiar = Math.max(0, valor - entrada);
      const modo = calcModo.value;
      const rows = [
        { key: 'pix', label: 'Pix / Dinheiro', parcelas: 1, editable: false, selectable: false, rate: 0 },
        { key: 'debito', label: 'Débito', parcelas: 1, editable: true, selectable: false, rate: rates.debito },
      ];
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18].forEach((n) => {
        rows.push({ key: String(n), label: n + 'x Crédito', parcelas: n, editable: true, selectable: true, rate: rates[n] });
      });

      calcTbody.innerHTML = rows
        .map((r) => {
          const res = computeRow(financiar, r.rate, r.parcelas, modo);
          const rateCell = r.editable
            ? '<input class="pc-rate-inp" data-rate-key="' + r.key + '" type="number" step="0.01" min="0" max="60" value="' + Number(r.rate || 0).toFixed(2) + '" />'
            : '0.00%';
          const selCell = r.selectable
            ? '<input type="checkbox" class="pc-inst-sel" data-inst-n="' + r.parcelas + '"' + (selectedInstallments.has(r.parcelas) ? ' checked' : '') + ' />'
            : '—';
          return (
            '<tr>' +
            '<td>' + selCell + '</td>' +
            '<td><strong>' + r.label + '</strong></td>' +
            '<td>' + rateCell + '</td>' +
            '<td>' + (r.parcelas > 1 ? r.parcelas + 'x de ' + formatBRL(res.parcela) : formatBRL(res.totalCliente)) + '</td>' +
            '<td>' + formatBRL(res.totalCliente) + '</td>' +
            '<td style="color:#34d399">' + formatBRL(res.liquido) + '</td>' +
            '<td><button type="button" class="pc-btn" style="padding:2px 6px;font-size:11px" data-send-single="' + r.key + '" title="Enviar só esta opção no chat">💬</button></td>' +
            '</tr>'
          );
        })
        .join('');

      calcTbody.querySelectorAll('input.pc-rate-inp').forEach((inp) => {
        inp.addEventListener('change', (e) => {
          const k = e.target.dataset.rateKey;
          rates[k] = Math.max(0, Number(e.target.value) || 0);
          saveRates(rates);
          renderCalc();
        });
      });

      calcTbody.querySelectorAll('input.pc-inst-sel').forEach((chk) => {
        chk.addEventListener('change', (e) => {
          const n = Number(e.target.dataset.instN);
          if (e.target.checked) selectedInstallments.add(n);
          else selectedInstallments.delete(n);
        });
      });

      calcTbody.querySelectorAll('[data-send-single]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.sendSingle;
          const prod = (calcProduto.value || '').trim();
          const showTotal = Boolean(calcShowTotal && calcShowTotal.checked);
          const row = rows.find((r) => r.key === k);
          if (!row) return;
          const res = computeRow(financiar, row.rate, row.parcelas, modo);
          const header = prod ? '📱 *' + prod + '*\n' : '';
          const msg =
            row.parcelas > 1
              ? header + '💳 *' + row.parcelas + 'x de ' + formatBRL(res.parcela) + '*' + (showTotal ? ' (total ' + formatBRL(res.totalCliente) + ')' : '')
              : header + '⚡ *' + row.label + ':* ' + formatBRL(res.totalCliente);
          insertTextIntoChat(msg);
        });
      });
    }

    function buildCalcMessage() {
      const prod = (calcProduto.value || '').trim();
      const valor = Math.max(0, Number(calcValor.value) || 0);
      const entrada = Math.max(0, Math.min(valor, Number(calcEntrada.value) || 0));
      const financiar = Math.max(0, valor - entrada);
      const modo = calcModo.value;
      const formato = calcFormato ? calcFormato.value : 'resumo';
      const showTotal = Boolean(calcShowTotal && calcShowTotal.checked);
      const cfg = loadStoreCfg();
      const nomeLoja = cfg.lojaNome || 'Lucas Imports';
      const lines = [];
      lines.push(prod ? '📱 *' + prod + '* — ' + nomeLoja : '💳 *Simulação de Pagamento — ' + nomeLoja + '*');
      if (entrada > 0) {
        lines.push('💰 Valor à vista: ' + formatBRL(valor));
        lines.push('🔄 Entrada / Troca: -' + formatBRL(entrada));
        lines.push('📌 Restante a pagar: *' + formatBRL(financiar) + '*');
      } else {
        lines.push('⚡ *No Pix / À vista:* ' + formatBRL(financiar));
      }
      lines.push('');
      lines.push('💳 *Opções no Cartão:*');

      let listaParcelas = [6, 10, 12, 18];
      if (formato === 'completa') {
        listaParcelas = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18];
      } else if (formato === 'selecionadas') {
        const arr = Array.from(selectedInstallments).sort((a, b) => a - b);
        listaParcelas = arr.length ? arr : [6, 10, 12, 18];
      }

      listaParcelas.forEach((n) => {
        const res = computeRow(financiar, rates[n], n, modo);
        const base = '• ' + n + 'x de *' + formatBRL(res.parcela) + '*';
        lines.push(showTotal ? base + ' (total ' + formatBRL(res.totalCliente) + ')' : base);
      });
      lines.push('');
      lines.push('Qual opção fica melhor para você? 🚀');
      return lines.join('\n');
    }

    [calcValor, calcEntrada, calcModo].forEach((el) => el.addEventListener('input', renderCalc));
    overlay.querySelector('#pc-calc-insert').addEventListener('click', () => {
      insertTextIntoChat(buildCalcMessage());
    });
    overlay.querySelector('#pc-calc-copy').addEventListener('click', () => {
      const txt = buildCalcMessage();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => showToast('Simulação copiada!'));
      }
    });
    overlay.querySelector('#pc-calc-reset').addEventListener('click', () => {
      rates = Object.assign({}, DEFAULT_RATES);
      saveRates(rates);
      renderCalc();
      showToast('Taxas padrão restauradas!');
    });
    renderCalc();

    // --- Mensagens Prontas de Avaliação de Troca (Volta) com Texto Fixo + Variáveis ---
    const trocaCliente = overlay.querySelector('#pc-troca-cliente');
    const trocaNovo = overlay.querySelector('#pc-troca-novo');
    const trocaValorNovo = overlay.querySelector('#pc-troca-valor-novo');
    const trocaUsado = overlay.querySelector('#pc-troca-usado');
    const trocaValor = overlay.querySelector('#pc-troca-valor');
    const trocaVolta = overlay.querySelector('#pc-troca-volta');
    const trocaPreview = overlay.querySelector('#pc-troca-preview');
    const trocaTplBox = overlay.querySelector('#pc-troca-tpl-box');
    const trocaTplInput = overlay.querySelector('#pc-troca-tpl-input');

    function loadTrocaTemplate() {
      try {
        return window.localStorage.getItem(TROCA_TPL_KEY) || DEFAULT_TROCA_TEMPLATE;
      } catch {
        return DEFAULT_TROCA_TEMPLATE;
      }
    }

    function saveTrocaTemplate(tpl) {
      try {
        window.localStorage.setItem(TROCA_TPL_KEY, tpl);
      } catch {
        // ignora
      }
    }

    if (trocaTplInput) trocaTplInput.value = loadTrocaTemplate();

    function buildPedirTrocaMsg() {
      const cli = (trocaCliente.value || '').trim();
      const novo = (trocaNovo.value || '').trim();
      const cfg = loadStoreCfg();
      const lojaNome = cfg.lojaNome || 'Lucas Imports';
      const saudacao = cli ? 'Olá, *' + cli + '*! ' : 'Olá! ';
      const interesse = novo
        ? 'Para calcular a volta no *' + novo + '*, '
        : 'Para agilizar a avaliação do seu aparelho na troca, ';
      return [
        '📱 *Avaliação do seu aparelho na troca — ' + lojaNome + '*',
        '',
        saudacao + interesse + 'me envie por favor:',
        '',
        '1️⃣ *Modelo e armazenamento* (ex: iPhone 13 128GB)',
        '2️⃣ *Saúde da bateria (%)* — Ajustes > Bateria > Saúde',
        '3️⃣ *Já teve alguma peça trocada?* (tela, bateria, tampa)',
        '4️⃣ *Face ID, câmeras e botões* funcionam 100%?',
        '5️⃣ *Tem marcas de uso, riscos ou trincados?*',
        '6️⃣ *Possui caixa e cabo original?*',
        '',
        '📸 Se puder, mande *fotos da frente, traseira* e um *print da saúde da bateria*!',
        'Assim já te passo o valor certinho da avaliação e a simulação da volta 🚀',
      ].join('\n');
    }

    function buildPreAvaliacaoMsg() {
      const cli = (trocaCliente.value || '').trim();
      const novo = (trocaNovo.value || '').trim() || 'iPhone escolhido';
      const usado = (trocaUsado.value || '').trim() || 'seu aparelho';
      const valTroca = Math.max(0, Number(trocaValor.value) || 0);
      const valNovo = Math.max(0, Number(trocaValorNovo.value || calcValor.value) || 0);
      const voltaManual = Number(trocaVolta.value || 0);
      const valVolta = voltaManual > 0 ? voltaManual : Math.max(0, valNovo - valTroca);
      const res12 = computeRow(valVolta, rates[12], 12, calcModo.value);

      let txt = loadTrocaTemplate()
        .replace(/\{\{modelo_usado\}\}/gi, usado)
        .replace(/\{\{valor_troca\}\}/gi, formatBRL(valTroca))
        .replace(/\{\{modelo_novo\}\}/gi, novo)
        .replace(/\{\{valor_novo\}\}/gi, formatBRL(valNovo))
        .replace(/\{\{valor_volta\}\}/gi, formatBRL(valVolta))
        .replace(/\{\{parcela_12x\}\}/gi, formatBRL(res12.parcela));

      if (cli) {
        txt = 'Olá, *' + cli + '*!\n\n' + txt;
      }
      return txt;
    }

    function buildAgendarConferenciaMsg() {
      const cli = (trocaCliente.value || '').trim();
      const novo = (trocaNovo.value || '').trim();
      const saudacao = cli ? 'Perfeito, *' + cli + '*! ' : 'Perfeito! ';
      const prod = novo ? ' do *' + novo + '*' : '';
      return [
        saudacao + 'Para fecharmos a troca' + prod + ', fazemos uma conferência rápida do seu aparelho presencialmente (leva cerca de 5 minutinhos).',
        '',
        '✅ Já transferimos todos os seus dados na hora com segurança.',
        '📍 Qual horário fica melhor para você passar hoje ou amanhã?',
      ].join('\n');
    }

    trocaPreview.value = buildPreAvaliacaoMsg();
    [trocaCliente, trocaNovo, trocaValorNovo, trocaUsado, trocaValor, trocaVolta].forEach((el) => {
      if (el) el.addEventListener('input', () => { trocaPreview.value = buildPreAvaliacaoMsg(); });
    });
    overlay.querySelector('#pc-troca-pedir').addEventListener('click', () => {
      trocaPreview.value = buildPedirTrocaMsg();
    });
    overlay.querySelector('#pc-troca-enviar-avaliacao').addEventListener('click', () => {
      trocaPreview.value = buildPreAvaliacaoMsg();
    });
    overlay.querySelector('#pc-troca-agendar').addEventListener('click', () => {
      trocaPreview.value = buildAgendarConferenciaMsg();
    });
    overlay.querySelector('#pc-troca-edit-tpl').addEventListener('click', () => {
      if (trocaTplBox) {
        trocaTplBox.style.display = trocaTplBox.style.display === 'none' ? 'block' : 'none';
      }
    });
    overlay.querySelector('#pc-troca-save-tpl').addEventListener('click', () => {
      const novoTpl = (trocaTplInput.value || '').trim() || DEFAULT_TROCA_TEMPLATE;
      saveTrocaTemplate(novoTpl);
      trocaPreview.value = buildPreAvaliacaoMsg();
      if (trocaTplBox) trocaTplBox.style.display = 'none';
      showToast('Texto fixo de troca salvo!');
    });
    overlay.querySelector('#pc-troca-reset-tpl').addEventListener('click', () => {
      saveTrocaTemplate(DEFAULT_TROCA_TEMPLATE);
      if (trocaTplInput) trocaTplInput.value = DEFAULT_TROCA_TEMPLATE;
      trocaPreview.value = buildPreAvaliacaoMsg();
      showToast('Texto padrão restaurado!');
    });
    overlay.querySelector('#pc-troca-colar-preview').addEventListener('click', () => {
      if (trocaPreview.value.trim()) insertTextIntoChat(trocaPreview.value.trim());
    });
    overlay.querySelector('#pc-troca-copiar-preview').addEventListener('click', () => {
      if (navigator.clipboard && trocaPreview.value.trim()) {
        navigator.clipboard.writeText(trocaPreview.value.trim()).then(() => showToast('Mensagem de troca copiada!'));
      }
    });

    // --- Integração IA Google Gemini ---
    const gemAcao = overlay.querySelector('#pc-gem-acao');
    const gemModelo = overlay.querySelector('#pc-gem-modelo');
    const gemKey = overlay.querySelector('#pc-gem-key');
    const gemInput = overlay.querySelector('#pc-gem-input');
    const gemOutput = overlay.querySelector('#pc-gem-output');
    const gemStatus = overlay.querySelector('#pc-gem-status');

    try {
      const savedGem = JSON.parse(window.localStorage.getItem(GEMINI_CFG_KEY) || '{}');
      if (savedGem.modelo) gemModelo.value = savedGem.modelo;
      if (savedGem.apiKey) gemKey.value = savedGem.apiKey;
    } catch {
      // ignora
    }

    const persistGem = () => {
      try {
        window.localStorage.setItem(
          GEMINI_CFG_KEY,
          JSON.stringify({ modelo: gemModelo.value, apiKey: gemKey.value.trim() })
        );
      } catch {
        // ignora
      }
    };
    gemModelo.addEventListener('change', persistGem);
    gemKey.addEventListener('change', persistGem);

    overlay.querySelector('#pc-gem-run').addEventListener('click', async () => {
      const texto = (gemInput.value || '').trim();
      if (!texto) {
        gemStatus.textContent = 'Digite ou cole um texto para o Google Gemini analisar.';
        return;
      }
      persistGem();
      const cfg = loadStoreCfg();
      gemStatus.textContent = 'Consultando Google Gemini (' + gemModelo.value + ')...';
      gemOutput.value = '';
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (cfg.token) headers['X-PhoneCenter-CRM-Key'] = cfg.token;
        if (cfg.lojaId) headers['x-phonecenter-loja-id'] = cfg.lojaId;
        const resp = await fetch(ERP_URL + '/api/crm-bridge/ia-gemini', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            acao: gemAcao.value,
            modelo: gemModelo.value,
            texto,
            geminiApiKey: gemKey.value.trim() || undefined,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          gemStatus.textContent = 'Erro Gemini: ' + (data.error || resp.status);
          return;
        }
        gemOutput.value = data.resposta || '';
        gemStatus.textContent = '✅ Gerado com Google ' + (data.modelo || gemModelo.value) + ' (' + (data.loja || 'Lucas Imports') + ')';
      } catch (err) {
        gemStatus.textContent = 'Erro de rede ao conectar no Google Gemini.';
      }
    });

    overlay.querySelector('#pc-gem-insert').addEventListener('click', () => {
      if (gemOutput.value.trim()) insertTextIntoChat(gemOutput.value.trim());
    });
    overlay.querySelector('#pc-gem-copy').addEventListener('click', () => {
      if (navigator.clipboard && gemOutput.value.trim()) {
        navigator.clipboard.writeText(gemOutput.value.trim()).then(() => showToast('Resposta Gemini copiada!'));
      }
    });

    // --- Integração Direta com Lojas & Estoque PhoneCenter ---
    const storeIdInp = overlay.querySelector('#pc-store-id');
    const storeTokenInp = overlay.querySelector('#pc-store-token');
    const storeSearchInp = overlay.querySelector('#pc-store-search');
    const storeStatus = overlay.querySelector('#pc-store-status');
    const stockList = overlay.querySelector('#pc-stock-list');

    const savedStore = loadStoreCfg();
    storeIdInp.value = savedStore.lojaId;
    storeTokenInp.value = savedStore.token;

    function detectLoggedCrmEmail() {
      try {
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (!k || k.startsWith('pc_')) continue;
          const raw = window.localStorage.getItem(k) || '';
          if (raw.includes('messiasgmgc')) return 'messiasgmgc@gmail.com';
          if (raw.startsWith('{') && raw.includes('@')) {
            const obj = JSON.parse(raw);
            const email = obj?.email || obj?.user?.email || obj?.profile?.email;
            if (typeof email === 'string' && email.includes('@')) return email.trim().toLowerCase();
          }
        }
      } catch {
        // ignora
      }
      return '';
    }

    async function bootstrapAgentStore(showFeedback) {
      let email = detectLoggedCrmEmail();
      if (!email) {
        try {
          const authToken = extractCrmAuthToken();
          const hdrs = { Accept: 'application/json' };
          if (authToken) hdrs.Authorization = 'Bearer ' + authToken;
          const r = await fetch(API_BASE + '/api/v1/profile', { headers: hdrs, credentials: 'include' });
          if (r.ok) {
            const p = await r.json();
            email = String(p?.email || p?.payload?.email || p?.user?.email || '').trim().toLowerCase();
          }
        } catch {
          // ignora
        }
      }

      const cfgAtual = loadStoreCfg();
      const params = new URLSearchParams();
      if (email) params.set('email', email);
      else if (cfgAtual.lojaId) params.set('loja_id', cfgAtual.lojaId);
      else params.set('loja_id', LUCAS_IMPORTS_LOJA_ID);

      try {
        const resp = await fetch(ERP_URL + '/api/crm-bridge/bootstrap-agente?' + params.toString(), {
          headers: { Accept: 'application/json' },
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          if (showFeedback) showToast('Não foi possível sincronizar taxas da loja.');
          return;
        }
        const cfg = loadStoreCfg();
        if (data.loja && data.loja.id) {
          cfg.lojaId = data.loja.id;
          cfg.lojaNome = data.loja.nome || 'Lucas Imports';
          storeIdInp.value = cfg.lojaId;
        }
        if (data.bridgeToken) {
          cfg.token = data.bridgeToken;
          storeTokenInp.value = cfg.token;
          if (mcpTokenInp) mcpTokenInp.value = cfg.token;
        }
        saveStoreCfg(cfg);
        if (typeof renderMcpSnippet === 'function') renderMcpSnippet();

        if (Array.isArray(data.taxas) && data.taxas.length) {
          data.taxas.forEach((t) => {
            if (t && t.parcelas) rates[String(t.parcelas)] = Number(t.porcentagem || 0);
          });
          saveRates(rates);
          renderCalc();
        }
        if (storeStatus && data.loja) {
          storeStatus.textContent = '🏪 Vinculado automaticamente à loja: ' + data.loja.nome;
        }
        if (showFeedback) {
          showToast('Taxas e loja ' + (data.loja?.nome || 'Lucas Imports') + ' sincronizadas!');
        }
      } catch {
        if (showFeedback) showToast('Erro ao sincronizar loja.');
      }
    }

    // --- MCP PhoneCenter (Guia 1 · 2 · 3 — Claude, ChatGPT, Antigravity, Gemini & Outro) ---
    const mcpUrlDisplay = overlay.querySelector('#pc-mcp-url-display');
    const mcpSwitchEpBtn = overlay.querySelector('#pc-mcp-switch-ep');
    const mcpOpenTokenBtn = overlay.querySelector('#pc-mcp-open-token');
    const mcpTokenBox = overlay.querySelector('#pc-mcp-token-box');
    const mcpTokenInp = overlay.querySelector('#pc-mcp-token');
    const mcpStep2Title = overlay.querySelector('#pc-mcp-step2-title');
    const mcpStep2Body = overlay.querySelector('#pc-mcp-step2-body');
    const mcpStatusEl = overlay.querySelector('#pc-mcp-status');
    const mcpToggleBtn = overlay.querySelector('#pc-mcp-toggle-token');

    let mcpUseFallback = false;
    let mcpActiveAi = 'claude';

    if (mcpTokenInp && savedStore.token) {
      mcpTokenInp.value = savedStore.token;
    }

    function getMcpEndpoint() {
      return mcpUseFallback ? ERP_URL + '/mcp' : MCP_OFFICIAL_URL;
    }

    function getMcpTokenValue() {
      return ((mcpTokenInp && mcpTokenInp.value) || storeTokenInp.value || '').trim();
    }

    const copyMcp = (text, okMsg) => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast(okMsg)).catch(() => {});
      }
    };

    function buildMcpJsonForAi(ai, endpoint, token) {
      const tok = token || '<SEU_TOKEN_MCP>';
      if (ai === 'antigravity') {
        return JSON.stringify(
          { mcpServers: { phonecenter: { serverUrl: endpoint, headers: { Authorization: 'Bearer ' + tok } } } },
          null,
          2
        );
      }
      if (ai === 'gemini') {
        return JSON.stringify(
          { mcpServers: { phonecenter: { httpUrl: endpoint, headers: { Authorization: 'Bearer ' + tok }, timeout: 30000 } } },
          null,
          2
        );
      }
      return JSON.stringify(
        { mcpServers: { phonecenter: { type: 'http', url: endpoint, headers: { Authorization: 'Bearer ' + tok } } } },
        null,
        2
      );
    }

    function renderMcpSnippet() {
      const ep = getMcpEndpoint();
      const tok = getMcpTokenValue();
      if (mcpUrlDisplay) mcpUrlDisplay.textContent = ep;
      if (mcpSwitchEpBtn) {
        mcpSwitchEpBtn.textContent = mcpUseFallback
          ? 'Usar crmapi.phonecenter.tech/mcp'
          : 'Domínio ainda não propagou? Usar app.phonecenter.tech/mcp';
      }
      if (!mcpStep2Body || !mcpStep2Title) return;

      const titulos = {
        claude: 'Cole no Claude',
        chatgpt: 'Cole no ChatGPT',
        antigravity: 'Cole no Antigravity',
        gemini: 'Cole no Gemini',
        universal: 'Cole em outro agente de IA',
      };
      mcpStep2Title.textContent = titulos[mcpActiveAi] || 'Cole no Claude';

      if (mcpActiveAi === 'claude') {
        mcpStep2Body.innerHTML =
          '<ol>' +
          '<li>Abra o <strong>claude.ai</strong> (ou o app do Claude no computador).</li>' +
          '<li>Clique no seu nome → <strong>Configurações</strong> → <strong>Conectores</strong>.</li>' +
          '<li>Clique em <strong>Adicionar conector personalizado</strong>.</li>' +
          '<li>Nome: <strong>PhoneCenter</strong> · URL: o <strong>Endereço do servidor MCP</strong> do passo 1 · <strong>Adicionar</strong> e entre com o seu login do PhoneCenter.</li>' +
          '</ol>' +
          '<div style="font-size:11.5px;opacity:0.85">Prefere token? Clique em "Prefere token?" no passo 1 e use o endereço com o token no Claude Code ou em outro agente. <strong>Claude Team/Enterprise:</strong> quem adiciona é o administrador da conta.</div>';
        return;
      }

      if (mcpActiveAi === 'chatgpt') {
        mcpStep2Body.innerHTML =
          '<ol>' +
          '<li>Abra o <strong>chatgpt.com</strong> → <strong>Configurações</strong> → <strong>Conectores</strong> (ou Modo Desenvolvedor).</li>' +
          '<li>Clique em <strong>Criar conector</strong> / <strong>Adicionar servidor MCP</strong>.</li>' +
          '<li>Nome: <strong>PhoneCenter</strong> · URL: cole o <strong>Endereço do servidor MCP</strong> do passo 1.</li>' +
          '<li>Clique em <strong>Conectar</strong> e entre com seu login do PhoneCenter (ou use Bearer Token com o token do passo 1).</li>' +
          '</ol>';
        return;
      }

      const jsonCfg = buildMcpJsonForAi(mcpActiveAi, ep, tok);
      const passosHtml =
        mcpActiveAi === 'antigravity'
          ? '<ol><li>Abra <strong>MCP Servers</strong> → <strong>Manage MCP Servers</strong> → <strong>View raw config</strong> (<code>mcp_config.json</code>).</li><li>Cole o bloco abaixo e clique em <strong>Refresh</strong>.</li></ol>'
          : mcpActiveAi === 'gemini'
            ? '<ol><li>Edite <code>~/.gemini/settings.json</code> (ou <code>.gemini/settings.json</code>).</li><li>Cole o bloco abaixo e rode <code>/mcp</code> no Gemini CLI.</li></ol>'
            : '<ol><li>Compatível com Cursor, VS Code, Windsurf, n8n e EvoCRM via Streamable HTTP.</li><li>Cole no seu <code>mcp.json</code> (aceita Bearer, X-API-Key ou <code>?token=</code>).</li></ol>';

      mcpStep2Body.innerHTML =
        passosHtml +
        '<textarea readonly rows="7" style="width:100%;font-family:monospace;font-size:11px;margin-top:4px">' +
        jsonCfg.replace(/</g, '&lt;') +
        '</textarea>' +
        '<button type="button" class="pc-btn pc-btn-primary" id="pc-mcp-copy-json-btn" style="margin-top:6px">📋 Copiar JSON</button>';

      const copyJsonBtn = mcpStep2Body.querySelector('#pc-mcp-copy-json-btn');
      if (copyJsonBtn) {
        copyJsonBtn.addEventListener('click', () => copyMcp(jsonCfg, 'Configuração JSON copiada!'));
      }
    }

    overlay.querySelectorAll('[data-mcp-ai]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mcpActiveAi = btn.dataset.mcpAi || 'claude';
        overlay.querySelectorAll('[data-mcp-ai]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderMcpSnippet();
      });
    });

    overlay.querySelectorAll('[data-mcp-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.mcpQ || '';
        if (q) copyMcp(q, 'Pergunta copiada! Cole no seu chat de IA.');
      });
    });

    if (mcpSwitchEpBtn) {
      mcpSwitchEpBtn.addEventListener('click', () => {
        mcpUseFallback = !mcpUseFallback;
        renderMcpSnippet();
      });
    }
    if (mcpOpenTokenBtn && mcpTokenBox) {
      mcpOpenTokenBtn.addEventListener('click', () => {
        const open = mcpTokenBox.style.display === 'none';
        mcpTokenBox.style.display = open ? 'block' : 'none';
        mcpOpenTokenBtn.textContent = open
          ? '🔑 Ocultar opção de token'
          : '🔑 Prefere token? Ver / copiar token';
      });
    }
    if (mcpTokenInp) {
      mcpTokenInp.addEventListener('input', () => {
        storeTokenInp.value = mcpTokenInp.value.trim();
        persistStoreInputs();
        renderMcpSnippet();
      });
    }
    if (mcpToggleBtn && mcpTokenInp) {
      mcpToggleBtn.addEventListener('click', () => {
        const isPass = mcpTokenInp.type === 'password';
        mcpTokenInp.type = isPass ? 'text' : 'password';
        mcpToggleBtn.textContent = isPass ? '🙈' : '👁️';
      });
    }

    const mcpCopyUrlBtn = overlay.querySelector('#pc-mcp-copy-url');
    if (mcpCopyUrlBtn) {
      mcpCopyUrlBtn.addEventListener('click', () => {
        copyMcp(getMcpEndpoint(), 'Endereço MCP copiado!');
      });
    }
    const mcpCopyUrlTokBtn = overlay.querySelector('#pc-mcp-copy-url-token');
    if (mcpCopyUrlTokBtn) {
      mcpCopyUrlTokBtn.addEventListener('click', () => {
        const tok = getMcpTokenValue() || '<SEU_TOKEN_MCP>';
        copyMcp(getMcpEndpoint() + '?token=' + encodeURIComponent(tok), 'Endereço MCP com token copiado!');
      });
    }
    const mcpCopyTokBtn = overlay.querySelector('#pc-mcp-copy-token');
    if (mcpCopyTokBtn) {
      mcpCopyTokBtn.addEventListener('click', () => {
        const tok = getMcpTokenValue();
        if (!tok) {
          showToast('Token ainda não carregado. Abra /crm-config.');
          return;
        }
        copyMcp(tok, 'Token MCP copiado!');
      });
    }
    const mcpTestBtn = overlay.querySelector('#pc-mcp-test');
    if (mcpTestBtn) {
      mcpTestBtn.addEventListener('click', async () => {
        const tok = getMcpTokenValue();
        const urlTeste = ERP_URL + '/mcp';
        if (mcpStatusEl) mcpStatusEl.textContent = 'Testando conexão MCP PhoneCenter...';
        try {
          const hdrs = {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          };
          if (tok) hdrs.Authorization = 'Bearer ' + tok;
          const r1 = await fetch(urlTeste, {
            method: 'POST',
            headers: hdrs,
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'initialize',
              params: {
                protocolVersion: '2025-03-26',
                capabilities: {},
                clientInfo: { name: 'crm-brand-tester', version: '1.0.0' },
              },
            }),
          });
          const d1 = await r1.json().catch(() => ({}));
          if (!r1.ok || d1.error) {
            if (mcpStatusEl) mcpStatusEl.textContent = '❌ Erro MCP: ' + (d1?.error?.message || r1.status);
            return;
          }
          const r2 = await fetch(urlTeste, {
            method: 'POST',
            headers: hdrs,
            body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
          });
          const d2 = await r2.json().catch(() => ({}));
          const qtd = Array.isArray(d2?.result?.tools) ? d2.result.tools.length : 0;
          if (mcpStatusEl) {
            mcpStatusEl.textContent = '✅ MCP PhoneCenter online! ' + qtd + ' ferramentas prontas.';
          }
          showToast('MCP PhoneCenter conectado (' + qtd + ' tools)!');
        } catch {
          if (mcpStatusEl) mcpStatusEl.textContent = '❌ Falha de rede ao testar MCP PhoneCenter.';
        }
      });
    }
    renderMcpSnippet();

    const syncLojaBtn = overlay.querySelector('#pc-calc-sync-loja');
    if (syncLojaBtn) {
      syncLojaBtn.addEventListener('click', () => bootstrapAgentStore(true));
    }
    bootstrapAgentStore(false);

    function persistStoreInputs() {
      const cfg = loadStoreCfg();
      cfg.lojaId = storeIdInp.value.trim();
      cfg.token = storeTokenInp.value.trim();
      saveStoreCfg(cfg);
      if (mcpTokenInp && mcpTokenInp.value.trim() !== cfg.token) {
        mcpTokenInp.value = cfg.token;
      }
      renderMcpSnippet();
    }

    storeIdInp.addEventListener('change', persistStoreInputs);
    storeTokenInp.addEventListener('change', persistStoreInputs);

    async function fetchStoreStock() {
      persistStoreInputs();
      const lojaId = storeIdInp.value.trim();
      const token = storeTokenInp.value.trim();
      const q = storeSearchInp.value.trim();
      storeStatus.textContent = 'Buscando estoque ao vivo no PhoneCenter ERP...';
      stockList.innerHTML = '';

      try {
        const params = new URLSearchParams();
        if (q) params.set('q', q);
        if (lojaId) params.set('loja_id', lojaId);
        const url = token
          ? ERP_URL + '/api/crm-bridge/estoque?' + params.toString()
          : ERP_URL + '/api/publico/vitrine?' + params.toString();
        const headers = { Accept: 'application/json' };
        if (token) headers['x-crm-bridge-token'] = token;

        const resp = await fetch(url, { headers });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          storeStatus.textContent = 'Erro ao consultar loja: ' + (data.error || resp.status);
          return;
        }

        const lojaNome = (data.loja && data.loja.nome) || 'PhoneCenter';
        const itens = Array.isArray(data.itens) ? data.itens : [];
        storeStatus.textContent = '🏪 ' + lojaNome + ' — ' + itens.length + ' aparelho(s) disponível(is)';

        if (!itens.length) {
          stockList.innerHTML = '<div style="font-size:12px;color:#94a3b8;padding:10px">Nenhum aparelho encontrado para essa busca.</div>';
          return;
        }

        stockList.innerHTML = itens
          .slice(0, 25)
          .map((item, idx) => {
            const titulo = [item.marca, item.modelo, item.capacidade, item.cor].filter(Boolean).join(' ');
            const detalhes = [
              item.condicao,
              item.saudeBateria ? 'Bateria ' + item.saudeBateria + '%' : '',
            ]
              .filter(Boolean)
              .join(' • ');
            return (
              '<div class="pc-stock-card">' +
              '<div class="pc-stock-meta">' +
              '<strong style="font-size:13px;color:#fff">' + titulo + '</strong>' +
              '<span style="font-size:11px;color:#94a3b8">' + (detalhes || 'Pronta entrega') + '</span>' +
              '<span class="pc-stock-price">' + formatBRL(item.preco) + '</span>' +
              '</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button type="button" class="pc-btn" data-sim-idx="' + idx + '">💳 Simular</button>' +
              '<button type="button" class="pc-btn pc-btn-primary" data-send-idx="' + idx + '">💬 Enviar no Chat</button>' +
              '</div></div>'
            );
          })
          .join('');

        stockList.querySelectorAll('[data-sim-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const item = itens[Number(btn.dataset.simIdx)];
            if (!item) return;
            calcProduto.value = [item.marca, item.modelo, item.capacidade, item.cor].filter(Boolean).join(' ');
            calcValor.value = Number(item.preco || 0);
            calcEntrada.value = 0;
            renderCalc();
            openSuiteTab('taxas');
          });
        });

        stockList.querySelectorAll('[data-send-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const item = itens[Number(btn.dataset.sendIdx)];
            if (!item) return;
            const titulo = [item.marca, item.modelo, item.capacidade, item.cor].filter(Boolean).join(' ');
            const msg =
              item.textoWhatsapp ||
              '📱 *' +
                titulo +
                '*\n' +
                (item.condicao ? '✨ Condição: ' + item.condicao + '\n' : '') +
                (item.saudeBateria ? '🔋 Saúde da bateria: ' + item.saudeBateria + '%\n' : '') +
                '⚡ *Valor no Pix:* ' +
                formatBRL(item.preco) +
                '\n🏪 Loja: ' +
                lojaNome +
                '\n\nQuer que eu faça a simulação parcelada no cartão?';
            insertTextIntoChat(msg);
          });
        });
      } catch (err) {
        storeStatus.textContent = 'Não foi possível conectar ao ERP (' + (err && err.message ? err.message : 'rede') + ').';
      }
    }

    overlay.querySelector('#pc-store-load').addEventListener('click', fetchStoreStock);
    storeSearchInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        fetchStoreStock();
      }
    });
    overlay.querySelector('#pc-store-send-bio').addEventListener('click', () => {
      const lojaId = storeIdInp.value.trim();
      const link = lojaId ? BIO_URL + '?loja_id=' + encodeURIComponent(lojaId) : BIO_URL;
      insertTextIntoChat('Confira nosso catálogo atualizado em tempo real aqui: ' + link);
    });

    const themeBtn = overlay.querySelector('#pc-suite-theme-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const atual = window.localStorage.getItem(THEME_KEY) || 'dark';
        const proximo = atual === 'dark' ? 'light-navy' : 'dark';
        window.localStorage.setItem(THEME_KEY, proximo);
        applySavedWorkspaceTheme();
      });
    }

    overlay.querySelector('#pc-suite-close').addEventListener('click', () => {
      overlay.classList.remove('open');
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('open');
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (overlay.classList.contains('open')) {
          overlay.classList.remove('open');
        } else {
          openSuiteTab('atalhos');
        }
      } else if (e.key === 'Escape') {
        overlay.classList.remove('open');
      }
    });
  }

  // Integração nativa no Header e na Sidebar do CRM (sem dock flutuante sobre o chat)
  function ensureNativeSuiteEntry() {
    const oldDock = document.getElementById('pc-quick-dock');
    if (oldDock) oldDock.remove();
    if (window.location.pathname.startsWith('/widget')) return;
    if (/\/(login|auth|sign[-_]?in)/i.test(window.location.pathname)) return;
    if (!document.body) return;

    // 1. Botão compacto nativo no cabeçalho superior (ao lado de notificações/perfil)
    if (!document.getElementById('pc-header-suite-btn')) {
      const header = document.querySelector('header');
      if (header) {
        const rightGroup =
          header.querySelector('div:last-child') || header;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'pc-header-suite-btn';
        btn.title = 'PhoneCenter Suite: Taxas, Estoque e Atalhos (Ctrl+K)';
        btn.innerHTML =
          '<img src="/phonecenter-logo.png" alt="" style="width:15px;height:15px;border-radius:3px" />' +
          '<span class="pc-hdr-label">Suite</span>';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openSuiteTab('atalhos');
        });
        if (rightGroup.firstChild) {
          rightGroup.insertBefore(btn, rightGroup.firstChild);
        } else {
          rightGroup.appendChild(btn);
        }
      }
    }

    // 2. Seção limpa dentro da Sidebar (ações de venda agora ficam no "+" da conversa)
    const sidebar =
      document.querySelector('[data-sidebar="content"]') ||
      document.querySelector('aside nav') ||
      document.querySelector('aside');
    if (sidebar && !sidebar.querySelector('#pc-sidebar-section')) {
      const sec = document.createElement('div');
      sec.id = 'pc-sidebar-section';
      sec.innerHTML =
        '<div class="pc-sb-title">PhoneCenter</div>' +
        '<button type="button" data-pc-sb-tab="atalhos"><span>⚡</span><span>Suite CRM</span></button>' +
        '<button type="button" data-pc-sb-tab="mcp"><span>🔌</span><span>MCP PhoneCenter</span></button>' +
        '<a href="' + ERP_URL + '" target="_blank" rel="noopener noreferrer"><span>🌐</span><span>PhoneCenter ERP</span></a>';

      sec.querySelectorAll('[data-pc-sb-tab]').forEach((b) => {
        b.addEventListener('click', () => openSuiteTab(b.dataset.pcSbTab));
      });
      sidebar.appendChild(sec);
    }

    // 3. Injeta as ações de venda dentro do menu "+" da conversa (Radix/popover [role="menu"])
    injectActionsIntoChatPlusMenu();
  }

  function injectActionsIntoChatPlusMenu() {
    // Procura tanto menus Radix quanto popovers customizados do botão "+" da conversa
    const candidates = new Set();
    document
      .querySelectorAll('[role="menu"], [data-radix-menu-content], [data-radix-popper-content-wrapper] > div, [role="dialog"]')
      .forEach((el) => candidates.add(el));

    // Fallback: encontra pelo texto "Mensagens Rápidas" + "Fotos e Vídeos" (menu real do "+" do EvoCRM)
    document.querySelectorAll('button, [role="menuitem"], div').forEach((el) => {
      if (el.children.length > 0) return;
      const t = (el.textContent || '').trim();
      if (t === 'Mensagens Rápidas' || t === 'Agendar Mensagem') {
        let p = el.parentElement;
        for (let depth = 0; depth < 5 && p; depth++) {
          const pt = (p.textContent || '');
          if (pt.includes('Mensagens Rápidas') && (pt.includes('Documentos') || pt.includes('Fotos e Vídeos'))) {
            candidates.add(p);
            break;
          }
          p = p.parentElement;
        }
      }
    });

    candidates.forEach((menu) => {
      if (!menu || menu.dataset.pcPlusInjected) return;
      const txt = (menu.textContent || '').toLowerCase();
      const ehMenuConversa =
        txt.includes('mensagens rápidas') ||
        (txt.includes('documentos') && txt.includes('fotos e vídeos'));
      if (!ehMenuConversa) return;

      menu.dataset.pcPlusInjected = '1';
      const sep = document.createElement('div');
      sep.style.cssText = 'height:1px;margin:6px 8px;background:rgba(148,163,184,0.25)';

      const items = [
        { tab: 'taxas', icon: '💳', label: 'Taxas & Parcelamento' },
        { tab: 'lojas', icon: '🏪', label: 'Itens Disponíveis' },
        { tab: 'troca', icon: '🔄', label: 'Orçamento de Troca' },
        { tab: 'gemini', icon: '✨', label: 'IA Google Gemini' },
      ];

      menu.appendChild(sep);
      items.forEach((it) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('role', 'menuitem');
        btn.className = 'pc-plus-menuitem';
        btn.innerHTML =
          '<span class="pc-plus-ico">' + it.icon + '</span>' +
          '<span>' + it.label + '</span>';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          openSuiteTab(it.tab);
        });
        menu.appendChild(btn);
      });
    });
  }

  let lastSlaScan = 0;
  function applyAll(forceHeavy) {
    enforceTitle();
    if (!document.body) return;
    ensureSuiteModal();
    ensureNativeSuiteEntry();
    enhanceLoginScreen();
    syncAvailabilityAfterLogin();
    replaceBrandAssets(document.body);

    const now = Date.now();
    if (forceHeavy || now - lastSlaScan >= 1200) {
      lastSlaScan = now;
      applySlaVisualBadges();
    }
  }

  function initBrand() {
    applySavedWorkspaceTheme();
    applyAll(true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBrand);
  } else {
    initBrand();
  }

  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    if (debounceTimer) return;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      applyAll(false);
    }, 150);
  });

  if (document.documentElement) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }
})();

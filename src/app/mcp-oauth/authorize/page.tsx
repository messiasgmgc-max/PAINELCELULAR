'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { KeyRound, Lock, Mail, Plug, ShieldCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';

function AuthorizeFormContent() {
  const sp = useSearchParams();
  const clientId = sp.get('client_id') || 'Cliente IA';
  const redirectUri = sp.get('redirect_uri') || '';
  const state = sp.get('state') || '';
  const codeChallenge = sp.get('code_challenge') || '';
  const codeChallengeMethod = sp.get('code_challenge_method') || 'S256';
  const scope = sp.get('scope') || 'mcp:read mcp:write';

  const [modo, setModo] = useState<'login' | 'token'>('login');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [tokenManual, setTokenManual] = useState('');
  const [sessaoAtiva, setSessaoAtiva] = useState<{ email: string; accessToken: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const clientDomain = (() => {
    try {
      return redirectUri ? new URL(redirectUri).hostname : 'Conector IA';
    } catch {
      return 'Conector IA';
    }
  })();

  useEffect(() => {
    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token && session.user?.email) {
          setSessaoAtiva({ email: session.user.email, accessToken: session.access_token });
        }
      } catch {
        // segue para formulário
      }
    })();
  }, []);

  const autorizar = async (usarSessaoAtual: boolean) => {
    setErro(null);
    if (!redirectUri) {
      setErro('Parâmetro redirect_uri ausente. Inicie a conexão a partir do Claude, ChatGPT ou sua IA.');
      return;
    }

    setLoading(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (usarSessaoAtual && sessaoAtiva?.accessToken) {
        headers.Authorization = `Bearer ${sessaoAtiva.accessToken}`;
      }

      const payload: Record<string, string> = {
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: codeChallengeMethod,
        scope,
      };

      if (!usarSessaoAtual) {
        if (modo === 'login') {
          payload.email = email.trim();
          payload.senha = senha;
        } else {
          payload.token = tokenManual.trim();
        }
      }

      const res = await fetch('/api/mcp-oauth/authorize', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.redirectTo) {
        setErro(data.error || 'Não foi possível autorizar o conector.');
        return;
      }

      window.location.href = String(data.redirectTo);
    } catch {
      setErro('Erro de conexão ao autorizar o MCP PhoneCenter.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#0f172a] border border-white/10 shadow-2xl p-6 space-y-5">
        {/* Cabeçalho */}
        <div className="flex items-center gap-3 pb-4 border-b border-white/10">
          <img
            src="/logosnome.png"
            alt="PhoneCenter"
            className="w-11 h-11 rounded-xl bg-[#090d16] p-1.5 border border-[#0066FF]/50"
          />
          <div>
            <h1 className="text-base font-bold text-white flex items-center gap-1.5">
              Conectar MCP PhoneCenter
            </h1>
            <p className="text-xs text-slate-400">
              Autorizar <span className="text-blue-300 font-semibold">{clientDomain}</span> a
              acessar sua loja
            </p>
          </div>
        </div>

        {/* Permissões */}
        <div className="p-3.5 rounded-xl bg-[#090d16] border border-white/10 space-y-1.5 text-xs text-slate-300">
          <div className="font-semibold text-white flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            O que este conector poderá fazer na sua loja:
          </div>
          <ul className="space-y-1 text-[11.5px] text-slate-400 pl-5 list-disc">
            <li>Consultar estoque ao vivo, preços, bateria e simular trocas/parcelas</li>
            <li>Consultar clientes, garantias, IMEI, vendas, ranking e ordens de serviço</li>
            <li>Ler conversas do CRM, gerar propostas, Pix de reserva e agendamentos</li>
          </ul>
        </div>

        {erro && (
          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{erro}</span>
          </div>
        )}

        {/* 1-Clique se já logado no ERP */}
        {sessaoAtiva && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/35 space-y-3">
            <div className="text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Sessão detectada como <strong className="text-white">{sessaoAtiva.email}</strong>
              </span>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => autorizar(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <Plug className="w-4 h-4" />
              {loading ? 'Autorizando...' : 'Autorizar e Conectar Agora'}
            </button>
          </div>
        )}

        {/* Alternar Login vs Token */}
        <div className="flex gap-1.5 p-1 rounded-xl bg-[#090d16] border border-white/10 text-xs">
          <button
            type="button"
            onClick={() => setModo('login')}
            className={`flex-1 py-1.5 rounded-lg font-semibold transition ${
              modo === 'login' ? 'bg-[#0066FF] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Login PhoneCenter
          </button>
          <button
            type="button"
            onClick={() => setModo('token')}
            className={`flex-1 py-1.5 rounded-lg font-semibold transition ${
              modo === 'token' ? 'bg-[#0066FF] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Usar Token MCP
          </button>
        </div>

        {modo === 'login' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              autorizar(false);
            }}
            className="space-y-3"
          >
            <div>
              <label className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <Mail className="w-3.5 h-3.5" /> E-mail do PhoneCenter
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full px-3 py-2.5 rounded-xl bg-[#090d16] border border-white/15 text-sm text-white outline-none focus:border-[#0066FF]"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <Lock className="w-3.5 h-3.5" /> Senha
              </label>
              <input
                type="password"
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2.5 rounded-xl bg-[#090d16] border border-white/15 text-sm text-white outline-none focus:border-[#0066FF]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#0066FF]/25"
            >
              <Plug className="w-4 h-4" />
              {loading ? 'Conectando...' : 'Entrar e Autorizar Conector'}
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              autorizar(false);
            }}
            className="space-y-3"
          >
            <div>
              <label className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <KeyRound className="w-3.5 h-3.5" /> Token Isolado da Loja (pc_loja_...)
              </label>
              <input
                type="password"
                required
                value={tokenManual}
                onChange={(e) => setTokenManual(e.target.value)}
                placeholder="Cole o token copiado no passo 1"
                className="w-full px-3 py-2.5 rounded-xl bg-[#090d16] border border-white/15 text-sm text-white font-mono outline-none focus:border-[#0066FF]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <Plug className="w-4 h-4" />
              {loading ? 'Validando Token...' : 'Autorizar com Token'}
            </button>
          </form>
        )}

        <p className="text-[11px] text-center text-slate-500">
          Acesso isolado à sua loja. Você pode revogar a qualquer momento rotacionando o token em{' '}
          <span className="text-slate-300">MCP PhoneCenter</span>.
        </p>
      </div>
    </div>
  );
}

export default function McpOAuthAuthorizePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#090d16] text-slate-300 flex items-center justify-center text-sm">
          Carregando autorização MCP PhoneCenter...
        </div>
      }
    >
      <AuthorizeFormContent />
    </Suspense>
  );
}

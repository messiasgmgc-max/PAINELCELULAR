import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import type { ComissaoVendedor } from '@/lib/financeiro/regras';
import type { Beneficio, Colaborador, Desempenho, Dica, Solicitacao } from '@/lib/contador/regras';
import { useAuth } from './useAuth';

export interface LoginDaLoja {
  email: string;
  nome: string | null;
  role: string | null;
}

export interface PessoaDaEquipe {
  id: string;
  nome: string;
  cargo?: string | null;
  telefone?: string | null;
  email?: string | null;
}

export interface DadosGestao {
  papel: 'gestao';
  hoje: string;
  mes: string;
  colaboradores: Colaborador[];
  beneficios: Beneficio[];
  solicitacoes: Solicitacao[];
  comissoes: ComissaoVendedor[];
  logins: LoginDaLoja[];
  equipe: PessoaDaEquipe[];
  meuColaboradorId: string | null;
}

export interface DadosColaborador {
  papel: 'colaborador';
  hoje: string;
  mes: string;
  semFicha?: boolean;
  colaborador?: Colaborador;
  beneficios?: Beneficio[];
  solicitacoes?: Solicitacao[];
  desempenho?: Desempenho;
  dicas?: Dica[];
}

export type DadosContador = DadosGestao | DadosColaborador;

async function cabecalhos(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : { 'Content-Type': 'application/json' };
}

/**
 * Dados do Contador. `visao` = 'meu' pede o painel do próprio colaborador mesmo
 * para quem é gestor; sem isso o servidor decide pelo papel do usuário.
 */
export function useContador(mes: string, visao?: 'meu') {
  const { usuario } = useAuth();
  const [dados, setDados] = useState<DadosContador | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPendente, setMigrationPendente] = useState(false);
  const pedidoAtual = useRef(0);

  const carregar = useCallback(async () => {
    if (!usuario?.id) return;
    const pedido = ++pedidoAtual.current;
    setLoading(true);
    setError(null);
    try {
      const parametros = new URLSearchParams();
      if (mes) parametros.set('mes', mes);
      if (visao) parametros.set('visao', visao);
      const res = await fetch(`/api/contador?${parametros}`, { headers: await cabecalhos(), credentials: 'include', cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (pedido !== pedidoAtual.current) return;
      if (json?.migrationPendente) {
        setMigrationPendente(true);
        setDados(null);
        return;
      }
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Não foi possível carregar.');
      setMigrationPendente(false);
      setDados(json as DadosContador);
    } catch (err) {
      if (pedido === pedidoAtual.current) setError(err instanceof Error ? err.message : 'Não foi possível carregar.');
    } finally {
      if (pedido === pedidoAtual.current) setLoading(false);
    }
  }, [usuario?.id, mes, visao]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  /** Executa uma ação do Contador e recarrega. Lança erro com a mensagem do servidor. */
  const executar = useCallback(
    async <T = Record<string, unknown>>(acao: string, corpo: Record<string, unknown> = {}): Promise<T> => {
      const res = await fetch('/api/contador', {
        method: 'POST',
        headers: await cabecalhos(),
        credentials: 'include',
        body: JSON.stringify({ acao, ...corpo }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Não foi possível concluir.');
      await carregar();
      return json as T;
    },
    [carregar]
  );

  return { dados, loading, error, migrationPendente, recarregar: carregar, executar };
}

export type Contador = ReturnType<typeof useContador>;

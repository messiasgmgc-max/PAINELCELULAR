'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Database, RotateCcw, Store, User } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useContador, type Contador, type DadosGestao } from '@/hooks/useContador';
import { useFinanceiro } from '@/hooks/useFinanceiro';
import { GlassCard } from '@/components/GlassCard';
import { FinanceiroSecoes, type SecaoFinanceiro } from '@/components/FinanceiroTab';
import { PainelColaborador } from '@/components/contador/PainelColaborador';
import { PainelGestao, type SecaoGestao } from '@/components/contador/PainelGestao';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, erroTexto, nomeDoMes } from '@/components/contador/comum';
import { checkIsStoreAdmin, cn } from '@/lib/utils';
import { chaveVendedor, limitesDoMes, mesAnterior } from '@/lib/financeiro/regras';
import { nomeNasVendas } from '@/lib/contador/regras';

type SecaoLoja = SecaoFinanceiro | Exclude<SecaoGestao, 'visao'>;

const SECOES: Array<{ id: SecaoLoja; rotulo: string }> = [
  { id: 'resumo', rotulo: 'Resumo e DRE' },
  { id: 'contas', rotulo: 'Contas' },
  { id: 'caixa', rotulo: 'Caixa' },
  { id: 'equipe', rotulo: 'Equipe e salários' },
  { id: 'cobrancas', rotulo: 'Pedidos e pagamentos' },
  { id: 'comissoes', rotulo: 'Comissões' },
];

/** Contas e Caixa mostram o que está em aberto hoje: o mês escolhido não muda nada nelas. */
const SECOES_SEM_MES: SecaoLoja[] = ['contas', 'caixa'];

function Carregando() {
  return (
    <div className="flex items-center justify-center min-h-[40vh]">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-primary border-t-transparent" />
    </div>
  );
}

/** Visão do dono e dos gerentes: o financeiro da loja e a equipe, numa fila só de seções. */
function GerenciarLoja({
  contador,
  dados,
  mes,
  setMes,
  onMeuPainel,
}: {
  contador: Contador;
  dados: DadosGestao;
  mes: string;
  setMes: (mes: string) => void;
  onMeuPainel?: () => void;
}) {
  const [secao, setSecao] = useState<SecaoLoja>('resumo');
  const [fechando, setFechando] = useState(false);
  const fin = useFinanceiro(mes);
  const mesAtual = dados.hoje.slice(0, 7);
  const pedidosAguardando = dados.solicitacoes.filter((s) => s.status === 'pendente').length;

  const comFicha = useMemo(
    () => new Set(dados.colaboradores.filter((c) => c.ativo !== false).map((c) => chaveVendedor(nomeNasVendas(c)))),
    [dados.colaboradores]
  );

  const fecharComissoes = async () => {
    setFechando(true);
    try {
      const r = await contador.executar<{ geradas: number }>('fechar_comissoes', { mes });
      if (r.geradas === 0) toast.info('Nada novo: as comissões desse mês já foram fechadas ou ninguém tem comissão a receber.');
      else toast.success(`${r.geradas} comissão(ões) lançada(s) em pagamentos a fazer.`);
      fin.recarregar();
    } catch (err) {
      toast.error(erroTexto(err));
    } finally {
      setFechando(false);
    }
  };

  const mudarSecaoGestao = (s: SecaoGestao) => setSecao(s === 'visao' ? 'resumo' : s);
  const secaoGestao: SecaoGestao | null = secao === 'equipe' || secao === 'cobrancas' ? secao : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-foreground">Gerenciar loja</h2>
          <p className="text-sm text-muted-foreground">O financeiro da loja e a equipe, num lugar só.</p>
        </div>
        {onMeuPainel && (
          <button className={cn(BOTAO_SECUNDARIO, 'self-start sm:self-auto')} onClick={onMeuPainel}>
            <User className="w-4 h-4" /> Meu painel
          </button>
        )}
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="scroll-row pb-1">
          {SECOES.map((s) => (
            <button
              key={s.id}
              onClick={() => setSecao(s.id)}
              className={cn(
                'h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                secao === s.id ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/40' : 'bg-background/40 text-muted-foreground border-border hover:text-foreground'
              )}
            >
              {s.rotulo}
              {s.id === 'cobrancas' && pedidosAguardando > 0 && (
                <span className="ml-2 px-1.5 py-0.5 rounded-full bg-violet-500 text-white text-[10px] font-bold">{pedidosAguardando}</span>
              )}
            </button>
          ))}
        </div>
        {!SECOES_SEM_MES.includes(secao) && (
          <div className="flex items-center gap-2 self-start lg:self-auto">
            <button onClick={() => setMes(mesAnterior(mes))} aria-label="Mês anterior" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="min-w-[10.5rem] text-center text-sm font-bold text-foreground">{nomeDoMes(mes)}</span>
            <button onClick={() => setMes(mesAnterior(mes, -1))} disabled={mes >= mesAtual} aria-label="Próximo mês" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {secaoGestao ? (
        <PainelGestao contador={contador} dados={dados} mes={mes} secao={secaoGestao} onMudarSecao={mudarSecaoGestao} />
      ) : (
        <FinanceiroSecoes
          fin={fin}
          secao={secao as SecaoFinanceiro}
          mes={mes}
          onMudarSecao={setSecao}
          avisoVendedor={(vendedor) => (comFicha.has(chaveVendedor(vendedor)) ? null : 'Sem ficha em Equipe e salários: não entra no fechamento')}
          acaoComissoes={
            mes < mesAtual ? (
              <button className={BOTAO_PRIMARIO} onClick={fecharComissoes} disabled={fechando}>
                <Check className="w-4 h-4" /> {fechando ? 'Fechando...' : 'Fechar comissões do mês'}
              </button>
            ) : (
              <p className="text-xs text-muted-foreground lg:max-w-xs lg:text-right">O mês ainda está aberto: volte um mês para fechar e lançar o pagamento das comissões.</p>
            )
          }
        />
      )}

      {secao === 'resumo' && (
        <>
          <h3 className="text-base font-bold text-foreground pt-2">Equipe</h3>
          <PainelGestao contador={contador} dados={dados} mes={mes} secao="visao" onMudarSecao={mudarSecaoGestao} />
        </>
      )}
    </div>
  );
}

/**
 * Aba Contador: abre no painel de quem está logado (vendas, comissão, pagamentos).
 * Dono e gerente têm o botão "Gerenciar loja", com o financeiro e a equipe.
 */
export function ContadorTab({ abrirNaLoja = false }: { abrirNaLoja?: boolean }) {
  const { usuario } = useAuth();
  const gestor = checkIsStoreAdmin(usuario);
  const [mes, setMes] = useState(() => limitesDoMes('').mes);
  const [naLoja, setNaLoja] = useState(false);
  const verLoja = gestor && naLoja;
  const contador = useContador(mes, gestor && !verLoja ? 'meu' : undefined);
  const { dados } = contador;

  useEffect(() => {
    if (abrirNaLoja) setNaLoja(true);
  }, [abrirNaLoja]);

  // Dono sem ficha de colaborador não tem "meu painel": vai direto para a loja.
  useEffect(() => {
    if (gestor && !naLoja && dados?.papel === 'colaborador' && dados.semFicha) setNaLoja(true);
  }, [gestor, naLoja, dados]);

  const irParaMeuPainel = () => {
    setMes(limitesDoMes('').mes);
    setNaLoja(false);
  };

  return (
    <div className="panel-shell space-y-4">
      {contador.migrationPendente ? (
        <GlassCard className="rounded-2xl border border-amber-500/40">
          <div className="flex items-start gap-3">
            <Database className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-foreground">Falta criar as tabelas do Contador</p>
              <p className="text-sm text-muted-foreground">
                Rode o arquivo <code className="font-mono text-xs">supabase/migrations/20261205_contador_equipe.sql</code> no SQL Editor do Supabase e tente de novo.
              </p>
              <button className={cn(BOTAO_SECUNDARIO, 'mt-2')} onClick={contador.recarregar}>
                <RotateCcw className="w-4 h-4" /> Tentar de novo
              </button>
            </div>
          </div>
        </GlassCard>
      ) : contador.error ? (
        <GlassCard className="rounded-2xl border border-red-500/40">
          <div className="flex items-center gap-3 text-red-500">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p className="text-sm flex-1">{contador.error}</p>
            <button className={BOTAO_SECUNDARIO} onClick={contador.recarregar}>
              <RotateCcw className="w-4 h-4" /> Tentar de novo
            </button>
          </div>
        </GlassCard>
      ) : !dados ? (
        <Carregando />
      ) : verLoja ? (
        // Ao trocar de visão, os dados da visão anterior ainda estão na tela por um instante.
        dados.papel === 'gestao' ? (
          <GerenciarLoja contador={contador} dados={dados} mes={mes} setMes={setMes} onMeuPainel={dados.meuColaboradorId ? irParaMeuPainel : undefined} />
        ) : (
          <Carregando />
        )
      ) : dados.papel === 'colaborador' ? (
        <PainelColaborador
          contador={contador}
          dados={dados}
          acoes={
            gestor ? (
              <button className={BOTAO_SECUNDARIO} onClick={() => setNaLoja(true)}>
                <Store className="w-4 h-4" /> Gerenciar loja
              </button>
            ) : undefined
          }
        />
      ) : (
        <Carregando />
      )}
    </div>
  );
}

'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Database, RotateCcw, Store, User } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useContador, type Contador, type DadosGestao } from '@/hooks/useContador';
import { useFinanceiro } from '@/hooks/useFinanceiro';
import { GlassCard } from '@/components/GlassCard';
import { FinanceiroSecoes, type SecaoFinanceiro } from '@/components/FinanceiroTab';
import { PainelColaborador } from '@/components/contador/PainelColaborador';
import { PainelGestao, type SecaoGestao } from '@/components/contador/PainelGestao';
import { SecaoFechamento } from '@/components/fechamento/SecaoFechamento';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, erroTexto, nomeDoMes } from '@/components/contador/comum';
import { checkIsStoreAdmin, cn } from '@/lib/utils';
import { chaveVendedor, limitesDoMes, mesAnterior } from '@/lib/financeiro/regras';
import { nomeNasVendas } from '@/lib/contador/regras';

type SecaoLoja = SecaoFinanceiro | Exclude<SecaoGestao, 'visao'> | 'fechamento';

const SECOES: Array<{ id: SecaoLoja; rotulo: string }> = [
  { id: 'resumo', rotulo: 'Resumo e DRE' },
  { id: 'contas', rotulo: 'Contas' },
  { id: 'caixa', rotulo: 'Caixa' },
  { id: 'fechamento', rotulo: 'Fechamento' },
  { id: 'equipe', rotulo: 'Equipe e salários' },
  { id: 'cobrancas', rotulo: 'Pedidos e pagamentos' },
  { id: 'comissoes', rotulo: 'Comissões' },
];

/** Contas e Caixa mostram o que está em aberto hoje, e o Fechamento escolhe o próprio dia: o mês não muda nada nelas. */
const SECOES_SEM_MES: SecaoLoja[] = ['contas', 'caixa', 'fechamento'];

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
          <h2 className="text-xl sm:text-2xl font-bold text-foreground">Financeiro e equipe</h2>
          <p className="text-sm text-muted-foreground">Acompanhe o caixa, as contas e os pagamentos da equipe.</p>
        </div>
        {onMeuPainel && (
          <button className={cn(BOTAO_SECUNDARIO, 'self-start sm:self-auto')} onClick={onMeuPainel}>
            <User className="w-4 h-4" /> Minha Área
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {SECOES.map((s) => (
            <button
              key={s.id}
              aria-pressed={secao === s.id} onClick={() => setSecao(s.id)}
              className={cn(
                'min-h-11 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors motion-reduce:transition-none cursor-pointer',
                secao === s.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-background/40 text-muted-foreground border-border hover:text-foreground'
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
          <div className="flex items-center gap-2 self-start max-w-full">
            <button onClick={() => setMes(mesAnterior(mes))} aria-label="Mês anterior" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="min-w-0 px-2 text-center text-sm font-bold text-foreground">{nomeDoMes(mes)}</span>
            <button onClick={() => setMes(mesAnterior(mes, -1))} disabled={mes >= mesAtual} aria-label="Próximo mês" className={cn(BOTAO_SECUNDARIO, 'px-2.5')}>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {secao === 'fechamento' ? (
        <SecaoFechamento />
      ) : secaoGestao ? (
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
 * Duas abas com a mesma casca:
 *  - "minha-area": o painel de quem está logado (vendas, comissão, pagamentos, lançar venda).
 *    É a primeira tela depois do login, para todo mundo.
 *  - "loja" (aba Contador): o financeiro da loja e a equipe, só para dono e gerente.
 */
export function ContadorTab({ modo, onTrocar }: { modo: 'minha-area' | 'loja'; onTrocar: (aba: string) => void }) {
  const { usuario } = useAuth();
  const gestor = checkIsStoreAdmin(usuario);
  const [mes, setMes] = useState(() => limitesDoMes('').mes);
  const verLoja = gestor && modo === 'loja';
  const contador = useContador(mes, gestor && !verLoja ? 'meu' : undefined);
  const { dados } = contador;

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
          <GerenciarLoja contador={contador} dados={dados} mes={mes} setMes={setMes} onMeuPainel={dados.meuColaboradorId ? () => onTrocar('minha-area') : undefined} />
        ) : (
          <Carregando />
        )
      ) : dados.papel === 'colaborador' && dados.semFicha && gestor ? (
        <GlassCard className="rounded-2xl text-center space-y-3">
          <div>
            <p className="font-semibold text-foreground">Você ainda não tem ficha de colaborador</p>
            <p className="text-sm text-muted-foreground">Cadastre-se em Equipe com o e-mail do seu login para ver aqui as suas vendas e a sua comissão.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button className={BOTAO_PRIMARIO} onClick={() => onTrocar('contador')}>
              <Store className="w-4 h-4" /> Gerenciar loja
            </button>
            <button className={BOTAO_SECUNDARIO} onClick={() => onTrocar('dashboard')}>
              Abrir o Dashboard
            </button>
          </div>
        </GlassCard>
      ) : dados.papel === 'colaborador' ? (
        <PainelColaborador
          contador={contador}
          dados={dados}
          gestor={gestor}
          acoes={
            gestor ? (
              <button className={BOTAO_SECUNDARIO} onClick={() => onTrocar('contador')}>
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

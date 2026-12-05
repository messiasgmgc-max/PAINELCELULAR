'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Calculator, Database, RotateCcw } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useContador } from '@/hooks/useContador';
import { useStoreConfig } from '@/hooks/useStoreConfig';
import { GlassCard } from '@/components/GlassCard';
import { PainelColaborador } from '@/components/contador/PainelColaborador';
import { PainelGestao } from '@/components/contador/PainelGestao';
import { BOTAO_SECUNDARIO } from '@/components/contador/comum';
import { checkIsStoreAdmin, cn } from '@/lib/utils';
import { limitesDoMes } from '@/lib/financeiro/regras';
import { urlDoPainel } from '@/lib/contador/url';

function Carregando({ texto }: { texto: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 min-h-[40vh]">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-primary border-t-transparent" />
      <p className="text-xs text-muted-foreground">{texto}</p>
    </div>
  );
}

export default function ContadorPage() {
  const { usuario, loading: carregandoSessao, authReady } = useAuth();
  const { config } = useStoreConfig(usuario?.lojaId);
  const gestor = checkIsStoreAdmin(usuario);
  const [mes, setMes] = useState(() => limitesDoMes('').mes);
  const [verMeuPainel, setVerMeuPainel] = useState(false);
  const [gestorTemFicha, setGestorTemFicha] = useState(false);
  const [voltar, setVoltar] = useState('/');
  const contador = useContador(mes, gestor && verMeuPainel ? 'meu' : undefined);
  const { dados } = contador;

  useEffect(() => {
    setVoltar(urlDoPainel(window.location.host));
  }, []);

  useEffect(() => {
    if (dados?.papel === 'gestao') setGestorTemFicha(!!dados.meuColaboradorId);
  }, [dados]);

  useEffect(() => {
    document.title = gestor ? 'Contador — Phone Center' : 'Meu Painel — Phone Center';
  }, [gestor]);

  const titulo = gestor && !verMeuPainel ? 'Contador & Equipe' : 'Meu Painel';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="px-3 sm:px-6 pt-3 sm:pt-4">
        <div className="panel-shell">
          <div className="glass nav-surface rounded-2xl border border-white/20 px-3 sm:px-4 h-14 flex items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5 text-cyan-500" />
              </span>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-foreground truncate leading-tight">{titulo}</h1>
                <p className="text-[11px] text-muted-foreground truncate leading-tight">{config.nomeLoja || 'Phone Center'}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {gestor && gestorTemFicha && (
                <div className="flex rounded-xl border border-border overflow-hidden">
                  {[
                    { meu: false, rotulo: 'Loja' },
                    { meu: true, rotulo: 'Meu painel' },
                  ].map((op) => (
                    <button
                      key={op.rotulo}
                      onClick={() => setVerMeuPainel(op.meu)}
                      className={cn('h-9 px-3 text-xs font-semibold cursor-pointer', verMeuPainel === op.meu ? 'bg-cyan-500/15 text-cyan-500' : 'text-muted-foreground hover:text-foreground')}
                    >
                      {op.rotulo}
                    </button>
                  ))}
                </div>
              )}
              <a href={voltar} className={cn(BOTAO_SECUNDARIO, 'h-9 px-3')}>
                <ArrowLeft className="w-4 h-4" /> <span className="hidden sm:inline">Phone Center</span>
              </a>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 px-3 sm:px-6 py-4 sm:py-6">
        <div className="panel-shell space-y-4">
          {!authReady || carregandoSessao || !usuario ? (
            <Carregando texto="Validando sessão..." />
          ) : contador.migrationPendente ? (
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
            <Carregando texto="Carregando..." />
          ) : dados.papel === 'gestao' ? (
            <PainelGestao contador={contador} dados={dados} mes={mes} setMes={setMes} />
          ) : (
            <PainelColaborador contador={contador} dados={dados} />
          )}
        </div>
      </main>
    </div>
  );
}

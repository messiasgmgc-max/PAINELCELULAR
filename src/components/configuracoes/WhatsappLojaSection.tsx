'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, QrCode, RefreshCcw, Smartphone, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { GlassCard } from '@/components/GlassCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { checkIsStoreAdmin } from '@/lib/utils';

type Status = 'connected' | 'qr_code' | 'connecting' | 'disconnected';
interface Estado {
  status: Status;
  qrCode: string | null;
  numero: string | null;
}

const ROTA = '/api/whatsapp/conexao';

function formatarNumero(n: string | null) {
  if (!n) return '';
  const d = n.replace(/\D/g, '');
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${d}`;
}

/**
 * Configurações → WhatsApp da loja.
 * A loja lê um QR Code e o bot passa a funcionar no número dela (grupos,
 * !broadcast, recibos). Sem conexão própria, o bot segue no número central.
 */
export function WhatsappLojaSection() {
  const { usuario } = useAuth();
  const podeGerenciar = checkIsStoreAdmin(usuario);
  const [estado, setEstado] = useState<Estado>({ status: 'disconnected', qrCode: null, numero: null });
  const [carregando, setCarregando] = useState(true);
  const [acao, setAcao] = useState<'conectar' | 'desconectar' | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const atualizar = useCallback(async () => {
    try {
      const res = await fetch(ROTA, { cache: 'no-store' });
      if (!res.ok) return;
      const dados = await res.json();
      setEstado((anterior) => {
        if (anterior.status !== 'connected' && dados.status === 'connected') {
          toast.success('WhatsApp da loja conectado! O bot já responde por este número.');
        }
        return { status: dados.status, qrCode: dados.qrCode ?? null, numero: dados.numero ?? null };
      });
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (!usuario?.lojaId) return;
    atualizar();
  }, [usuario?.lojaId, atualizar]);

  // Enquanto espera a leitura do QR, confere a cada 4s (o QR também se renova pelo webhook).
  useEffect(() => {
    const esperando = estado.status === 'qr_code' || estado.status === 'connecting';
    if (esperando && !timer.current) timer.current = setInterval(atualizar, 4000);
    if (!esperando && timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
    return () => {
      if (timer.current) {
        clearInterval(timer.current);
        timer.current = null;
      }
    };
  }, [estado.status, atualizar]);

  const conectar = async () => {
    setAcao('conectar');
    try {
      const res = await fetch(ROTA, { method: 'POST' });
      const dados = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(dados.error || 'Não foi possível gerar o QR Code.');
      setEstado({ status: dados.status, qrCode: dados.qrCode ?? null, numero: dados.numero ?? null });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAcao(null);
    }
  };

  const desconectar = async () => {
    if (!confirm('Desconectar o WhatsApp da loja? O bot volta a responder pelo número central do Phone Center.')) return;
    setAcao('desconectar');
    try {
      const res = await fetch(ROTA, { method: 'DELETE' });
      const dados = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(dados.error || 'Não foi possível desconectar.');
      setEstado({ status: 'disconnected', qrCode: null, numero: null });
      toast.success('WhatsApp da loja desconectado.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAcao(null);
    }
  };

  const conectado = estado.status === 'connected';

  return (
    <GlassCard className="border-2 border-emerald-500/30 bg-emerald-950/10 dark:bg-emerald-950/20 rounded-3xl mt-4 sm:mt-6 p-4 sm:p-6">
      <div className="pb-4 border-b border-white/10 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <Smartphone className="w-5 h-5" /> WhatsApp da loja
          </h3>
          <p className="text-xs sm:text-sm text-emerald-800/80 dark:text-emerald-200/70 mt-1">
            Conecte o número da sua loja: o bot passa a responder, cobrar fiado, mandar recibos e divulgar o estoque
            nos seus grupos <strong>pelo seu próprio WhatsApp</strong>.
          </p>
        </div>
        <Badge
          className={
            conectado
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 w-fit'
              : 'bg-slate-500/20 text-slate-300 border-slate-500/40 w-fit'
          }
        >
          {conectado ? '● Conectado' : estado.status === 'qr_code' ? '● Aguardando leitura' : '○ Não conectado'}
        </Badge>
      </div>

      {carregando ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Verificando conexão…
        </div>
      ) : conectado ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-10 h-10 text-emerald-400" />
            <div>
              <p className="font-bold">Bot ativo no número da loja</p>
              {estado.numero && <p className="text-sm text-muted-foreground">{formatarNumero(estado.numero)}</p>}
            </div>
          </div>
          {podeGerenciar && (
            <Button variant="outline" onClick={desconectar} disabled={acao !== null} className="rounded-full gap-2">
              {acao === 'desconectar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
              Desconectar
            </Button>
          )}
        </div>
      ) : estado.qrCode ? (
        <div className="grid gap-6 sm:grid-cols-[auto,1fr] items-center">
          <div className="bg-white p-4 rounded-3xl shadow-2xl mx-auto">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={estado.qrCode} alt="QR Code para conectar o WhatsApp da loja" className="w-56 h-56" />
          </div>
          <div className="space-y-3 text-sm">
            <p className="font-bold text-base">Leia com o celular da loja</p>
            <ol className="list-decimal pl-5 space-y-1 text-muted-foreground">
              <li>Abra o WhatsApp no celular com o número da loja.</li>
              <li>
                Toque em <strong>Mais opções ⋮</strong> (ou Configurações) → <strong>Dispositivos conectados</strong>.
              </li>
              <li>
                Toque em <strong>Conectar dispositivo</strong> e aponte para este QR Code.
              </li>
            </ol>
            <p className="text-xs text-muted-foreground">O QR se renova sozinho. Esta tela atualiza quando conectar.</p>
            {podeGerenciar && (
              <Button variant="ghost" onClick={conectar} disabled={acao !== null} className="rounded-full gap-2 text-xs">
                <RefreshCcw className="w-3.5 h-3.5" /> Gerar outro QR
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <WifiOff className="w-8 h-8 text-slate-400" />
            <p>
              Sem número próprio, o bot atende pelo número central do Phone Center.
              {!podeGerenciar && ' Peça ao administrador da loja para conectar.'}
            </p>
          </div>
          {podeGerenciar && (
            <Button
              onClick={conectar}
              disabled={acao !== null}
              className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-full gap-2 px-6"
            >
              {acao === 'conectar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
              Conectar WhatsApp da loja
            </Button>
          )}
        </div>
      )}
    </GlassCard>
  );
}

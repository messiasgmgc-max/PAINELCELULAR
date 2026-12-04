"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, QrCode, X } from "lucide-react";
import { ModalPortal } from "@/components/ModalPortal";

interface PixQrModalProps {
  /** Texto do Pix copia e cola; null fecha o modal. */
  copiaECola: string | null;
  valor: number;
  onClose: () => void;
}

/** QR Code em imagem (data URL). A biblioteca só é baixada quando alguém pede um QR. */
export async function qrCodeDataUrl(texto: string, largura = 320): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(texto, { width: largura, margin: 1, errorCorrectionLevel: "M" });
}

/** Mostra o QR Code e o copia e cola de um Pix para a chave da loja. */
export function PixQrModal({ copiaECola, valor, onClose }: PixQrModalProps) {
  const [imagem, setImagem] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    setImagem(null);
    if (copiaECola) {
      qrCodeDataUrl(copiaECola)
        .then((url) => ativo && setImagem(url))
        .catch(() => ativo && toast.error("Não foi possível gerar o QR Code. Use o copia e cola."));
    }
    return () => {
      ativo = false;
    };
  }, [copiaECola]);

  if (!copiaECola) return null;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(copiaECola);
      toast.success("Pix copia e cola copiado.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[10000] flex items-center justify-center p-3 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-white">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base flex items-center gap-2">
              <QrCode className="w-5 h-5 text-emerald-400" /> Pix para o cliente
            </h3>
            <button type="button" onClick={onClose} className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <p className="text-center text-2xl font-black tabular-nums">
            {valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
          </p>

          <div className="mx-auto w-64 h-64 rounded-2xl bg-white flex items-center justify-center overflow-hidden">
            {imagem ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imagem} alt="QR Code do Pix" className="w-full h-full" />
            ) : (
              <span className="text-sm text-slate-500">Gerando QR Code…</span>
            )}
          </div>

          <div className="space-y-2">
            <textarea readOnly value={copiaECola} rows={3} className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[11px] font-mono text-slate-300 outline-none resize-none" />
            <button type="button" onClick={copiar} className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer">
              <Copy className="w-4 h-4" /> Copiar Pix copia e cola
            </button>
          </div>

          <p className="text-[11px] text-slate-400 text-center">
            O dinheiro cai direto na chave Pix da loja. Confira no app do banco antes de finalizar: o sistema não recebe o aviso do pagamento.
          </p>
        </div>
      </div>
    </ModalPortal>
  );
}

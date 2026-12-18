'use client';

import { rotuloCondicao } from '@/lib/whatsapp/condicao';
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eraser,
  Loader2,
  Mail,
  PenLine,
  Phone,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import {
  formatarCpf,
  formatarTelefoneBr,
  somenteDigitos,
  validarCpf,
  validarEmail,
} from '@/lib/recibo/ativacaoGarantia';

interface AtivacaoGarantiaFormProps {
  vendaId: string;
  revisao: string;
  venda: any;
  loja: any;
  prePreenchimento?: { nome?: string | null; telefone?: string | null } | null;
  onAtivado: (resultado: {
    whatsapp: string;
    email: string;
    recibo: { venda: any; loja: any; cliente: any; ativacao: any };
  }) => void;
}

export function AtivacaoGarantiaForm({
  vendaId,
  revisao,
  venda,
  loja,
  prePreenchimento,
  onAtivado,
}: AtivacaoGarantiaFormProps) {
  const [cpf, setCpf] = useState('');
  const [nome, setNome] = useState(prePreenchimento?.nome || '');
  const [telefone, setTelefone] = useState(
    prePreenchimento?.telefone ? formatarTelefoneBr(prePreenchimento.telefone) : ''
  );
  const [email, setEmail] = useState('');
  const [instagram, setInstagram] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [mostrarOpcionais, setMostrarOpcionais] = useState(false);
  const [aceiteTermo, setAceiteTermo] = useState(false);

  const [buscandoCpf, setBuscandoCpf] = useState(false);
  const [cadastroEncontrado, setCadastroEncontrado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Canvas de assinatura no dedo / mouse
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const desenhandoRef = useRef(false);
  const [temAssinatura, setTemAssinatura] = useState(false);
  const ultimoCpfConsultadoRef = useRef('');

  const cpfDigitos = somenteDigitos(cpf);
  const cpfValido = cpfDigitos.length === 11 && validarCpf(cpfDigitos);
  const cpfIncompletoOuInvalido = cpfDigitos.length === 11 && !cpfValido;

  // Busca cliente recorrente automaticamente assim que um CPF válido é digitado
  useEffect(() => {
    if (!cpfValido || ultimoCpfConsultadoRef.current === cpfDigitos) return;
    ultimoCpfConsultadoRef.current = cpfDigitos;
    let cancelado = false;
    setBuscandoCpf(true);
    setCadastroEncontrado(false);

    fetch(`/api/recibo/${vendaId}/consultar-cpf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cpf: cpfDigitos }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelado || !data?.encontrado) return;
        if (data.nome) setNome(data.nome);
        if (data.telefone) setTelefone(formatarTelefoneBr(data.telefone));
        if (data.email) setEmail(data.email);
        setCadastroEncontrado(true);
      })
      .catch(() => {
        // silencioso
      })
      .finally(() => {
        if (!cancelado) setBuscandoCpf(false);
      });

    return () => {
      cancelado = true;
    };
  }, [cpfDigitos, cpfValido, vendaId]);

  const pontoNoCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const iniciarTraco = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    desenhandoRef.current = true;
    const { x, y } = pontoNoCanvas(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    if (!temAssinatura) setTemAssinatura(true);
  };

  const moverTraco = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!desenhandoRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = pontoNoCanvas(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!temAssinatura) setTemAssinatura(true);
  };

  const finalizarTraco = () => {
    desenhandoRef.current = false;
  };

  const limparAssinatura = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setTemAssinatura(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    if (!cpfValido) {
      setErro('Informe um CPF válido.');
      return;
    }
    if (nome.trim().split(/\s+/).filter((p) => p.length >= 2).length < 2) {
      setErro('Informe seu nome completo (nome e sobrenome).');
      return;
    }
    if (somenteDigitos(telefone).length < 10) {
      setErro('Informe seu WhatsApp com DDD.');
      return;
    }
    if (!validarEmail(email)) {
      setErro('Informe um e-mail válido.');
      return;
    }
    if (!aceiteTermo) {
      setErro('Marque que você leu e concorda com o Termo de Garantia.');
      return;
    }

    let assinaturaDataUrl: string | null = null;
    if (temAssinatura && canvasRef.current) {
      // O fundo do CSS não faz parte do PNG. Grave branco na imagem para o WhatsApp.
      const origem = canvasRef.current;
      const imagem = document.createElement('canvas');
      imagem.width = origem.width;
      imagem.height = origem.height;
      const ctx = imagem.getContext('2d');
      if (!ctx) {
        setErro('Não foi possível preparar a assinatura. Tente novamente.');
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, imagem.width, imagem.height);
      ctx.drawImage(origem, 0, 0);
      assinaturaDataUrl = imagem.toDataURL('image/png');
    }

    setEnviando(true);
    try {
      const res = await fetch(`/api/recibo/${vendaId}/ativar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revisao,
          nome: nome.trim(),
          cpf,
          telefone,
          email: email.trim(),
          instagram: instagram.trim() || null,
          dataNascimento: dataNascimento || null,
          aceiteTermo,
          assinaturaDataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErro(json?.error || 'Não foi possível ativar sua garantia. Confira os dados e tente novamente.');
        return;
      }
      onAtivado(json);
    } catch {
      setErro('Erro de conexão ao ativar a garantia. Tente novamente.');
    } finally {
      setEnviando(false);
    }
  };

  const itens = Array.isArray(venda?.itens) ? venda.itens : [];
  const totalVenda = Number(venda?.valorTotal || venda?.valor || 0);
  const garantiaTexto = venda?.garantia || `${loja?.garantia_dias || loja?.dias_garantia || 90} dias`;

  return (
    <div className="w-full max-w-2xl bg-slate-900/95 border border-emerald-500/30 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-xl">
      {/* Cabeçalho */}
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-5 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" />
            <span className="text-xs font-bold uppercase tracking-wider">Ativação de Garantia Digital</span>
          </div>
          <span className="text-xs bg-white/20 px-3 py-1 rounded-full font-mono font-bold">
            #{String(venda?.id || '').slice(-6).toUpperCase()}
          </span>
        </div>
        <h1 className="text-xl sm:text-2xl font-extrabold mt-2">
          Preencha seus dados e receba sua notinha
        </h1>
        <p className="text-xs sm:text-sm text-emerald-50/90 mt-1">
          Leva menos de 30 segundos. Assim que concluir, sua garantia é ativada e enviamos o PDF no seu WhatsApp e e-mail.
        </p>
      </div>

      <div className="p-5 sm:p-7 space-y-6">
        {/* Resumo travado / somente leitura da compra */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-bold uppercase tracking-wider text-slate-300">
              {loja?.nome || 'Phone Center'}
            </span>
            <span className="text-emerald-400 font-semibold">Garantia: {garantiaTexto}</span>
          </div>
          <ul className="space-y-1.5 text-sm">
            {itens.length > 0 ? (
              itens.map((it: any, idx: number) => (
                <li key={idx} className="flex items-start justify-between gap-2 text-slate-100">
                  <span className="min-w-0">
                    <span className="font-semibold">
                      {it.quantidade > 1 ? `${it.quantidade}x ` : ''}
                      {it.descricao || 'Aparelho'}{rotuloCondicao(it.condicao)}
                    </span>
                    {it.imei && (
                      <span className="block text-[11px] font-mono text-slate-400">
                        IMEI: {it.imei}
                      </span>
                    )}
                  </span>
                  <span className="font-bold tabular-nums text-emerald-400 whitespace-nowrap">
                    R$ {Number(it.total || it.valorExibir || it.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </span>
                </li>
              ))
            ) : (
              <li className="text-slate-200">{venda?.descricao || 'Compra registrada'}</li>
            )}
          </ul>
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-sm">
            <span className="text-slate-400">Valor total da compra</span>
            <span className="text-base font-extrabold text-white tabular-nums">
              R$ {totalVenda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        {/* Formulário do cliente */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* CPF primeiro para habilitar reaproveitamento de cadastro */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>CPF *</span>
              {buscandoCpf && (
                <span className="text-cyan-400 inline-flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> Buscando cadastro...
                </span>
              )}
              {cadastroEncontrado && !buscandoCpf && (
                <span className="text-emerald-400 inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> Cadastro encontrado!
                </span>
              )}
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              placeholder="000.000.000-00"
              value={cpf}
              onChange={(e) => setCpf(formatarCpf(e.target.value))}
              className={`w-full h-11 rounded-xl bg-slate-950 border px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                cpfIncompletoOuInvalido
                  ? 'border-red-500 focus:ring-red-500/30'
                  : cpfValido
                    ? 'border-emerald-500/60 focus:ring-emerald-500/30'
                    : 'border-slate-700 focus:ring-emerald-500/30'
              }`}
            />
            {cpfIncompletoOuInvalido && (
              <p className="text-[11px] text-red-400">CPF inválido. Confira os números digitados.</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-emerald-400" /> Nome completo *
            </label>
            <input
              type="text"
              required
              placeholder="Ex.: Maria Aparecida da Silva"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="w-full h-11 rounded-xl bg-slate-950 border border-slate-700 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-400" /> WhatsApp (com DDD) *
              </label>
              <input
                type="tel"
                inputMode="tel"
                required
                placeholder="(11) 99999-9999"
                value={telefone}
                onChange={(e) => setTelefone(formatarTelefoneBr(e.target.value))}
                className="w-full h-11 rounded-xl bg-slate-950 border border-slate-700 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-emerald-400" /> E-mail *
              </label>
              <input
                type="email"
                required
                placeholder="voce@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 rounded-xl bg-slate-950 border border-slate-700 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>
          </div>

          {/* Opcionais discretos */}
          <div>
            <button
              type="button"
              onClick={() => setMostrarOpcionais((v) => !v)}
              className="text-xs font-medium text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer"
            >
              {mostrarOpcionais ? '− Ocultar dados opcionais' : '+ Adicionar Instagram ou data de nascimento (opcional)'}
            </button>
            {mostrarOpcionais && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2.5">
                <input
                  type="text"
                  placeholder="Instagram (ex.: @seuinsta)"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  className="w-full h-10 rounded-xl bg-slate-950 border border-slate-700 px-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
                <input
                  type="date"
                  value={dataNascimento}
                  onChange={(e) => setDataNascimento(e.target.value)}
                  className="w-full h-10 rounded-xl bg-slate-950 border border-slate-700 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            )}
          </div>

          {/* Termo de Garantia + Assinatura Digital */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <PenLine className="w-3.5 h-3.5 text-emerald-400" /> Assinatura no Termo de Garantia
              </p>
              {temAssinatura && (
                <button
                  type="button"
                  onClick={limparAssinatura}
                  className="text-[11px] font-semibold text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Eraser className="w-3 h-3" /> Limpar
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              {venda.termo_garantia ? <span className="whitespace-pre-wrap break-words text-base text-slate-200 print:text-black">{venda.termo_garantia}</span> : <>Garantia de <strong className="text-slate-200">{garantiaTexto}</strong> a partir da data da compra para defeitos de fabricação. Não cobre danos por queda, tela trincada, umidade/líquidos, mau uso ou abertura do aparelho por terceiros não autorizados.</>}
            </p>

            <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-white">
              <canvas
                ref={canvasRef}
                width={560}
                height={150}
                onPointerDown={iniciarTraco}
                onPointerMove={moverTraco}
                onPointerUp={finalizarTraco}
                onPointerCancel={finalizarTraco}
                className="w-full h-32 touch-none cursor-crosshair block"
              />
              {!temAssinatura && (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                  Assine aqui com o dedo ou mouse
                </span>
              )}
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={aceiteTermo}
                onChange={(e) => setAceiteTermo(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-600 text-emerald-500 focus:ring-emerald-500"
              />
              <span className="text-xs text-slate-300 leading-snug">
                Confirmo que conferi o aparelho adquirido e concordo com o <strong>Termo de Garantia</strong> acima.
              </span>
            </label>
          </div>

          {erro && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              {erro}
            </div>
          )}

          <button
            type="submit"
            disabled={enviando}
            className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer"
          >
            {enviando ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" /> Ativando garantia e gerando notinha...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-5 h-5" /> Ativar Garantia e Receber Notinha
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

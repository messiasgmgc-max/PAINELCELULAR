"use client";

import { rotuloCondicao } from '@/lib/whatsapp/condicao';
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { generateReciboA4Html } from "@/lib/reciboA4";
import { AtivacaoGarantiaForm } from "@/components/recibo/AtivacaoGarantiaForm";
import { ShieldCheck, Printer, Share2, CheckCircle2, Building2, User, FileText, Phone, MapPin, CreditCard, Smartphone } from "lucide-react";

export default function ReciboPublicoPage() {
  const params = useParams();
  const vendaId = params?.id as string;

  const [revisao, setRevisao] = useState('original');
  const [loading, setLoading] = useState(true);
  const [assistencia, setAssistencia] = useState<{ numeroOS: string; status: string; dataEntrada?: string; prazoEstimado?: string }[]>([]);
  const [venda, setVenda] = useState<any>(null);
  const [loja, setLoja] = useState<any>(null);
  const [cliente, setCliente] = useState<any>(null);
  const [ativacao, setAtivacao] = useState<any>(null);
  const [prePreenchimento, setPrePreenchimento] = useState<any>(null);
  const [recemAtivado, setRecemAtivado] = useState<{ whatsapp: string; email: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!vendaId) return;

    const carregarRecibo = async () => {
      setLoading(true);
      setErro(null);
      try {
        const response = await fetch(`/api/recibo/${vendaId}`);
        const data = await response.json();

        if (!response.ok || data.error || !data.venda) {
          setErro(data.error || "Recibo não encontrado ou inválido.");
          setLoading(false);
          return;
        }

        setVenda(data.venda);
        setRevisao(data.revisao || 'original');
        setAssistencia(Array.isArray(data.assistencia) ? data.assistencia : []);
        if (data.loja) setLoja(data.loja);
        if (data.cliente) setCliente(data.cliente);
        if (data.ativacao) setAtivacao(data.ativacao);
        if (data.prePreenchimento) setPrePreenchimento(data.prePreenchimento);
      } catch (err: any) {
        console.error("Erro ao carregar recibo público:", err);
        setErro("Não foi possível carregar os detalhes do recibo.");
      } finally {
        setLoading(false);
      }
    };

    carregarRecibo();
  }, [vendaId]);

  const handleCompartilharWhatsApp = () => {
    const text = encodeURIComponent(`Olá! Confira o recibo digital da minha compra #${vendaId.slice(-6).toUpperCase()}: ${window.location.href}`);
    window.open(`https://wa.me/?text=${text}`, "_blank");
  };

  const handleImprimirReciboA4 = () => {
    const vendaComAssinatura = {
      ...venda,
      assinaturaClienteUrl: ativacao?.assinaturaUrl || venda?.assinaturaClienteUrl || null,
    };
    const htmlA4 = generateReciboA4Html(vendaComAssinatura, loja, cliente);
    const printWindow = window.open('', '_blank', 'width=850,height=900');
    if (printWindow) {
      printWindow.document.write(htmlA4);
      printWindow.document.close();
    } else {
      window.print();
    }
  };

  const formatarPagamentos = (vendaData: any) => {
    const metodosLabels: Record<string, string> = {
      pix: 'Pix',
      dinheiro: 'Dinheiro',
      cartao_credito: 'Cartão de Crédito',
      cartao_debito: 'Cartão de Débito',
      parcelado: 'Parcelado / Crediário',
      trade_in: 'Upgrade (Troca)',
      outros: 'Outros',
    };

    if (vendaData?.pagamentos && Array.isArray(vendaData.pagamentos) && vendaData.pagamentos.length > 0) {
      return vendaData.pagamentos.map((p: any) => {
        const label = metodosLabels[p.metodo] || p.metodo || 'Pagamento';
        const valorStr = p.valor ? ` (R$ ${Number(p.valor).toFixed(2).replace('.', ',')})` : '';
        const parcStr = p.parcelas && p.parcelas > 1 ? ` em ${p.parcelas}x` : '';
        return `${label}${parcStr}${valorStr}`;
      }).join(' + ');
    }

    const m = vendaData?.metodo || vendaData?.formaPagamento || 'pix';
    return metodosLabels[String(m).toLowerCase()] || String(m).toUpperCase();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-500 mb-4"></div>
        <p className="text-slate-400 text-sm animate-pulse">Carregando recibo digital...</p>
      </div>
    );
  }

  if (erro || !venda) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center text-red-400 mb-4">
          <FileText className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-100 mb-2">Recibo Indisponível</h1>
        <p className="text-slate-400 max-w-md text-sm mb-6">{erro || "Não foi possível encontrar a venda informada."}</p>
      </div>
    );
  }

  const dataFormatada = venda.dataPagamento
    ? new Date(venda.dataPagamento).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : new Date().toLocaleDateString("pt-BR");

  const totalVenda = venda.valorTotal || venda.valor || 0;
  const clienteNome = cliente?.nome || venda.clienteNome || "Cliente";

  // Identifica se a venda teve Trade-In / Upgrade
  const tradeInPagamento = Array.isArray(venda?.pagamentos)
    ? venda.pagamentos.find((p: any) => p.metodo === 'trade_in' || String(p.metodo || '').toLowerCase().includes('troca'))
    : null;

  const upgradeDaDescricao = (() => {
    const desc = String(venda?.descricao || '');
    const m = desc.match(/Upgrade(?:\s*\([^)]*\))?\s*:\s*(.+)$/i);
    if (!m || !m[1]) return null;
    const raw = m[1].trim();
    const valMatch = raw.match(/R\$\s*([0-9.]+(?:,[0-9]{1,2})?)/i);
    const valorParsed = valMatch ? parseFloat(valMatch[1].replace(/\./g, '').replace(',', '.')) : 0;
    const imeiMatch = raw.match(/IMEI\s*:\s*([A-Za-z0-9]+)/i);
    const modeloLimpo = raw
      .replace(/\(?\s*IMEI\s*:\s*[A-Za-z0-9]+\s*\)?/gi, '')
      .replace(/\(?\s*(?:Avaliado\s+em\s*)?R\$\s*[0-9.]+(?:,[0-9]{1,2})?\s*\)?/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      modelo: modeloLimpo || 'Aparelho na Troca',
      valor: Number.isFinite(valorParsed) ? valorParsed : 0,
      imei: imeiMatch ? imeiMatch[1] : null,
    };
  })();

  const tradeInInfo =
    venda?.tradeIn ||
    venda?.trade_in ||
    venda?.aparelhoTroca ||
    (tradeInPagamento
      ? {
          modelo: tradeInPagamento.descricao || tradeInPagamento.observacao || 'Aparelho na Troca',
          valor: Number(tradeInPagamento.valor || 0),
          imei: tradeInPagamento.imei || null,
        }
      : null) ||
    upgradeDaDescricao;

  const valorEntradaTroca = Number(tradeInInfo?.valor || tradeInPagamento?.valor || venda?.valorEntradaTroca || 0);
  const isUpgrade = Boolean(valorEntradaTroca > 0 || (tradeInInfo && tradeInInfo.modelo));
  const valorVoltaLiquida = isUpgrade && valorEntradaTroca > 0
    ? (venda?.valorVolta ? Number(venda.valorVolta) : Math.max(0, totalVenda - valorEntradaTroca))
    : totalVenda;

  if (ativacao?.podeAtivar && ativacao?.aguardandoLink) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 font-sans p-4 sm:p-8 flex flex-col items-center justify-center">
        <AtivacaoGarantiaForm
          vendaId={vendaId}
          revisao={revisao}
          venda={venda}
          loja={loja}
          prePreenchimento={prePreenchimento}
          onAtivado={(res) => {
            if (res.recibo?.venda) setVenda(res.recibo.venda);
            if (res.recibo?.loja) setLoja(res.recibo.loja);
            if (res.recibo?.cliente) setCliente(res.recibo.cliente);
            if (res.recibo?.ativacao) setAtivacao(res.recibo.ativacao);
            setPrePreenchimento(null);
            setRecemAtivado({ whatsapp: res.whatsapp, email: res.email });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </div>
    );
  }

  const ativadoEmFormatado = ativacao?.ativadoEm
    ? new Date(ativacao.ativadoEm).toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans p-4 sm:p-8 flex flex-col items-center justify-center gap-4 print:bg-white print:text-black print:p-0">
      {recemAtivado && (
        <div className="w-full max-w-2xl rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-5 py-4 text-emerald-100 print:hidden">
          <p className="text-sm font-bold flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="w-5 h-5 shrink-0" /> Garantia ativada com sucesso!
          </p>
          <p className="text-xs text-emerald-100/90 mt-1">
            {recemAtivado.whatsapp === 'enviado' && recemAtivado.email === 'enviado'
              ? 'Enviamos o PDF da sua notinha no seu WhatsApp e no seu e-mail. Você também pode salvar ou imprimir abaixo.'
              : recemAtivado.whatsapp === 'enviado'
                ? 'Enviamos o PDF da sua notinha direto no seu WhatsApp! Você também pode consultar ou imprimir abaixo sempre que precisar.'
                : recemAtivado.email === 'enviado'
                  ? 'Enviamos o PDF da sua notinha no seu e-mail! Você também pode consultar ou imprimir abaixo.'
                  : 'Sua notinha digital já está liberada abaixo. Salve este link ou clique em Imprimir / Salvar PDF.'}
          </p>
        </div>
      )}

      {/* Container Principal */}
      <div className="w-full max-w-2xl bg-slate-900/90 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-xl print:shadow-none print:border-none print:bg-white print:rounded-none print:max-w-none">
        
        {/* Cabeçalho de Autenticidade */}
        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-4 flex items-center justify-between text-white print:hidden">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              {ativacao?.status === 'ativada'
                ? 'Garantia Ativada Digitalmente'
                : 'Comprovante Digital Autêntico'}
            </span>
          </div>
          <span className="text-xs bg-white/20 px-3 py-1 rounded-full font-mono font-bold">
            #{venda.id.slice(-6).toUpperCase()}
          </span>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* Dados da Loja */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-6 border-b border-slate-800 print:border-slate-300">
            <div className="flex items-center gap-4">
              {loja?.logo_url ? (
                <img src={loja.logo_url} alt={loja.nome} className="h-14 w-auto max-w-[140px] object-contain rounded-xl" />
              ) : (
                <div className="w-12 h-12 bg-emerald-500/10 text-emerald-400 rounded-2xl flex items-center justify-center">
                  <Building2 className="w-6 h-6" />
                </div>
              )}
              <div>
                <h1 className="text-xl font-extrabold text-white print:text-black">{loja?.nome || loja?.nomeLoja || "Phone Center"}</h1>
                {loja?.subtitulo && <p className="text-xs text-slate-400 print:text-slate-600">{loja.subtitulo}</p>}
                <div className="text-[11px] text-slate-400 print:text-slate-700 mt-1 space-y-0.5">
                  {(loja?.cnpj || loja?.cnpjLoja) && <p>CPF/CNPJ: {loja?.cnpj || loja?.cnpjLoja}</p>}
                  {(loja?.endereco || loja?.enderecoLoja) && <p className="flex items-center gap-1"><MapPin className="w-3 h-3 text-emerald-500" /> {loja?.endereco || loja?.enderecoLoja}</p>}
                  {(loja?.telefone || loja?.telefoneLoja) && <p className="flex items-center gap-1"><Phone className="w-3 h-3 text-emerald-500" /> {loja?.telefone || loja?.telefoneLoja}</p>}
                </div>
              </div>
            </div>

            <div className="text-left sm:text-right shrink-0 text-xs text-slate-400 print:text-slate-700 border-t sm:border-t-0 pt-2 sm:pt-0 w-full sm:w-auto">
              <p className="font-semibold text-slate-200 print:text-black">Data da Compra</p>
              <p className="font-mono text-emerald-400 print:text-emerald-700 font-bold">{dataFormatada}</p>
              <p className="mt-2 text-slate-400">Vendedor: <span className="text-slate-200 font-medium">{venda.vendedor || "Atendimento"}</span></p>
            </div>
          </div>

          {/* Dados do Cliente */}
          <div className="bg-slate-950/50 print:bg-slate-50 p-4 rounded-2xl border border-slate-800 print:border-slate-200">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 print:text-slate-700 mb-2 flex items-center gap-1.5">
              <User className="w-4 h-4 text-emerald-500" /> Cliente / Destinatário
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-slate-400">Nome:</p>
                <p className="font-bold text-white print:text-black">{clienteNome}</p>
              </div>
              {cliente?.cpf && (
                <div>
                  <p className="text-slate-400">CPF/CNPJ:</p>
                  <p className="font-mono text-slate-200 print:text-slate-800">{cliente.cpf}</p>
                </div>
              )}
              {cliente?.telefone && (
                <div>
                  <p className="text-slate-400">Telefone:</p>
                  <p className="text-slate-200 print:text-slate-800">{cliente.telefone}</p>
                </div>
              )}
              {cliente?.email && (
                <div>
                  <p className="text-slate-400">E-mail:</p>
                  <p className="text-slate-200 print:text-slate-800">{cliente.email}</p>
                </div>
              )}
            </div>
          </div>

          {/* Lista de Produtos/Serviços e Aparelhos */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 print:text-slate-700 mb-3 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-emerald-500" /> Itens do Pedido / Detalhes do Aparelho
            </h3>
            
            <div className="overflow-hidden border border-slate-800 print:border-slate-300 rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-800/60 print:bg-slate-100 text-slate-300 print:text-black font-semibold border-b border-slate-800 print:border-slate-300">
                    <th className="p-3">Item / Aparelho (Marca, Modelo, Capacidade, Cor, IMEI)</th>
                    <th className="p-3 text-center">Qtd</th>
                    <th className="p-3 text-right">Valor Unit.</th>
                    <th className="p-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 print:divide-slate-200 text-slate-200 print:text-slate-900">
                  {venda.itens && venda.itens.length > 0 ? (
                    venda.itens.map((item: any, idx: number) => (
                      <tr key={idx} className="hover:bg-slate-800/30 print:hover:bg-transparent">
                        <td className="p-3">
                          <p className="font-bold text-white print:text-black text-sm">{item.descricao}{rotuloCondicao(item.condicao)}</p>
                          {item.observacao && (
                            <p className="text-xs text-emerald-400 print:text-emerald-800 mt-1 font-mono font-medium bg-emerald-950/40 print:bg-emerald-50 p-1.5 rounded border border-emerald-500/20 inline-block">
                              {item.observacao}
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-center font-bold">{item.quantidade || 1}</td>
                        <td className="p-3 text-right font-mono">R$ {(item.valorExibir || item.valor || 0).toFixed(2).replace(".", ",")}</td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-400 print:text-black">R$ {(item.total || item.valor || 0).toFixed(2).replace(".", ",")}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="p-3 font-bold">{venda.descricao || "Venda Geral"}</td>
                      <td className="p-3 text-center">1</td>
                      <td className="p-3 text-right font-mono">R$ {totalVenda.toFixed(2).replace(".", ",")}</td>
                      <td className="p-3 text-right font-mono font-bold">R$ {totalVenda.toFixed(2).replace(".", ",")}</td>
                    </tr>
                  )}

                  {/* Linha de Aparelho Recebido na Troca / Upgrade */}
                  {isUpgrade && (
                    <tr className="bg-emerald-950/30 print:bg-emerald-50 border-t border-emerald-500/30">
                      <td className="p-3">
                        <p className="font-bold text-emerald-400 print:text-emerald-800 text-xs flex items-center gap-1.5">
                          🔁 ENTRADA: APARELHO RECEBIDO NA TROCA (UPGRADE)
                        </p>
                        <p className="text-white print:text-black font-semibold mt-0.5">
                          {[tradeInInfo?.marca, tradeInInfo?.modelo || 'Aparelho na Troca', tradeInInfo?.capacidade, tradeInInfo?.cor].filter(Boolean).join(' ')}
                        </p>
                        {tradeInInfo?.imei && (
                          <p className="text-[11px] text-slate-300 print:text-slate-700 font-mono mt-0.5">IMEI: {tradeInInfo.imei}</p>
                        )}
                        {tradeInInfo?.observacoes && (
                          <p className="text-[10px] text-slate-400 print:text-slate-600 mt-0.5">{tradeInInfo.observacoes}</p>
                        )}
                      </td>
                      <td className="p-3 text-center font-bold text-emerald-400 print:text-emerald-800">1</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400 print:text-emerald-800">{valorEntradaTroca > 0 ? `- R$ ${valorEntradaTroca.toFixed(2).replace(".", ",")}` : "Incluso na Volta"}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-400 print:text-emerald-800">{valorEntradaTroca > 0 ? `- R$ ${valorEntradaTroca.toFixed(2).replace(".", ",")}` : "Incluso na Volta"}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Resumo de Valores e Forma de Pagamento */}
          <div className="bg-emerald-950/20 print:bg-emerald-50/50 p-4 rounded-2xl border border-emerald-500/20 space-y-3">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <p className="text-xs text-slate-400 print:text-slate-700 flex items-center gap-1 font-medium">
                  <CreditCard className="w-3.5 h-3.5 text-emerald-400" /> Forma(s) de Pagamento:
                </p>
                <p className="text-sm font-bold text-emerald-400 print:text-emerald-800 uppercase mt-0.5">
                  {formatarPagamentos(venda)}
                </p>
              </div>

              <div className="text-left sm:text-right w-full sm:w-auto space-y-1">
                {isUpgrade && valorEntradaTroca > 0 ? (
                  <>
                    <div className="flex sm:justify-end gap-3 text-xs text-slate-400 print:text-slate-600">
                      <span>Valor do Aparelho:</span>
                      <span className="font-mono font-bold text-slate-200 print:text-black">R$ {totalVenda.toFixed(2).replace(".", ",")}</span>
                    </div>
                    <div className="flex sm:justify-end gap-3 text-xs text-emerald-400 print:text-emerald-700">
                      <span>(-) Entrada da Troca:</span>
                      <span className="font-mono font-bold">- R$ {valorEntradaTroca.toFixed(2).replace(".", ",")}</span>
                    </div>
                    <div className="border-t border-emerald-500/30 pt-1">
                      <p className="text-xs text-slate-400 print:text-slate-700 font-medium">(=) Volta Líquida Paga</p>
                      <p className="text-2xl font-black text-emerald-400 print:text-emerald-700 font-mono">
                        R$ {valorVoltaLiquida.toFixed(2).replace(".", ",")}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-slate-400 print:text-slate-700 font-medium">Valor Total Pago</p>
                    <p className="text-2xl font-black text-emerald-400 print:text-emerald-700 font-mono">
                      R$ {totalVenda.toFixed(2).replace(".", ",")}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          <section className="space-y-3 rounded-xl border border-slate-700 p-4 print:hidden">
            <h2 className="font-bold text-white">Pós-venda da sua compra</h2>
            <p className="text-sm text-slate-400">Consulte o termo de garantia e acompanhe as ordens de serviço vinculadas a esta compra.</p>
            {assistencia.length ? <ul className="space-y-2 text-sm">{assistencia.map((os, i) => (
              <li key={String(os.numeroOS) + i} className="rounded-lg bg-slate-800 p-3">
                <strong>OS {os.numeroOS}</strong> · {({
                  aguardando_pecas: 'Aguardando peças', em_andamento: 'Em andamento',
                  concluido: 'Concluído', aguardando_retirada: 'Aguardando retirada', entregue: 'Entregue',
                } as Record<string, string>)[os.status] || 'Em atendimento'}
              </li>
            ))}</ul> : <p className="text-sm">Nenhuma ordem de serviço vinculada a esta compra.</p>}
            {(() => {
              const numero = String(loja?.telefone || loja?.telefoneLoja || '').replace(/\D/g, '');
              const whatsapp = /^55[0-9]{10,11}$/.test(numero) ? numero : /^[0-9]{10,11}$/.test(numero) ? '55' + numero : '';
              if (!whatsapp) return null;
              const codigo = String(venda.id || '').slice(-6).toUpperCase();
              return <div className="flex flex-wrap gap-4 text-sm">
                <a className="text-emerald-400 underline" target="_blank" rel="noreferrer" href={'https://wa.me/' + whatsapp + '?text=' + encodeURIComponent('Olá! Preciso de atendimento sobre a compra #' + codigo + '.')}>Falar com a loja</a>
                <a className="text-emerald-400 underline" target="_blank" rel="noreferrer" href={'https://wa.me/' + whatsapp + '?text=' + encodeURIComponent('Olá! Gostaria de uma proposta de recompra ou troca para o aparelho da compra #' + codigo + '.')}>Pedir proposta de recompra</a>
              </div>;
            })()}
          </section>

          {/* Termo de Garantia */}
          <div className="bg-slate-950/40 print:bg-slate-50 p-4 rounded-2xl border border-slate-800 print:border-slate-200 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-slate-200 print:text-black flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500" /> Termo de Garantia ({venda.garantia || "90 dias"})
              </h4>
              {ativacao?.status === 'ativada' && (
                <span className="text-[11px] font-semibold text-emerald-400 print:text-emerald-700 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                  Aceito digitalmente{ativadoEmFormatado ? ` em ${ativadoEmFormatado}` : ''}
                </span>
              )}
            </div>
            <p className="text-slate-400 print:text-slate-700 leading-relaxed text-[11px]">
              {venda.termo_garantia ? <span className="whitespace-pre-wrap break-words text-base text-slate-200 print:text-black">{venda.termo_garantia}</span> : <>Garantia legal de {venda.garantia || "90 dias"} referente aos serviços ou peças fornecidos. A garantia é anulada em casos de quedas, oxidação por líquidos, mau uso, lacre violado ou manutenção efetuada por terceiros.</>}
            </p>
          </div>

          {/* Assinaturas de Validação (Cliente e Loja lado a lado) */}
          <div className="pt-6 border-t border-slate-800 print:border-slate-300 space-y-5">
            {(ativacao?.assinaturaUrl || loja?.assinatura_url) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-end">
                <div className="text-center">
                  <div className="h-16 flex items-end justify-center mb-1">
                    {ativacao?.assinaturaUrl ? (
                      <div className="bg-white rounded-lg px-3 py-1 border border-slate-200 inline-flex items-center justify-center">
                        <img
                          src={ativacao.assinaturaUrl}
                          alt="Assinatura digital do cliente"
                          className="h-12 w-auto max-w-[200px] object-contain"
                        />
                      </div>
                    ) : null}
                  </div>
                  <p className="text-[10px] text-slate-300 print:text-slate-800 font-semibold border-t border-slate-700 print:border-slate-400 pt-1">
                    Assinatura do Cliente
                  </p>
                  <p className="text-[10px] text-slate-400 print:text-slate-600">
                    {ativacao?.clienteNomeAssinado || clienteNome}
                  </p>
                </div>

                <div className="text-center">
                  <div className="h-16 flex items-end justify-center mb-1">
                    {loja?.assinatura_url ? (
                      <img
                        src={loja.assinatura_url}
                        alt="Assinatura da Loja"
                        className="h-14 w-auto max-w-[200px] object-contain mx-auto"
                      />
                    ) : null}
                  </div>
                  <p className="text-[10px] text-slate-300 print:text-slate-800 font-semibold border-t border-slate-700 print:border-slate-400 pt-1">
                    Assinatura / Carimbo da Loja
                  </p>
                  <p className="text-[10px] text-slate-400 print:text-slate-600">
                    {loja?.nome || loja?.nomeLoja || "Phone Center"}
                  </p>
                </div>
              </div>
            )}

            <div className="text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 text-emerald-400 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4" /> Autenticado por {loja?.nome || "Phone Center"}
              </div>
              <p className="text-[10px] text-slate-500 print:text-slate-600 mt-0.5">Recibo registrado eletronicamente no sistema de gestão.</p>
            </div>
          </div>

          {/* Ações */}
          <div className="pt-4 flex flex-wrap gap-3 justify-center print:hidden">
            <button
              onClick={handleImprimirReciboA4}
              className="flex items-center gap-2 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Imprimir / Salvar PDF
            </button>
            <button
              onClick={handleCompartilharWhatsApp}
              className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition cursor-pointer"
            >
              <Share2 className="w-4 h-4" /> Compartilhar no WhatsApp
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

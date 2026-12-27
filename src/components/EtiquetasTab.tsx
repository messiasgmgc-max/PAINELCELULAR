'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Filter,
  Layers,
  Minus,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  X,
  ZoomIn,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { GlassCard } from '@/components/GlassCard';
import { useAparelhos } from '@/hooks/useAparelhos';
import { useAuth } from '@/hooks/useAuth';
import { useStoreConfig } from '@/hooks/useStoreConfig';
import { generateCode128SvgString } from '@/lib/barcodeGenerator';
import { SEM_COFRE, cofreDaUnidade, nomeDoCofre, type Cofre } from '@/lib/estoque/cofres';
import {
  AJUSTE_FINO_PADRAO,
  OPCOES_PARCELAMENTO_PADRAO,
  PRESETS_CAMPOS,
  PRESETS_ETIQUETA,
  TODOS_CAMPOS_ETIQUETA,
  aparelhoEstaDisponivelParaEtiqueta,
  calcularLayoutEtiqueta,
  calcularTotalPaginas,
  contarTotalEtiquetas,
  extrairIdentificadorAparelho,
  extrairSaudeBateria,
  filtrarAparelhosEtiqueta,
  formatarCondicaoEtiqueta,
  formatarMoedaBRL,
  gerarDocumentoImpressaoHtml,
  gerarQrCodeSvgString,
  inferirTipoMidia,
  mapearModeloGlobalDb,
  montarDadosEtiqueta,
  obterCopiasDoAparelho,
  validarModeloEtiqueta,
  type AjusteFinoEtiqueta,
  type AparelhoEtiquetaInput,
  type CampoEtiqueta,
  type DadosEtiquetaRender,
  type FiltrosAparelhoEtiqueta,
  type LayoutEtiquetaCalculado,
  type ModeloEtiqueta,
  type OpcoesParcelamento,
  type TipoCodigoEtiqueta,
} from '@/lib/etiquetas/formatos';
import { consumirPreselecaoEtiquetas, etiquetasImpressas, semEtiqueta } from '@/lib/etiquetas/pendentes';
import { supabase } from '@/lib/supabaseClient';
import { getAparelhoCodigo } from '@/lib/utils';

const STORAGE_PREFS_KEY = 'phonecenter:etiquetas:prefs:v2';
const MM_TO_PX = 3.7795275591;

const APARELHO_EXEMPLO: AparelhoEtiquetaInput = {
  id: 'exemplo-preview',
  marca: 'Apple',
  modelo: 'iPhone 15 Pro Max',
  capacidade: '256GB',
  cor: 'Titânio Natural',
  condicao: 'seminovo',
  saude_bateria: '94%',
  imei: '358012345678901',
  codigo: '00421589',
  preco: 5499,
  ativo: true,
  status: 'disponivel',
};

const LABELS_CAMPOS: Array<{ id: CampoEtiqueta; label: string; curto: string }> = [
  { id: 'nomeLoja', label: 'Nome da loja', curto: 'Loja' },
  { id: 'marcaModelo', label: 'Modelo', curto: 'Modelo' },
  { id: 'capacidade', label: 'Capacidade / GB', curto: 'GB' },
  { id: 'cor', label: 'Cor', curto: 'Cor' },
  { id: 'saudeBateria', label: 'Saúde bateria', curto: 'Bateria' },
  { id: 'condicao', label: 'Condição', curto: 'Condição' },
  { id: 'codigo', label: 'Código interno', curto: 'Código' },
  { id: 'imei', label: 'IMEI / Série', curto: 'IMEI' },
  { id: 'preco', label: 'Preço à vista', curto: 'Preço' },
  { id: 'parcela', label: 'Parcela destacada', curto: 'Parcela' },
];

type ZoomPreview = 'auto' | 1 | 1.5 | 2;
type AbaMidia = 'termica' | 'a4' | 'globais';

interface EtiquetaPreviewCardProps {
  dados: DadosEtiquetaRender;
  layout: LayoutEtiquetaCalculado;
  ajuste: AjusteFinoEtiqueta;
  zoom: ZoomPreview;
  larguraContainerPx: number;
}

function EtiquetaPreviewCard({
  dados,
  layout,
  ajuste,
  zoom,
  larguraContainerPx,
}: EtiquetaPreviewCardProps) {
  const larguraBasePx = layout.larguraEtiquetaMm * MM_TO_PX;
  const alturaBasePx = layout.alturaEtiquetaMm * MM_TO_PX;

  const escalaEfetiva = useMemo(() => {
    if (zoom !== 'auto') return zoom;
    const disponivelW = Math.max(220, larguraContainerPx - 32);
    const disponivelH = 260;
    const ratioW = disponivelW / Math.max(1, larguraBasePx);
    const ratioH = disponivelH / Math.max(1, alturaBasePx);
    return Math.min(2.3, Math.max(0.65, Math.min(ratioW, ratioH)));
  }, [zoom, larguraContainerPx, larguraBasePx, alturaBasePx]);

  const barcodeSvg = useMemo(() => {
    if (dados.tipoCodigo !== 'barras' || !dados.valorCodigo) return '';
    return generateCode128SvgString(dados.valorCodigo, {
      height: layout.densidade === 'compacta' ? 18 : 26,
      width: 1.2,
      showText: false,
    });
  }, [dados.tipoCodigo, dados.valorCodigo, layout.densidade]);

  const qrSvg = useMemo(() => {
    if (dados.tipoCodigo !== 'qr' || !dados.valorCodigo) return '';
    return gerarQrCodeSvgString(dados.valorCodigo);
  }, [dados.tipoCodigo, dados.valorCodigo]);

  const raioCss = ajuste.bordaArredondada
    ? layout.densidade === 'compacta'
      ? '1.4mm'
      : '2.2mm'
    : '0';

  const temConteudo = Boolean(
    dados.nomeLoja ||
      dados.titulo ||
      dados.badges.length > 0 ||
      dados.detalhes.length > 0 ||
      dados.precoTexto ||
      dados.parcelaTexto ||
      barcodeSvg ||
      qrSvg
  );

  const corpoInfo = (
    <div
      style={{
        flex: '1 1 auto',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-start',
        gap: layout.densidade === 'compacta' ? '0.3mm' : '0.6mm',
      }}
    >
      {dados.nomeLoja && (
        <div
          style={{
            fontSize: `${layout.fonteLojaPx}px`,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            color: '#333333',
            lineHeight: 1.05,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {dados.nomeLoja}
        </div>
      )}
      {dados.titulo && (
        <div
          style={{
            fontSize: `${layout.fonteTituloPx}px`,
            fontWeight: 800,
            textTransform: 'uppercase',
            lineHeight: 1.08,
            color: '#000000',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {dados.titulo}
        </div>
      )}
      {dados.badges.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: layout.densidade === 'compacta' ? '0.4mm' : '0.8mm',
            alignItems: 'center',
          }}
        >
          {dados.badges.map((badge, idx) => (
            <span
              key={`${badge}-${idx}`}
              style={{
                fontSize: `${Math.max(5.8, layout.fonteTextoPx - 0.6)}px`,
                fontWeight: 700,
                lineHeight: 1.1,
                padding: layout.densidade === 'compacta' ? '0.15mm 0.7mm' : '0.3mm 1.1mm',
                border: '0.2mm solid #222222',
                borderRadius: '0.7mm',
                whiteSpace: 'nowrap',
                color: '#000000',
              }}
            >
              {badge}
            </span>
          ))}
        </div>
      )}
      {dados.detalhes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25mm' }}>
          {dados.detalhes.map((linha, idx) => (
            <div
              key={`${linha}-${idx}`}
              style={{
                fontSize: `${layout.fonteTextoPx}px`,
                fontFamily: "'Courier New', Courier, monospace",
                fontWeight: 600,
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: '#000000',
              }}
            >
              {linha}
            </div>
          ))}
        </div>
      )}
      {(dados.precoTexto || dados.parcelaTexto) && (
        <div
          style={{
            marginTop: 'auto',
            paddingTop: '0.4mm',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.2mm',
          }}
        >
          {dados.precoTexto && (
            <div
              style={{
                fontSize: `${layout.fontePrecoPx}px`,
                fontWeight: 900,
                lineHeight: 1.02,
                letterSpacing: '-0.02em',
                color: '#000000',
              }}
            >
              {dados.precoTexto}
            </div>
          )}
          {dados.parcelaTexto && (
            <div
              style={{
                fontSize: `${layout.fonteParcelaPx}px`,
                fontWeight: 700,
                lineHeight: 1.1,
                color: '#111111',
              }}
            >
              {dados.parcelaTexto}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="relative shrink-0"
      style={{
        width: `${larguraBasePx * escalaEfetiva}px`,
        height: `${alturaBasePx * escalaEfetiva}px`,
      }}
    >
      <div
        className="shadow-2xl select-none"
        style={{
          width: `${layout.larguraEtiquetaMm}mm`,
          height: `${layout.alturaEtiquetaMm}mm`,
          transform: `scale(${escalaEfetiva})`,
          transformOrigin: 'top left',
          background: '#ffffff',
          color: '#000000',
          fontFamily: 'Arial, Helvetica, sans-serif',
          border: ajuste.mostrarBorda ? '0.35mm solid #111111' : '0.25mm dashed #cbd5e1',
          borderRadius: raioCss,
          padding: `${layout.paddingEtiquetaMm}mm`,
          overflow: 'hidden',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        {!temConteudo ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '9px',
              color: '#64748b',
              textAlign: 'center',
            }}
          >
            Ative ao menos um campo
          </div>
        ) : qrSvg ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'stretch',
              justifyContent: 'space-between',
              height: '100%',
              minHeight: 0,
              gap: '1.4mm',
            }}
          >
            {corpoInfo}
            <div
              style={{
                flex: '0 0 auto',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: `${layout.tamanhoQrMm}mm`,
                  height: `${layout.tamanhoQrMm}mm`,
                }}
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            </div>
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              height: '100%',
              minHeight: 0,
              gap: '0.4mm',
            }}
          >
            {corpoInfo}
            {barcodeSvg && (
              <div
                style={{
                  width: '100%',
                  flex: '0 0 auto',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  overflow: 'hidden',
                  paddingTop: '0.2mm',
                }}
                className="[&_svg]:max-w-[96%] [&_svg]:w-auto [&_svg]:h-auto [&_svg]:block"
              >
                <div
                  style={{ maxHeight: `${layout.alturaBarcodeMm}mm`, display: 'flex', alignItems: 'center' }}
                  className="[&_svg]:max-h-full"
                  dangerouslySetInnerHTML={{ __html: barcodeSvg }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function EtiquetasTab() {
  const { aparelhos, loading, fetchAparelhos } = useAparelhos();
  const { usuario } = useAuth();
  const { config: storeConfig } = useStoreConfig();

  const [modelosGlobais, setModelosGlobais] = useState<ModeloEtiqueta[]>([]);
  const [loadingModelosEtiqueta, setLoadingModelosEtiqueta] = useState(false);
  const [erroModelosEtiqueta, setErroModelosEtiqueta] = useState<string | null>(null);
  const [modelosGlobaisDisponiveis, setModelosGlobaisDisponiveis] = useState(true);

  const [abaMidia, setAbaMidia] = useState<AbaMidia>('termica');
  const [modeloEtiquetaId, setModeloEtiquetaId] = useState<string>('preset-termica-50x30');

  const [camposEtiqueta, setCamposEtiqueta] = useState<CampoEtiqueta[]>([
    'marcaModelo',
    'capacidade',
    'cor',
    'saudeBateria',
    'codigo',
    'imei',
  ]);
  const [tipoCodigo, setTipoCodigo] = useState<TipoCodigoEtiqueta>('barras');
  const [nomeLojaCustom, setNomeLojaCustom] = useState('');
  const [parcelamento, setParcelamento] = useState<OpcoesParcelamento>(OPCOES_PARCELAMENTO_PADRAO);
  const [ajusteFino, setAjusteFino] = useState<AjusteFinoEtiqueta>(AJUSTE_FINO_PADRAO);
  const [mostrarAjusteFino, setMostrarAjusteFino] = useState(false);

  const [zoomPreview, setZoomPreview] = useState<ZoomPreview>('auto');
  const [indicePreview, setIndicePreview] = useState(0);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [larguraPreviewPx, setLarguraPreviewPx] = useState(340);

  const [aparelhosSelecionadosIds, setAparelhosSelecionadosIds] = useState<string[]>([]);
  const [copiasPorId, setCopiasPorId] = useState<Record<string, number>>({});
  const [copiasPadrao, setCopiasPadrao] = useState(1);

  const [cofres, setCofres] = useState<Cofre[]>([]);
  const [filtros, setFiltros] = useState<FiltrosAparelhoEtiqueta>({
    busca: '',
    apenasSemEtiqueta: false,
    condicao: 'todas',
    cofreId: 'todos',
    categoria: 'todas',
  });
  const [mostrarFiltrosAvancados, setMostrarFiltrosAvancados] = useState(false);

  const [showEditor, setShowEditor] = useState(false);
  const [salvandoModelo, setSalvandoModelo] = useState(false);
  const [modeloEmEdicao, setModeloEmEdicao] = useState<ModeloEtiqueta>(PRESETS_ETIQUETA[1]);
  const [imprimindo, setImprimindo] = useState(false);

  // Carrega preferências salvas localmente para não reconfigurar a impressora todo dia
  const prefsCarregadasRef = useRef(false);
  const pularPrimeiroSaveRef = useRef(true);
  useEffect(() => {
    if (prefsCarregadasRef.current) return;
    prefsCarregadasRef.current = true;
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.modeloEtiquetaId === 'string' && parsed.modeloEtiquetaId) {
        setModeloEtiquetaId(parsed.modeloEtiquetaId);
      }
      if (parsed.abaMidia === 'termica' || parsed.abaMidia === 'a4' || parsed.abaMidia === 'globais') {
        setAbaMidia(parsed.abaMidia);
      }
      if (Array.isArray(parsed.camposEtiqueta)) {
        const validos = parsed.camposEtiqueta.filter((c: unknown): c is CampoEtiqueta =>
          (TODOS_CAMPOS_ETIQUETA as readonly string[]).includes(String(c))
        );
        setCamposEtiqueta(validos);
      }
      if (parsed.tipoCodigo === 'nenhum' || parsed.tipoCodigo === 'barras' || parsed.tipoCodigo === 'qr') {
        setTipoCodigo(parsed.tipoCodigo);
      }
      if (typeof parsed.nomeLojaCustom === 'string') {
        setNomeLojaCustom(parsed.nomeLojaCustom);
      }
      if (parsed.parcelamento && typeof parsed.parcelamento === 'object') {
        setParcelamento({ ...OPCOES_PARCELAMENTO_PADRAO, ...parsed.parcelamento });
      }
      if (parsed.ajusteFino && typeof parsed.ajusteFino === 'object') {
        setAjusteFino({ ...AJUSTE_FINO_PADRAO, ...parsed.ajusteFino });
      }
    } catch {
      // Ignora cache local inválido
    }
  }, []);

  useEffect(() => {
    if (!prefsCarregadasRef.current) return;
    if (pularPrimeiroSaveRef.current) {
      pularPrimeiroSaveRef.current = false;
      return;
    }
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          modeloEtiquetaId,
          abaMidia,
          camposEtiqueta,
          tipoCodigo,
          nomeLojaCustom,
          parcelamento,
          ajusteFino,
        })
      );
    } catch {
      // Modo privado / cota cheia
    }
  }, [modeloEtiquetaId, abaMidia, camposEtiqueta, tipoCodigo, nomeLojaCustom, parcelamento, ajusteFino]);

  // Observa largura do palco de preview para auto-escala fiel
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el) return;
    const atualizar = () => {
      if (el.clientWidth > 0) setLarguraPreviewPx(el.clientWidth);
    };
    atualizar();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(atualizar);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Carrega cofres da loja para filtro rápido
  const lojaIdAtual = usuario?.lojaId || (usuario as { loja_id?: string } | null)?.loja_id || null;
  useEffect(() => {
    if (!lojaIdAtual) {
      setCofres([]);
      return;
    }
    let ativo = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('estoque_cofres')
          .select('*')
          .eq('loja_id', lojaIdAtual)
          .order('ordem', { ascending: true });
        if (!error && Array.isArray(data) && ativo) {
          setCofres(data as Cofre[]);
        }
      } catch {
        // Silencioso: loja pode não usar cofres
      }
    })();
    return () => {
      ativo = false;
    };
  }, [lojaIdAtual]);

  // Carrega modelos globais salvos no banco (mantendo 100% compatibilidade com a tabela existente)
  useEffect(() => {
    const carregarModelosGlobais = async () => {
      setLoadingModelosEtiqueta(true);
      setErroModelosEtiqueta(null);
      setModelosGlobaisDisponiveis(true);
      try {
        const { data, error } = await supabase
          .from('etiqueta_modelos_globais')
          .select('*')
          .eq('ativo', true)
          .order('nome', { ascending: true });

        if (error) throw error;

        const modelos = (data || []).map((row) => mapearModeloGlobalDb(row as Record<string, unknown>));
        setModelosGlobais(modelos);
      } catch (error) {
        const errorText = String((error as { message?: string })?.message || error || '').toLowerCase();
        const tabelaInexistente =
          errorText.includes('etiqueta_modelos_globais') && errorText.includes('does not exist');
        if (tabelaInexistente) {
          setModelosGlobaisDisponiveis(false);
          setErroModelosEtiqueta(
            'Tabela global de modelos ausente no banco. Os presets prontos continuam funcionando normalmente.'
          );
        } else {
          setErroModelosEtiqueta('Não foi possível sincronizar modelos globais. Presets locais ativos.');
        }
        setModelosGlobais([]);
      } finally {
        setLoadingModelosEtiqueta(false);
      }
    };

    carregarModelosGlobais();
  }, []);

  const todosModelos = useMemo(
    () => [...PRESETS_ETIQUETA, ...modelosGlobais],
    [modelosGlobais]
  );

  const modeloEtiquetaAtivo = useMemo(
    () => todosModelos.find((item) => item.id === modeloEtiquetaId) || PRESETS_ETIQUETA[1],
    [todosModelos, modeloEtiquetaId]
  );

  const modelosDaAba = useMemo(() => {
    if (abaMidia === 'termica') return PRESETS_ETIQUETA.filter((m) => m.tipo === 'termica');
    if (abaMidia === 'a4') return PRESETS_ETIQUETA.filter((m) => m.tipo === 'a4');
    return modelosGlobais;
  }, [abaMidia, modelosGlobais]);

  const layoutCalculado = useMemo(
    () => calcularLayoutEtiqueta(modeloEtiquetaAtivo, ajusteFino),
    [modeloEtiquetaAtivo, ajusteFino]
  );

  const ajusteModificado = useMemo(
    () =>
      ajusteFino.deltaMargemMm !== AJUSTE_FINO_PADRAO.deltaMargemMm ||
      ajusteFino.escalaFonte !== AJUSTE_FINO_PADRAO.escalaFonte ||
      ajusteFino.offsetHorizontalMm !== AJUSTE_FINO_PADRAO.offsetHorizontalMm ||
      ajusteFino.offsetVerticalMm !== AJUSTE_FINO_PADRAO.offsetVerticalMm ||
      ajusteFino.mostrarBorda !== AJUSTE_FINO_PADRAO.mostrarBorda ||
      ajusteFino.bordaArredondada !== AJUSTE_FINO_PADRAO.bordaArredondada,
    [ajusteFino]
  );

  const aparelhosNoEstoque = useMemo(
    () => aparelhos.filter((aparelho) => aparelhoEstaDisponivelParaEtiqueta(aparelho)),
    [aparelhos]
  );

  const totalSemEtiqueta = useMemo(
    () => aparelhosNoEstoque.filter(semEtiqueta).length,
    [aparelhosNoEstoque]
  );

  // Pré-seleção vinda do estoque ("Gerar etiquetas" após importar lista)
  const preselecaoRef = useRef<string[] | null>(null);
  const [avisoPreselecao, setAvisoPreselecao] = useState<number | null>(null);
  useEffect(() => {
    const ids = consumirPreselecaoEtiquetas();
    if (ids) {
      preselecaoRef.current = ids;
      setAvisoPreselecao(ids.length);
    }
  }, []);

  useEffect(() => {
    if (aparelhosNoEstoque.length === 0) {
      setAparelhosSelecionadosIds([]);
      return;
    }

    setAparelhosSelecionadosIds((prev) => {
      const preselecao = preselecaoRef.current;
      if (preselecao) {
        preselecaoRef.current = null;
        return preselecao.filter((id) => aparelhosNoEstoque.some((a) => a.id === id));
      }
      if (prev.length > 0) {
        const validos = prev.filter((id) => aparelhosNoEstoque.some((a) => a.id === id));
        if (validos.length > 0) return validos;
      }
      return aparelhosNoEstoque.filter(semEtiqueta).map((a) => a.id);
    });
  }, [aparelhosNoEstoque]);

  const aparelhosVisiveis = useMemo(
    () => filtrarAparelhosEtiqueta(aparelhosNoEstoque, filtros, cofres),
    [aparelhosNoEstoque, filtros, cofres]
  );

  const aparelhosSelecionados = useMemo(
    () => aparelhosNoEstoque.filter((a) => aparelhosSelecionadosIds.includes(a.id)),
    [aparelhosNoEstoque, aparelhosSelecionadosIds]
  );

  const totalEtiquetasGerar = useMemo(
    () => contarTotalEtiquetas(aparelhosSelecionados.map((a) => a.id), copiasPorId, copiasPadrao),
    [aparelhosSelecionados, copiasPorId, copiasPadrao]
  );

  const totalPaginasGerar = useMemo(
    () => calcularTotalPaginas(totalEtiquetasGerar, layoutCalculado.etiquetasPorPagina),
    [totalEtiquetasGerar, layoutCalculado.etiquetasPorPagina]
  );

  const todosVisiveisSelecionados =
    aparelhosVisiveis.length > 0 &&
    aparelhosVisiveis.every((a) => aparelhosSelecionadosIds.includes(a.id));

  const filtrosAtivosCount = useMemo(() => {
    let n = 0;
    if (filtros.apenasSemEtiqueta) n += 1;
    if (filtros.condicao !== 'todas') n += 1;
    if (filtros.cofreId !== 'todos') n += 1;
    if (filtros.categoria !== 'todas') n += 1;
    return n;
  }, [filtros]);

  // Mantém o índice de preview dentro dos limites da seleção atual
  const listaPreview = aparelhosSelecionados.length > 0 ? aparelhosSelecionados : [APARELHO_EXEMPLO];
  const indicePreviewSeguro = Math.min(indicePreview, Math.max(0, listaPreview.length - 1));
  const aparelhoPreview = listaPreview[indicePreviewSeguro];
  const usandoExemplo = aparelhosSelecionados.length === 0;

  const nomeLojaEfetivo = (nomeLojaCustom.trim() || storeConfig?.nomeLoja || 'Phone Center').trim();

  const dadosPreview = useMemo(
    () =>
      montarDadosEtiqueta(aparelhoPreview, {
        campos: camposEtiqueta,
        tipoCodigo,
        nomeLoja: nomeLojaEfetivo,
        parcelamento,
        densidade: layoutCalculado.densidade,
      }),
    [aparelhoPreview, camposEtiqueta, tipoCodigo, nomeLojaEfetivo, parcelamento, layoutCalculado.densidade]
  );

  const toggleCampoEtiqueta = (campo: CampoEtiqueta) => {
    setCamposEtiqueta((prev) =>
      prev.includes(campo) ? prev.filter((item) => item !== campo) : [...prev, campo]
    );
  };

  const toggleAparelhoSelecionado = (id: string) => {
    setAparelhosSelecionadosIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const alterarCopiasAparelho = (id: string, delta: number) => {
    setCopiasPorId((prev) => {
      const atual = obterCopiasDoAparelho(id, prev, copiasPadrao);
      const proximo = Math.min(99, Math.max(1, atual + delta));
      return { ...prev, [id]: proximo };
    });
    if (delta > 0 && !aparelhosSelecionadosIds.includes(id)) {
      setAparelhosSelecionadosIds((prev) => [...prev, id]);
    }
  };

  const aplicarCopiasATodos = (novaQtd: number) => {
    const qtd = Math.min(99, Math.max(1, Math.floor(novaQtd) || 1));
    setCopiasPadrao(qtd);
    setCopiasPorId((prev) => {
      const next = { ...prev };
      for (const id of aparelhosSelecionadosIds) {
        next[id] = qtd;
      }
      return next;
    });
    toast.success(`${qtd} cópia(s) aplicada(s) aos itens selecionados.`);
  };

  const selecionarTodosFiltrados = () => {
    if (todosVisiveisSelecionados) {
      setAparelhosSelecionadosIds((prev) =>
        prev.filter((id) => !aparelhosVisiveis.some((a) => a.id === id))
      );
    } else {
      setAparelhosSelecionadosIds((prev) =>
        Array.from(new Set([...prev, ...aparelhosVisiveis.map((a) => a.id)]))
      );
    }
  };

  const limparSelecao = () => {
    setAparelhosSelecionadosIds([]);
    setIndicePreview(0);
  };

  const marcarSoSemEtiqueta = () => {
    const ids = aparelhosNoEstoque.filter(semEtiqueta).map((a) => a.id);
    setAparelhosSelecionadosIds(ids);
    setFiltros((prev) => ({ ...prev, apenasSemEtiqueta: true }));
    setIndicePreview(0);
  };

  const limparFiltros = () => {
    setFiltros({
      busca: '',
      apenasSemEtiqueta: false,
      condicao: 'todas',
      cofreId: 'todos',
      categoria: 'todas',
    });
  };

  const abrirNovoModelo = () => {
    setModeloEmEdicao({
      ...modeloEtiquetaAtivo,
      id: 'novo',
      nome: `${modeloEtiquetaAtivo.nome} (Custom)`,
      origem: 'global',
    });
    setShowEditor(true);
  };

  const abrirEdicaoModelo = (modelo: ModeloEtiqueta) => {
    if (modelo.origem === 'preset') {
      setModeloEmEdicao({
        ...modelo,
        id: 'novo',
        nome: `${modelo.nome} (Loja)`,
        origem: 'global',
      });
    } else {
      setModeloEmEdicao({ ...modelo });
    }
    setShowEditor(true);
  };

  const salvarModelo = async () => {
    const validacao = validarModeloEtiqueta(modeloEmEdicao);
    if (!validacao.valido) {
      toast.error(validacao.erros[0]);
      return;
    }

    setSalvandoModelo(true);
    try {
      const payload = {
        nome: modeloEmEdicao.nome.trim(),
        colunas: modeloEmEdicao.colunas,
        largura_pagina_mm: modeloEmEdicao.larguraPaginaMm,
        altura_pagina_mm: modeloEmEdicao.alturaPaginaMm,
        margem_mm: modeloEmEdicao.margemMm,
        espacamento_mm: modeloEmEdicao.espacamentoMm,
        altura_minima_etiqueta_mm: modeloEmEdicao.alturaMinimaEtiquetaMm,
        fonte_titulo_px: Math.round(modeloEmEdicao.fonteTituloPx),
        fonte_texto_px: Math.round(modeloEmEdicao.fonteTextoPx),
        fonte_preco_px: Math.round(modeloEmEdicao.fontePrecoPx),
        mostrar_capacidade: modeloEmEdicao.mostrarCapacidade,
        mostrar_condicao: modeloEmEdicao.mostrarCondicao,
        mostrar_imei: modeloEmEdicao.mostrarImei,
        ativo: true,
      };

      if (!modelosGlobaisDisponiveis) {
        const idFinal = modeloEmEdicao.id === 'novo' ? `local-${Date.now()}` : modeloEmEdicao.id;
        const modeloLocal: ModeloEtiqueta = {
          ...modeloEmEdicao,
          id: idFinal,
          tipo: inferirTipoMidia(modeloEmEdicao.larguraPaginaMm, modeloEmEdicao.alturaPaginaMm),
          origem: 'local',
        };
        setModelosGlobais((prev) => {
          const idx = prev.findIndex((m) => m.id === idFinal);
          if (idx >= 0) {
            const copia = [...prev];
            copia[idx] = modeloLocal;
            return copia;
          }
          return [...prev, modeloLocal];
        });
        setModeloEtiquetaId(idFinal);
        setAbaMidia('globais');
        setShowEditor(false);
        toast.success('Modelo salvo localmente.');
        return;
      }

      if (modeloEmEdicao.id === 'novo') {
        const { data, error } = await supabase
          .from('etiqueta_modelos_globais')
          .insert([payload])
          .select('*')
          .single();

        if (error) throw error;

        const novoModelo = mapearModeloGlobalDb(data as Record<string, unknown>);
        setModelosGlobais((prev) => [...prev, novoModelo]);
        setModeloEtiquetaId(novoModelo.id);
        setAbaMidia('globais');
        toast.success('Modelo global criado com sucesso.');
      } else {
        const { error } = await supabase
          .from('etiqueta_modelos_globais')
          .update(payload)
          .eq('id', modeloEmEdicao.id);

        if (error) throw error;

        const atualizado: ModeloEtiqueta = {
          ...modeloEmEdicao,
          tipo: inferirTipoMidia(modeloEmEdicao.larguraPaginaMm, modeloEmEdicao.alturaPaginaMm),
        };
        setModelosGlobais((prev) =>
          prev.map((item) => (item.id === modeloEmEdicao.id ? atualizado : item))
        );
        toast.success('Modelo global atualizado.');
      }

      setShowEditor(false);
    } catch (error) {
      const msg = (error as { message?: string })?.message || 'erro desconhecido';
      toast.error(`Erro ao salvar modelo: ${msg}`);
    } finally {
      setSalvandoModelo(false);
    }
  };

  const imprimirEtiquetas = async () => {
    if (aparelhosSelecionados.length === 0) {
      toast.warning('Selecione ao menos um aparelho do estoque para imprimir.');
      return;
    }
    if (camposEtiqueta.length === 0 && tipoCodigo === 'nenhum') {
      toast.warning('Ative ao menos um campo ou código (barras/QR) na etiqueta.');
      return;
    }

    const itensRender: DadosEtiquetaRender[] = [];
    for (const aparelho of aparelhosSelecionados) {
      const qtd = obterCopiasDoAparelho(aparelho.id, copiasPorId, copiasPadrao);
      const dados = montarDadosEtiqueta(aparelho, {
        campos: camposEtiqueta,
        tipoCodigo,
        nomeLoja: nomeLojaEfetivo,
        parcelamento,
        densidade: layoutCalculado.densidade,
      });
      for (let i = 0; i < qtd; i += 1) {
        itensRender.push(dados);
      }
    }

    const html = gerarDocumentoImpressaoHtml({
      itens: itensRender,
      layout: layoutCalculado,
      ajuste: ajusteFino,
      tituloDocumento: `Etiquetas — ${nomeLojaEfetivo}`,
      gerarBarcodeSvg: (valor) =>
        generateCode128SvgString(valor, {
          height: layoutCalculado.densidade === 'compacta' ? 18 : 26,
          width: 1.2,
          showText: false,
        }),
      gerarQrSvg: gerarQrCodeSvgString,
    });

    // Abre a janela antes de gravar a contagem para evitar bloqueio de pop-up pelo navegador
    const win = window.open('', '_blank');
    if (!win) {
      toast.error('Pop-up bloqueado pelo navegador. Libere pop-ups para imprimir as etiquetas.');
      return;
    }

    win.document.open();
    win.document.write(html);
    win.document.close();

    setImprimindo(true);
    try {
      await Promise.all(
        aparelhosSelecionados.map((aparelho) => {
          const atual = etiquetasImpressas(aparelho);
          const incremento = obterCopiasDoAparelho(aparelho.id, copiasPorId, copiasPadrao);
          return supabase
            .from('aparelhos') // estoque-guard: sem-ciclo
            .update({ etiquetas_impressas: atual + incremento })
            .eq('id', aparelho.id);
        })
      );
      await fetchAparelhos();
      toast.success(
        `${itensRender.length} etiqueta(s) enviada(s) para impressão (${totalPaginasGerar} ${
          layoutCalculado.tipo === 'a4' ? 'folha(s) A4' : 'carreira(s)'
        }).`
      );
    } catch (err) {
      console.error('Erro ao atualizar contagem de etiquetas no Supabase:', err);
      toast.warning('Etiquetas abertas para impressão, mas não foi possível atualizar o contador no banco.');
    } finally {
      setImprimindo(false);
    }
  };

  return (
    <div className="space-y-4 overflow-x-hidden min-w-0">
      {/* Cabeçalho compacto mobile-first */}
      <GlassCard className="rounded-3xl !p-4 sm:!p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="h-9 w-9 rounded-2xl bg-blue-500/15 border border-blue-400/30 flex items-center justify-center text-blue-400 shrink-0">
                <Tag className="w-4 h-4" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">Etiquetas de Estoque</h2>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-muted-foreground">
                {modeloEtiquetaAtivo.nome}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Presets reais para impressoras térmicas e folha A4, preview fiel em tempo real e controle de cópias por aparelho.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={abrirNovoModelo}
              className="h-10 rounded-2xl gap-1.5 bg-white/5 border-white/15 hover:bg-white/15 text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo Modelo
            </Button>
            {modeloEtiquetaAtivo.origem !== 'preset' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => abrirEdicaoModelo(modeloEtiquetaAtivo)}
                className="h-10 rounded-2xl gap-1.5 bg-white/5 border-white/15 hover:bg-white/15 text-xs font-semibold"
              >
                <Pencil className="w-3.5 h-3.5" />
                Editar
              </Button>
            )}
            <Button
              type="button"
              onClick={imprimirEtiquetas}
              disabled={imprimindo || aparelhosSelecionados.length === 0}
              className="h-10 px-4 rounded-2xl gap-2 bg-blue-600 hover:bg-blue-500 text-white font-bold shadow-lg shadow-blue-600/25 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>
                {imprimindo
                  ? 'Preparando...'
                  : `Imprimir (${totalEtiquetasGerar})`}
              </span>
            </Button>
          </div>
        </div>

        {/* KPIs rápidos da fila de impressão */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-2xl border border-white/10 bg-slate-900/50 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Selecionados</div>
            <div className="text-base sm:text-lg font-bold text-foreground">
              {aparelhosSelecionados.length}
              <span className="text-xs font-normal text-muted-foreground ml-1">/ {aparelhosNoEstoque.length}</span>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/50 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total etiquetas</div>
            <div className="text-base sm:text-lg font-bold text-blue-400">{totalEtiquetasGerar}</div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/50 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {layoutCalculado.tipo === 'a4' ? 'Folhas A4' : 'Carreiras / Rolo'}
            </div>
            <div className="text-base sm:text-lg font-bold text-emerald-400">
              {totalPaginasGerar}
              <span className="text-[11px] font-normal text-muted-foreground ml-1">
                ({layoutCalculado.etiquetasPorPagina}/pág)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/50 px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sem etiqueta</div>
            <div className="text-base sm:text-lg font-bold text-amber-400">{totalSemEtiqueta}</div>
          </div>
        </div>

        {avisoPreselecao !== null && (
          <div className="flex items-start justify-between gap-3 text-xs sm:text-sm text-emerald-200 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-3">
            <p>
              <strong>{avisoPreselecao} aparelho(s) da lista</strong> já estão marcados. Confira o preview e clique em{' '}
              <strong>Imprimir</strong>.
            </p>
            <button
              type="button"
              onClick={() => setAvisoPreselecao(null)}
              className="text-emerald-300 hover:text-white shrink-0"
              aria-label="Fechar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {erroModelosEtiqueta && (
          <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3">
            {erroModelosEtiqueta}
          </div>
        )}
      </GlassCard>

      {/* Studio de Configuração + Preview Fiel em Tempo Real */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Coluna Esquerda: Presets, Ajuste Fino e Campos */}
        <div className="xl:col-span-7 space-y-4 min-w-0">
          {/* Card 1: Formato e Impressora */}
          <GlassCard className="rounded-3xl !p-4 sm:!p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-foreground">
                  1. Tamanho &amp; Impressora
                </h3>
              </div>

              <div className="flex items-center gap-1 rounded-xl bg-slate-900/70 border border-white/10 p-1">
                {(
                  [
                    { id: 'termica', label: 'Térmica' },
                    { id: 'a4', label: 'Folha A4' },
                    { id: 'globais', label: `Salvos (${modelosGlobais.length})` },
                  ] as const
                ).map((aba) => (
                  <button
                    key={aba.id}
                    type="button"
                    onClick={() => setAbaMidia(aba.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                      abaMidia === aba.id
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {aba.label}
                  </button>
                ))}
              </div>
            </div>

            {abaMidia === 'globais' && loadingModelosEtiqueta ? (
              <div className="text-xs text-muted-foreground py-3">Carregando modelos globais...</div>
            ) : modelosDaAba.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-white/5 p-4 text-center space-y-2">
                <p className="text-xs text-muted-foreground">Nenhum modelo personalizado salvo ainda.</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={abrirNovoModelo}
                  className="rounded-xl text-xs gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Criar a partir do formato atual
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {modelosDaAba.map((modelo) => {
                  const ativo = modelo.id === modeloEtiquetaAtivo.id;
                  return (
                    <button
                      key={modelo.id}
                      type="button"
                      onClick={() => setModeloEtiquetaId(modelo.id)}
                      className={`text-left rounded-2xl border p-2.5 transition-all min-w-0 ${
                        ativo
                          ? 'border-blue-500 bg-blue-500/15 shadow-md shadow-blue-500/10'
                          : 'border-white/10 bg-slate-900/50 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold truncate">{modelo.nome}</span>
                        {ativo && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                      </div>
                      <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                        {modelo.descricao || `${modelo.larguraPaginaMm}×${modelo.alturaPaginaMm} mm`}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Barra expansível de Ajuste Fino (calibração de impressora) */}
            <div className="pt-1 border-t border-white/10">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setMostrarAjusteFino((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{mostrarAjusteFino ? 'Ocultar ajuste fino' : 'Ajuste fino (margem, fonte e calibração)'}</span>
                  {ajusteModificado && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-blue-500/20 border border-blue-400/30">
                      ativo
                    </span>
                  )}
                </button>

                {ajusteModificado && (
                  <button
                    type="button"
                    onClick={() => setAjusteFino(AJUSTE_FINO_PADRAO)}
                    className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Resetar
                  </button>
                )}
              </div>

              {mostrarAjusteFino && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-white/10 bg-slate-950/50 p-3">
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted-foreground font-semibold">Escala da fonte</span>
                      <span className="font-mono font-bold text-blue-400">{Math.round(ajusteFino.escalaFonte * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={ajusteFino.escalaFonte}
                      onChange={(e) =>
                        setAjusteFino((prev) => ({ ...prev, escalaFonte: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted-foreground font-semibold">Ajuste de margem</span>
                      <span className="font-mono font-bold text-blue-400">
                        {ajusteFino.deltaMargemMm >= 0 ? `+${ajusteFino.deltaMargemMm}` : ajusteFino.deltaMargemMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={6}
                      step={0.5}
                      value={ajusteFino.deltaMargemMm}
                      onChange={(e) =>
                        setAjusteFino((prev) => ({ ...prev, deltaMargemMm: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted-foreground font-semibold">Calibração horizontal (X)</span>
                      <span className="font-mono font-bold text-cyan-400">
                        {ajusteFino.offsetHorizontalMm >= 0 ? `+${ajusteFino.offsetHorizontalMm}` : ajusteFino.offsetHorizontalMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      step={0.5}
                      value={ajusteFino.offsetHorizontalMm}
                      onChange={(e) =>
                        setAjusteFino((prev) => ({ ...prev, offsetHorizontalMm: Number(e.target.value) }))
                      }
                      className="w-full accent-cyan-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted-foreground font-semibold">Calibração vertical (Y)</span>
                      <span className="font-mono font-bold text-cyan-400">
                        {ajusteFino.offsetVerticalMm >= 0 ? `+${ajusteFino.offsetVerticalMm}` : ajusteFino.offsetVerticalMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-5}
                      max={5}
                      step={0.5}
                      value={ajusteFino.offsetVerticalMm}
                      onChange={(e) =>
                        setAjusteFino((prev) => ({ ...prev, offsetVerticalMm: Number(e.target.value) }))
                      }
                      className="w-full accent-cyan-500"
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1 border-t border-white/10 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ajusteFino.mostrarBorda}
                        onChange={(e) =>
                          setAjusteFino((prev) => ({ ...prev, mostrarBorda: e.target.checked }))
                        }
                      />
                      <span>Borda na etiqueta</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ajusteFino.bordaArredondada}
                        onChange={(e) =>
                          setAjusteFino((prev) => ({ ...prev, bordaArredondada: e.target.checked }))
                        }
                      />
                      <span>Cantos arredondados</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </GlassCard>

          {/* Card 2: Campos da Etiqueta & Código de Barras / QR */}
          <GlassCard className="rounded-3xl !p-4 sm:!p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-foreground">
                  2. Conteúdo da Etiqueta
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCamposEtiqueta([...PRESETS_CAMPOS.estoque]);
                    setTipoCodigo('barras');
                  }}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 hover:bg-white/15"
                >
                  Estoque
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCamposEtiqueta([...PRESETS_CAMPOS.vitrine]);
                    setTipoCodigo('qr');
                  }}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25"
                >
                  Vitrine c/ Preço
                </button>
                <button
                  type="button"
                  onClick={() => setCamposEtiqueta([...PRESETS_CAMPOS.completa])}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-xl bg-blue-500/15 text-blue-300 border border-blue-500/30 hover:bg-blue-500/25"
                >
                  Todos
                </button>
              </div>
            </div>

            {/* Toggles dos campos */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {LABELS_CAMPOS.map((campo) => {
                const ativo = camposEtiqueta.includes(campo.id);
                return (
                  <button
                    key={campo.id}
                    type="button"
                    onClick={() => toggleCampoEtiqueta(campo.id)}
                    aria-pressed={ativo}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all text-left ${
                      ativo
                        ? 'border-blue-500/60 bg-blue-500/15 text-foreground shadow-sm'
                        : 'border-white/10 bg-slate-900/40 text-muted-foreground hover:bg-white/10'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 border ${
                        ativo ? 'bg-blue-600 border-blue-500 text-white' : 'border-white/20 bg-transparent'
                      }`}
                    >
                      {ativo && <Check className="w-3 h-3" />}
                    </span>
                    <span className="truncate">{campo.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Código de Barras vs QR Code */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/10">
              <span className="text-xs font-bold uppercase text-muted-foreground">Código escaneável</span>
              <div className="grid grid-cols-3 gap-1.5 sm:w-auto">
                {(
                  [
                    { id: 'nenhum', label: 'Nenhum', icon: X },
                    { id: 'barras', label: 'Barras', icon: Barcode },
                    { id: 'qr', label: 'QR Code', icon: QrCode },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const ativo = tipoCodigo === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTipoCodigo(item.id)}
                      className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                        ativo
                          ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 shadow-sm'
                          : 'bg-slate-900/50 border-white/10 text-muted-foreground hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Opções extras condicionais: Nome da loja & Parcela destacada */}
            {(camposEtiqueta.includes('nomeLoja') || camposEtiqueta.includes('parcela')) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
                {camposEtiqueta.includes('nomeLoja') && (
                  <div>
                    <label className="text-[11px] font-bold uppercase text-muted-foreground block mb-1">
                      Texto da loja na etiqueta
                    </label>
                    <Input
                      value={nomeLojaCustom}
                      onChange={(e) => setNomeLojaCustom(e.target.value)}
                      placeholder={storeConfig?.nomeLoja || 'Phone Center'}
                      className="h-9 rounded-xl bg-slate-900/60 border-white/15 text-xs"
                    />
                  </div>
                )}

                {camposEtiqueta.includes('parcela') && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase text-muted-foreground block">
                      Parcela destacada
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <select
                        value={parcelamento.parcelas}
                        onChange={(e) =>
                          setParcelamento((prev) => ({ ...prev, parcelas: Number(e.target.value) || 12 }))
                        }
                        className="h-9 rounded-xl bg-slate-900/80 border border-white/15 px-2.5 text-xs font-semibold text-foreground"
                        aria-label="Quantidade de parcelas"
                      >
                        {[2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 21, 24].map((p) => (
                          <option key={p} value={p}>
                            {p}x
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-1 rounded-xl bg-slate-900/80 border border-white/15 px-2 h-9">
                        <span className="text-[11px] text-muted-foreground">Taxa %</span>
                        <input
                          type="number"
                          min={0}
                          max={60}
                          step={0.5}
                          value={parcelamento.taxaPercentual}
                          onChange={(e) =>
                            setParcelamento((prev) => ({
                              ...prev,
                              taxaPercentual: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-12 bg-transparent text-xs font-bold text-right outline-none"
                          aria-label="Taxa percentual da parcela"
                        />
                      </div>

                      {parcelamento.taxaPercentual > 0 && (
                        <select
                          value={parcelamento.modoTaxa}
                          onChange={(e) =>
                            setParcelamento((prev) => ({
                              ...prev,
                              modoTaxa: e.target.value === 'acrescimo' ? 'acrescimo' : 'repassar',
                            }))
                          }
                          className="h-9 rounded-xl bg-slate-900/80 border border-white/15 px-2 text-xs text-foreground"
                          aria-label="Modo de cálculo da taxa"
                        >
                          <option value="repassar">Repassar</option>
                          <option value="acrescimo">Acréscimo</option>
                        </select>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </GlassCard>
        </div>

        {/* Coluna Direita: Preview Fiel em Tempo Real */}
        <div className="xl:col-span-5 xl:sticky xl:top-4 min-w-0">
          <GlassCard className="rounded-3xl !p-4 sm:!p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <ZoomIn className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-bold uppercase tracking-wider">Preview Real</h3>
                {usandoExemplo && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Exemplo
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 rounded-xl bg-slate-900/70 border border-white/10 p-0.5">
                {(['auto', 1, 1.5, 2] as const).map((z) => (
                  <button
                    key={String(z)}
                    type="button"
                    onClick={() => setZoomPreview(z)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                      zoomPreview === z
                        ? 'bg-cyan-600 text-white'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {z === 'auto' ? 'Auto' : `${z}×`}
                  </button>
                ))}
              </div>
            </div>

            {/* Palco de visualização com grade técnica */}
            <div
              ref={previewContainerRef}
              className="relative rounded-2xl border border-white/10 bg-slate-950/80 min-h-[210px] max-h-[320px] overflow-auto flex items-center justify-center p-4"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)',
                backgroundSize: '14px 14px',
              }}
            >
              <EtiquetaPreviewCard
                dados={dadosPreview}
                layout={layoutCalculado}
                ajuste={ajusteFino}
                zoom={zoomPreview}
                larguraContainerPx={larguraPreviewPx}
              />
            </div>

            {/* Navegação entre aparelhos selecionados */}
            {listaPreview.length > 1 && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/60 border border-white/10 px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setIndicePreview((prev) => (prev <= 0 ? listaPreview.length - 1 : prev - 1))
                  }
                  className="p-1 rounded-lg hover:bg-white/10 text-muted-foreground hover:text-foreground"
                  aria-label="Etiqueta anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs text-muted-foreground truncate">
                  <strong className="text-foreground">{indicePreviewSeguro + 1}</strong> / {listaPreview.length} —{' '}
                  {aparelhoPreview.modelo}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setIndicePreview((prev) => (prev >= listaPreview.length - 1 ? 0 : prev + 1))
                  }
                  className="p-1 rounded-lg hover:bg-white/10 text-muted-foreground hover:text-foreground"
                  aria-label="Próxima etiqueta"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Ficha técnica das medidas exatas */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-white/10 bg-white/5 px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground uppercase">Etiqueta</div>
                <div className="text-xs font-bold font-mono">
                  {layoutCalculado.larguraEtiquetaMm}×{layoutCalculado.alturaEtiquetaMm} mm
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground uppercase">Página</div>
                <div className="text-xs font-bold font-mono">
                  {layoutCalculado.larguraPaginaMm}×{layoutCalculado.alturaPaginaMm} mm
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground uppercase">Grade</div>
                <div className="text-xs font-bold font-mono">
                  {layoutCalculado.colunas}×{layoutCalculado.linhasPorPagina} ({layoutCalculado.etiquetasPorPagina}/pág)
                </div>
              </div>
            </div>

            <Button
              type="button"
              onClick={imprimirEtiquetas}
              disabled={imprimindo || aparelhosSelecionados.length === 0}
              className="w-full h-11 rounded-2xl gap-2 bg-slate-100 text-slate-900 hover:bg-white font-bold shadow-md disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              {aparelhosSelecionados.length === 0
                ? 'Selecione aparelhos abaixo'
                : `Imprimir ${totalEtiquetasGerar} etiqueta(s)`}
            </Button>
          </GlassCard>
        </div>
      </div>

      {/* Seleção Rápida e Produtiva do Estoque */}
      <GlassCard className="rounded-3xl !p-4 sm:!p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-foreground">
              3. Selecionar Aparelhos &amp; Cópias
            </h3>
            <p className="text-xs text-muted-foreground">
              Mostrando {aparelhosVisiveis.length} de {aparelhosNoEstoque.length} item(ns) no estoque.
            </p>
          </div>

          {/* Ações rápidas em lote */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={marcarSoSemEtiqueta}
              disabled={totalSemEtiqueta === 0}
              className="text-xs font-bold px-3 py-1.5 rounded-xl border bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25 transition-all disabled:opacity-40"
            >
              Sem etiqueta ({totalSemEtiqueta})
            </button>

            <button
              type="button"
              onClick={selecionarTodosFiltrados}
              disabled={aparelhosVisiveis.length === 0}
              className="text-xs font-semibold px-3 py-1.5 rounded-xl border border-blue-500/30 bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 flex items-center gap-1.5 disabled:opacity-40"
            >
              {todosVisiveisSelecionados ? (
                <CheckSquare className="w-3.5 h-3.5" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              {todosVisiveisSelecionados
                ? `Desmarcar filtrados (${aparelhosVisiveis.length})`
                : `Selecionar filtrados (${aparelhosVisiveis.length})`}
            </button>

            {aparelhosSelecionadosIds.length > 0 && (
              <button
                type="button"
                onClick={limparSelecao}
                className="text-xs font-semibold px-3 py-1.5 rounded-xl border border-white/15 bg-white/5 text-muted-foreground hover:text-foreground hover:bg-white/10 flex items-center gap-1"
              >
                <Eraser className="w-3.5 h-3.5" />
                Limpar ({aparelhosSelecionadosIds.length})
              </button>
            )}

            {/* Controle global de cópias */}
            <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/60 px-2.5 py-1">
              <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">Cópias:</span>
              <input
                type="number"
                min={1}
                max={99}
                value={copiasPadrao}
                onChange={(e) => setCopiasPadrao(Math.min(99, Math.max(1, Number(e.target.value) || 1)))}
                className="w-10 bg-transparent text-xs font-bold text-center outline-none"
                aria-label="Cópias padrão por item"
              />
              <button
                type="button"
                onClick={() => aplicarCopiasATodos(copiasPadrao)}
                disabled={aparelhosSelecionadosIds.length === 0}
                className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-blue-600/80 hover:bg-blue-500 text-white disabled:opacity-40"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>

        {/* Busca + toggle de filtros */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-10 pr-9 h-11 rounded-2xl bg-slate-900/60 border-white/15 text-sm"
              placeholder="Buscar por modelo, IMEI, código, cor ou capacidade..."
              value={filtros.busca}
              onChange={(e) => setFiltros((prev) => ({ ...prev, busca: e.target.value }))}
            />
            {filtros.busca && (
              <button
                type="button"
                onClick={() => setFiltros((prev) => ({ ...prev, busca: '' }))}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setFiltros((prev) => ({ ...prev, apenasSemEtiqueta: !prev.apenasSemEtiqueta }))
              }
              className={`h-11 px-3.5 rounded-2xl border text-xs font-bold transition-all whitespace-nowrap ${
                filtros.apenasSemEtiqueta
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-900/60 text-muted-foreground border-white/15 hover:bg-white/10'
              }`}
            >
              {filtros.apenasSemEtiqueta ? 'Só sem etiqueta ✓' : 'Só sem etiqueta'}
            </button>

            <button
              type="button"
              onClick={() => setMostrarFiltrosAvancados((v) => !v)}
              className={`h-11 px-3.5 rounded-2xl border text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap ${
                mostrarFiltrosAvancados || filtrosAtivosCount > 0
                  ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                  : 'bg-slate-900/60 text-muted-foreground border-white/15 hover:bg-white/10'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              Filtros
              {filtrosAtivosCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px]">
                  {filtrosAtivosCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Filtros avançados: Condição, Cofre, Categoria */}
        {mostrarFiltrosAvancados && (
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 rounded-2xl border border-white/10 bg-slate-950/50 p-3 items-end">
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">Condição</label>
              <select
                value={filtros.condicao}
                onChange={(e) =>
                  setFiltros((prev) => ({
                    ...prev,
                    condicao: e.target.value as FiltrosAparelhoEtiqueta['condicao'],
                  }))
                }
                className="w-full h-10 rounded-xl bg-slate-900/80 border border-white/15 px-3 text-xs font-semibold text-foreground"
              >
                <option value="todas">Todas as condições</option>
                <option value="novo">Novo / Lacrado</option>
                <option value="seminovo">Seminovo</option>
                <option value="usado">Usado</option>
                <option value="danificado">Danificado</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">Cofre</label>
              <select
                value={filtros.cofreId}
                onChange={(e) => setFiltros((prev) => ({ ...prev, cofreId: e.target.value }))}
                className="w-full h-10 rounded-xl bg-slate-900/80 border border-white/15 px-3 text-xs font-semibold text-foreground"
              >
                <option value="todos">Todos os cofres</option>
                {cofres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
                <option value={SEM_COFRE}>Sem cofre</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">Categoria</label>
              <select
                value={filtros.categoria}
                onChange={(e) =>
                  setFiltros((prev) => ({
                    ...prev,
                    categoria: e.target.value as FiltrosAparelhoEtiqueta['categoria'],
                  }))
                }
                className="w-full h-10 rounded-xl bg-slate-900/80 border border-white/15 px-3 text-xs font-semibold text-foreground"
              >
                <option value="todas">Todas as categorias</option>
                <option value="aparelho">Aparelhos</option>
                <option value="perfume">Perfumes</option>
                <option value="acessorio">Acessórios</option>
                <option value="outro">Outros</option>
              </select>
            </div>

            <div>
              <Button
                type="button"
                variant="outline"
                onClick={limparFiltros}
                className="w-full h-10 rounded-xl text-xs bg-white/5 border-white/15"
              >
                Limpar filtros
              </Button>
            </div>
          </div>
        )}

        {/* Grade de aparelhos com controle individual de cópias */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[30rem] overflow-y-auto pr-1">
          {aparelhosVisiveis.map((aparelho) => {
            const checked = aparelhosSelecionadosIds.includes(aparelho.id);
            const imeiTexto = extrairIdentificadorAparelho(aparelho);
            const imeiLimpo = imeiTexto.replace(/\D/g, '');
            const imeiFinal = imeiLimpo ? imeiLimpo.slice(-4) : '';
            const codigo = getAparelhoCodigo(aparelho);
            const bateria = extrairSaudeBateria(aparelho);
            const condicaoLabel = formatarCondicaoEtiqueta(aparelho.condicao);
            const countEtiqueta = etiquetasImpressas(aparelho);
            const copias = obterCopiasDoAparelho(aparelho.id, copiasPorId, copiasPadrao);
            const cofreAtualId = cofreDaUnidade(aparelho, cofres);
            const cofreLabel = cofres.length > 0 && cofreAtualId !== SEM_COFRE ? nomeDoCofre(cofres, aparelho.cofre_id) : '';
            const precoNum = Number(aparelho.preco || 0);

            return (
              <div
                key={aparelho.id}
                role="button"
                tabIndex={0}
                onClick={() => toggleAparelhoSelecionado(aparelho.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleAparelhoSelecionado(aparelho.id);
                  }
                }}
                className={`rounded-2xl border p-3 cursor-pointer transition-all select-none flex flex-col justify-between gap-2 ${
                  checked
                    ? 'border-blue-500 bg-blue-500/12 shadow-md shadow-blue-500/10'
                    : 'border-white/10 bg-slate-900/50 hover:bg-white/10'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      checked
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'border-white/25 bg-slate-950/60'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5" />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-sm leading-tight truncate">
                        {aparelho.marca} {aparelho.modelo}
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                        #{codigo}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      {(aparelho.capacidade || aparelho.tamanho_ml) && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/10 text-foreground">
                          {aparelho.capacidade || aparelho.tamanho_ml}
                        </span>
                      )}
                      {aparelho.cor && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/5 text-muted-foreground">
                          {aparelho.cor}
                        </span>
                      )}
                      {condicaoLabel && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/5 text-muted-foreground">
                          {condicaoLabel}
                        </span>
                      )}
                      {bateria && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300">
                          {bateria}
                        </span>
                      )}
                      {cofreLabel && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300">
                          {cofreLabel}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-muted-foreground">
                      <span className="font-mono truncate">
                        {imeiTexto ? `IMEI ${imeiFinal ? `••${imeiFinal}` : imeiTexto}` : 'Sem IMEI'}
                      </span>
                      {precoNum > 0 && (
                        <span className="font-bold text-foreground whitespace-nowrap">
                          {formatarMoedaBRL(precoNum)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Rodapé do card: status da etiqueta + contador individual de cópias */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  {countEtiqueta === 0 ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      Sem etiqueta
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Emitida {countEtiqueta}×
                    </span>
                  )}

                  <div
                    className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/70 p-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => alterarCopiasAparelho(aparelho.id, -1)}
                      disabled={copias <= 1}
                      className="w-6 h-6 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/10 disabled:opacity-30"
                      aria-label={`Diminuir cópias de ${aparelho.modelo}`}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center text-xs font-bold font-mono">{copias}</span>
                    <button
                      type="button"
                      onClick={() => alterarCopiasAparelho(aparelho.id, 1)}
                      className="w-6 h-6 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/10"
                      aria-label={`Aumentar cópias de ${aparelho.modelo}`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {!loading && aparelhosVisiveis.length === 0 && (
            <div className="col-span-full rounded-2xl border border-dashed border-white/15 bg-white/5 p-6 text-center space-y-2">
              <p className="text-sm text-muted-foreground">
                {filtros.apenasSemEtiqueta
                  ? 'Nenhum aparelho sem etiqueta encontrado com esses filtros.'
                  : 'Nenhum aparelho ativo encontrado com esses filtros.'}
              </p>
              {(filtros.busca || filtrosAtivosCount > 0) && (
                <Button type="button" variant="outline" size="sm" onClick={limparFiltros} className="rounded-xl">
                  Limpar busca e filtros
                </Button>
              )}
            </div>
          )}

          {loading && (
            <div className="col-span-full text-sm text-muted-foreground py-6 text-center">
              Carregando estoque da loja...
            </div>
          )}
        </div>
      </GlassCard>

      {/* Modal Criar / Editar Modelo Global */}
      {showEditor && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-50 p-4 sm:p-6 overflow-y-auto">
          <div className="bg-slate-900/95 border border-white/20 rounded-3xl max-w-2xl w-full p-5 sm:p-6 space-y-5 shadow-2xl relative my-auto animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <Tag className="w-5 h-5 text-blue-400" />
                  {modeloEmEdicao.id === 'novo' ? 'Novo Modelo Global' : 'Editar Modelo Global'}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Salve medidas personalizadas para compartilhar entre todas as lojas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="text-slate-400 hover:text-white p-2 rounded-full hover:bg-white/10 transition-colors"
                aria-label="Fechar modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Atalho: preencher a partir de um preset pronto */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase text-slate-400 mr-1">Base rápida:</span>
              {PRESETS_ETIQUETA.slice(0, 6).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setModeloEmEdicao((prev) => ({
                      ...preset,
                      id: prev.id,
                      nome: prev.id === 'novo' ? `${preset.nome} (Custom)` : prev.nome,
                    }))
                  }
                  className="text-[11px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-200 hover:bg-white/15"
                >
                  {preset.larguraPaginaMm}×{preset.alturaPaginaMm}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-300 block mb-1">Nome do Modelo</label>
                <input
                  className="input-glass w-full"
                  value={modeloEmEdicao.nome}
                  onChange={(e) => setModeloEmEdicao((prev) => ({ ...prev, nome: e.target.value }))}
                  placeholder="Ex: Térmica 50×30 Vitrine"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Colunas</label>
                <select
                  className="input-glass w-full"
                  value={modeloEmEdicao.colunas}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({ ...prev, colunas: Number(e.target.value) as 1 | 2 | 3 }))
                  }
                >
                  <option value={1}>1 coluna</option>
                  <option value={2}>2 colunas</option>
                  <option value={3}>3 colunas</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Largura Página (mm)</label>
                <input
                  type="number"
                  min={20}
                  max={320}
                  step={0.5}
                  className="input-glass w-full font-bold text-emerald-400"
                  value={modeloEmEdicao.larguraPaginaMm}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      larguraPaginaMm: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Altura Página (mm)</label>
                <input
                  type="number"
                  min={15}
                  max={450}
                  step={0.5}
                  className="input-glass w-full font-bold text-emerald-400"
                  value={modeloEmEdicao.alturaPaginaMm}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      alturaPaginaMm: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Margem (mm)</label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.5}
                  className="input-glass w-full font-bold"
                  value={modeloEmEdicao.margemMm}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      margemMm: Math.max(0, Number(e.target.value)),
                    }))
                  }
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Espaçamento (mm)</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  className="input-glass w-full font-bold"
                  value={modeloEmEdicao.espacamentoMm}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      espacamentoMm: Math.max(0, Number(e.target.value)),
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Alt. Etiqueta (mm)</label>
                <input
                  type="number"
                  min={12}
                  max={250}
                  step={0.5}
                  className="input-glass w-full font-bold"
                  value={modeloEmEdicao.alturaMinimaEtiquetaMm}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      alturaMinimaEtiquetaMm: Number(e.target.value),
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Fonte Título (px)</label>
                <input
                  type="number"
                  min={7}
                  max={24}
                  className="input-glass w-full font-bold"
                  value={modeloEmEdicao.fonteTituloPx}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      fonteTituloPx: Math.max(7, Number(e.target.value) || 10),
                    }))
                  }
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Fonte Texto (px)</label>
                <input
                  type="number"
                  min={6}
                  max={18}
                  className="input-glass w-full font-bold"
                  value={modeloEmEdicao.fonteTextoPx}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      fonteTextoPx: Math.max(6, Number(e.target.value) || 8),
                    }))
                  }
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Fonte Preço (px)</label>
                <input
                  type="number"
                  min={8}
                  max={28}
                  className="input-glass w-full font-bold"
                  value={modeloEmEdicao.fontePrecoPx}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({
                      ...prev,
                      fontePrecoPx: Math.max(8, Number(e.target.value) || 12),
                    }))
                  }
                />
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm font-medium">
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  className="rounded bg-slate-800 border-white/20"
                  checked={modeloEmEdicao.mostrarCapacidade}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({ ...prev, mostrarCapacidade: e.target.checked }))
                  }
                />
                Mostrar capacidade
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  className="rounded bg-slate-800 border-white/20"
                  checked={modeloEmEdicao.mostrarCondicao}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({ ...prev, mostrarCondicao: e.target.checked }))
                  }
                />
                Mostrar condição
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  className="rounded bg-slate-800 border-white/20"
                  checked={modeloEmEdicao.mostrarImei}
                  onChange={(e) =>
                    setModeloEmEdicao((prev) => ({ ...prev, mostrarImei: e.target.checked }))
                  }
                />
                Mostrar IMEI
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowEditor(false)}
                className="rounded-xl"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={salvarModelo}
                disabled={salvandoModelo}
                className="bg-blue-600 hover:bg-blue-700 font-bold rounded-xl shadow-lg shadow-blue-500/20"
              >
                {salvandoModelo ? 'Salvando...' : 'Salvar Modelo'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

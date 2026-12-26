export type OrigemAparelho = 'estoque' | 'fornecedor';

export type StatusEntrega =
  | 'aguardando_retirada'
  | 'retirado_fornecedor'
  | 'em_rota'
  | 'entregue'
  | 'cancelada';

export interface MotoboyTeste {
  id: string;
  nome: string;
  telefone: string;
  pin: string;
  veiculo: string;
  placa: string;
  taxaPadrao: number;
  chavePix: string;
}

export interface UpgradeMotoboyDados {
  modelo: string;
  capacidade: string;
  cor: string;
  imei: string;
  bateria: string;
  estado: string;
  observacoes: string;
  fotos: string[];
  enviadoParaFila: boolean;
}

export interface EventoEntrega {
  id: string;
  acao: string;
  autor: string;
  em: string;
}

export interface EntregaTeste {
  id: string;
  token: string;
  vendaNumero: string;
  clienteNome: string;
  clienteTelefone: string;
  enderecoEntrega: string;
  referenciaEntrega: string;
  aparelhoDescricao: string;
  valorVenda: number;
  origemAparelho: OrigemAparelho;
  imeiVenda: string;
  fornecedorNome: string;
  fornecedorEndereco: string;
  fornecedorTelefone: string;
  fotoRetirada: string | null;
  fotoComprovante: string | null;
  temUpgrade: boolean;
  upgradeDados: UpgradeMotoboyDados;
  motoboyId: string;
  valorCorrida: number;
  statusPagamentoCorrida: 'pendente' | 'pago';
  status: StatusEntrega;
  criadoEm: string;
  eventos: EventoEntrega[];
}

export const MOTOBOYS_INICIAIS: MotoboyTeste[] = [
  {
    id: 'moto-1',
    nome: 'Carlos Silva',
    telefone: '31999112233',
    pin: '1234',
    veiculo: 'Honda CG 160',
    placa: 'OPQ-4A21',
    taxaPadrao: 25,
    chavePix: '31999112233',
  },
  {
    id: 'moto-2',
    nome: 'Rafael Souza',
    telefone: '31988445566',
    pin: '4321',
    veiculo: 'Yamaha Factor',
    placa: 'RTV-9B10',
    taxaPadrao: 30,
    chavePix: 'rafael.pix@email.com',
  },
];

export const ENTREGAS_INICIAIS: EntregaTeste[] = [
  {
    id: 'ent-demo-1',
    token: 'pc-demo-9841',
    vendaNumero: '4821',
    clienteNome: 'Marcos Oliveira',
    clienteTelefone: '31991234567',
    enderecoEntrega: 'Av. Amazonas, 1450 - Centro, Betim/MG',
    referenciaEntrega: 'Portão preto, ao lado da farmácia',
    aparelhoDescricao: 'iPhone 15 Pro Max 256GB Titânio Natural',
    valorVenda: 5890,
    origemAparelho: 'fornecedor',
    imeiVenda: '',
    fornecedorNome: 'Fornecedor BH Imports',
    fornecedorEndereco: 'Rua São Paulo, 820 - Centro, BH/MG',
    fornecedorTelefone: '31997778899',
    fotoRetirada: null,
    fotoComprovante: null,
    temUpgrade: true,
    upgradeDados: {
      modelo: 'iPhone 13 Pro',
      capacidade: '128GB',
      cor: 'Grafite',
      imei: '',
      bateria: '',
      estado: 'Seminovo sem marcas',
      observacoes: '',
      fotos: [],
      enviadoParaFila: false,
    },
    motoboyId: 'moto-1',
    valorCorrida: 35,
    statusPagamentoCorrida: 'pendente',
    status: 'aguardando_retirada',
    criadoEm: '26/12 00:05',
    eventos: [
      { id: 'ev-1', acao: 'Venda lançada com entrega + fornecedor + upgrade', autor: 'Vendedor', em: '00:05' },
      { id: 'ev-2', acao: 'Notificação enviada no WhatsApp do motoboy e do cliente', autor: 'Sistema', em: '00:05' },
    ],
  },
  {
    id: 'ent-demo-2',
    token: 'pc-demo-7712',
    vendaNumero: '4819',
    clienteNome: 'Juliana Costa',
    clienteTelefone: '31994443322',
    enderecoEntrega: 'Rua do Rosário, 310 - Angola, Betim/MG',
    referenciaEntrega: 'Apto 202',
    aparelhoDescricao: 'iPhone 14 128GB Estelar',
    valorVenda: 3290,
    origemAparelho: 'estoque',
    imeiVenda: '358401928374655',
    fornecedorNome: '',
    fornecedorEndereco: '',
    fornecedorTelefone: '',
    fotoRetirada: null,
    fotoComprovante: null,
    temUpgrade: false,
    upgradeDados: {
      modelo: '',
      capacidade: '',
      cor: '',
      imei: '',
      bateria: '',
      estado: '',
      observacoes: '',
      fotos: [],
      enviadoParaFila: false,
    },
    motoboyId: 'moto-1',
    valorCorrida: 25,
    statusPagamentoCorrida: 'pago',
    status: 'entregue',
    criadoEm: '25/12 18:10',
    eventos: [
      { id: 'ev-3', acao: 'Venda lançada (aparelho do estoque)', autor: 'Vendedor', em: '18:10' },
      { id: 'ev-4', acao: 'Motoboy iniciou rota', autor: 'Carlos Silva', em: '18:18' },
      { id: 'ev-5', acao: 'Entrega concluída com comprovante', autor: 'Carlos Silva', em: '18:42' },
    ],
  },
];

export const ROTULO_STATUS: Record<StatusEntrega, { label: string; cls: string }> = {
  aguardando_retirada: { label: 'Aguardando retirada', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  retirado_fornecedor: { label: 'Retirado no fornecedor', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  em_rota: { label: 'Em rota', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  cancelada: { label: 'Cancelada', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

export function formatBRL(value: number): string {
  const fixed = Number.isFinite(value) ? value.toFixed(2) : '0.00';
  const [i, d] = fixed.split('.');
  return `R$ ${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

export function mapsUrl(endereco: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco || '')}`;
}

export function waUrl(telefone: string, mensagem: string): string {
  const dig = String(telefone || '').replace(/\D/g, '');
  const norm = dig.length <= 11 ? `55${dig}` : dig;
  return `https://wa.me/${norm}?text=${encodeURIComponent(mensagem)}`;
}

export function gerarMsgMotoboy(e: EntregaTeste, origin = 'https://app.phonecenter.tech'): string {
  const linhas = [
    `*NOVA ENTREGA — Venda #${e.vendaNumero}*`,
    `Aparelho: *${e.aparelhoDescricao}*`,
    '',
  ];
  if (e.origemAparelho === 'fornecedor') {
    linhas.push(`*1️⃣ PARADA 1 — RETIRAR NO FORNECEDOR*`);
    linhas.push(`${e.fornecedorNome || 'Fornecedor'}: ${e.fornecedorEndereco}`);
    linhas.push(`⚠️ Tirar foto e informar o IMEI na retirada.`);
    linhas.push('');
    linhas.push(`*2️⃣ PARADA 2 — ENTREGAR AO CLIENTE*`);
  } else {
    linhas.push(`*Aparelho do estoque* (IMEI: ${e.imeiVenda})`);
    linhas.push(`*DESTINO — CLIENTE*`);
  }
  linhas.push(`${e.clienteNome} (${e.clienteTelefone})`);
  linhas.push(`${e.enderecoEntrega}`);
  if (e.referenciaEntrega) linhas.push(`Ref.: ${e.referenciaEntrega}`);
  if (e.temUpgrade) {
    linhas.push('');
    linhas.push(`🔁 *ATENÇÃO:* Tem *Upgrade/Troca* para recolher (${e.upgradeDados.modelo || 'registrar na hora'}).`);
  }
  linhas.push('');
  linhas.push(`💰 *Sua corrida:* ${formatBRL(e.valorCorrida)}`);
  linhas.push(`🔗 *Seu link único:* ${origin}/entrega/${e.token}`);
  return linhas.join('\n');
}

export function gerarMsgCliente(e: EntregaTeste, origin = 'https://app.phonecenter.tech'): string {
  const primeiro = e.clienteNome.trim().split(' ')[0] || 'Cliente';
  return [
    `Olá ${primeiro}! Seu pedido *#${e.vendaNumero}* (${e.aparelhoDescricao}) saiu para entrega! 🛵`,
    '',
    `Para deixar tudo registrado no seu nome e CPF, finalize os dados da sua notinha no link abaixo. É só assim que a *garantia passa a valer de verdade a partir da data da compra*.`,
    `${origin}/recibo/${e.vendaNumero}`,
  ].join('\n');
}

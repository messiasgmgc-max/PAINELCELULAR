export type StoreOption = {
  id: string;
  nome: string;
  cidade: string;
  vendasHoje: number;
  qtdHoje: number;
  vendasSemana: number;
  qtdSemana: number;
  vendasMes: number;
  qtdMes: number;
  lucroMes: number;
  metaMes: number;
  comissaoMes: number;
};

export type PaymentMethod = 'pix' | 'cartao' | 'troca' | 'fiado' | 'dinheiro';

export type PendenciaVenda = 'sem_termo' | 'sem_comprovante' | 'sem_assinatura';

export type VendaItem = {
  id: string;
  cliente: string;
  valor: number;
  data: string;
  hora: string;
  vendedor: string;
  pagamentos: PaymentMethod[];
  tipo: 'Varejo' | 'Atacado' | 'Upgrade';
  origem: 'organico' | 'trafego_pago';
  status: 'Padrão' | 'Assinado' | 'Pendente';
  pendencias: PendenciaVenda[];
  modelo: string;
  anexos: number;
  zapEnviado: boolean;
  imei?: string;
  hoje?: boolean;
};

export type OrdemServicoItem = {
  id: string;
  cliente: string;
  aparelho: string;
  servico: string;
  valor: number;
  data: string;
  tecnico: string;
  status: 'Aprovado' | 'Em bancada' | 'Finalizado' | 'Aguardando peça';
  telefone: string;
};

export type ProdutoItem = {
  id: string;
  codigo: string;
  modelo: string;
  cor: string;
  capacidade: string;
  quantidade: number;
  precoVarejo: number;
  precoAtacado: number;
  custo: number;
  bateria: number | null;
  cofre: string | null;
  status: 'Disponível para venda' | 'Reservado' | 'Em upgrade';
  categoria: 'Seminovos' | 'Lacrados' | 'Atacado' | 'Peças';
  imei: string;
  lojaId: string;
};

export type TransferenciaHoje = {
  id: string;
  aparelho: string;
  de: string;
  para: string;
  hora: string;
};

export type MetaColaborador = {
  id: string;
  nome: string;
  vendido: number;
  meta: number;
};

export const STORES: StoreOption[] = [
  {
    id: 'lucas-031',
    nome: 'Lucas Imports 031',
    cidade: 'Betim / MG',
    vendasHoje: 19410,
    qtdHoje: 3,
    vendasSemana: 42450,
    qtdSemana: 14,
    vendasMes: 89320,
    qtdMes: 46,
    lucroMes: 18640,
    metaMes: 110000,
    comissaoMes: 2680,
  },
  {
    id: 'pc-centro',
    nome: 'Phone Center Centro',
    cidade: 'Contagem / MG',
    vendasHoje: 8290,
    qtdHoje: 2,
    vendasSemana: 29200,
    qtdSemana: 11,
    vendasMes: 64800,
    qtdMes: 34,
    lucroMes: 14120,
    metaMes: 85000,
    comissaoMes: 1940,
  },
  {
    id: 'todas',
    nome: 'Todas as Lojas',
    cidade: 'Consolidado (2 unidades)',
    vendasHoje: 27700,
    qtdHoje: 5,
    vendasSemana: 71650,
    qtdSemana: 25,
    vendasMes: 154120,
    qtdMes: 80,
    lucroMes: 32760,
    metaMes: 195000,
    comissaoMes: 4620,
  },
];

export const MOCK_TRANSFERENCIAS_HOJE: TransferenciaHoje[] = [
  { id: 't1', aparelho: 'iPhone 16 Pro Max 256GB · final 4811', de: 'Cofre Principal', para: 'Vitrine Loja', hora: '10:14' },
  { id: 't2', aparelho: 'iPhone 14 Pro Max 256GB · final 9144', de: 'Sem cofre', para: 'Cofre Seminovos', hora: '11:42' },
  { id: 't3', aparelho: 'iPhone 13 128GB · final 0101', de: 'Vitrine Loja', para: 'Cofre Principal', hora: '13:08' },
];

export const MOCK_METAS_EQUIPE: MetaColaborador[] = [
  { id: 'm1', nome: 'EDGARD', vendido: 44800, meta: 55000 },
  { id: 'm2', nome: 'IVAN', vendido: 28900, meta: 35000 },
  { id: 'm3', nome: 'LUCAS OLIVEIRA', vendido: 15620, meta: 20000 },
];

export const MOCK_VENDAS: VendaItem[] = [
  {
    id: '6955515',
    cliente: 'CLEONICE GUIMARAES ALVES',
    valor: 1320,
    data: '25/12/2026',
    hora: '13:20',
    vendedor: 'IVAN',
    pagamentos: ['cartao', 'pix'],
    tipo: 'Varejo',
    origem: 'organico',
    status: 'Assinado',
    pendencias: [],
    modelo: 'iPhone 11 64GB Preto',
    anexos: 2,
    zapEnviado: true,
    imei: '354920194820192',
    hoje: true,
  },
  {
    id: '6887517',
    cliente: 'JULLY DE ALMEIDA VALADARES',
    valor: 15200,
    data: '25/12/2026',
    hora: '11:48',
    vendedor: 'IVAN',
    pagamentos: ['cartao', 'troca'],
    tipo: 'Upgrade',
    origem: 'trafego_pago',
    status: 'Pendente',
    pendencias: ['sem_termo', 'sem_assinatura'],
    modelo: 'iPhone 16 Pro Max 256GB (c/ troca 14 Pro)',
    anexos: 1,
    zapEnviado: true,
    imei: '359104829104811',
    hoje: true,
  },
  {
    id: '6886381',
    cliente: 'LARISSA CRISTINA RIBEIRO DE SOUSA',
    valor: 2890,
    data: '25/12/2026',
    hora: '09:55',
    vendedor: 'IVAN',
    pagamentos: ['cartao'],
    tipo: 'Varejo',
    origem: 'organico',
    status: 'Pendente',
    pendencias: ['sem_comprovante'],
    modelo: 'iPhone 13 128GB Meia-Noite',
    anexos: 0,
    zapEnviado: false,
    imei: '351920194820101',
    hoje: true,
  },
  {
    id: '6887482',
    cliente: 'CENTRO DE FORMAÇÃO DE ATLETAS',
    valor: 7600,
    data: '23/12/2026',
    hora: '16:12',
    vendedor: 'EDGARD',
    pagamentos: ['pix', 'cartao', 'troca'],
    tipo: 'Atacado',
    origem: 'organico',
    status: 'Assinado',
    pendencias: [],
    modelo: 'Lote 3x iPhone 13 128GB',
    anexos: 3,
    zapEnviado: true,
  },
  {
    id: '6867885',
    cliente: 'Patrick Raydan Alves Lopes',
    valor: 7250,
    data: '20/12/2026',
    hora: '14:35',
    vendedor: 'EDGARD',
    pagamentos: ['pix', 'cartao'],
    tipo: 'Upgrade',
    origem: 'trafego_pago',
    status: 'Assinado',
    pendencias: [],
    modelo: 'iPhone 15 Pro 256GB Azul Titânio',
    anexos: 2,
    zapEnviado: true,
    imei: '358401928374655',
  },
  {
    id: '6815682',
    cliente: 'Guilherme Messias Gulart Carvalho',
    valor: 4190,
    data: '18/12/2026',
    hora: '18:02',
    vendedor: 'LUCAS OLIVEIRA',
    pagamentos: ['pix', 'fiado'],
    tipo: 'Atacado',
    origem: 'organico',
    status: 'Pendente',
    pendencias: ['sem_comprovante'],
    modelo: 'iPhone 14 Pro 128GB Roxo',
    anexos: 0,
    zapEnviado: false,
  },
];

export const MOCK_OS: OrdemServicoItem[] = [
  {
    id: '17697',
    cliente: 'EMANNUEL FERNANDES',
    aparelho: 'iPhone 14 Pro Max',
    servico: 'Troca de tela OLED original',
    valor: 1300,
    data: '25/12/2026',
    tecnico: 'TIAGO BRANDAO',
    status: 'Aprovado',
    telefone: '(31) 99123-4567',
  },
  {
    id: '17401',
    cliente: 'LUCAS DA SILVA BARCELOS',
    aparelho: 'iPhone 13 Pro',
    servico: 'Troca de bateria + vedação',
    valor: 899.9,
    data: '24/12/2026',
    tecnico: 'TIAGO BRANDAO',
    status: 'Finalizado',
    telefone: '(31) 99876-5432',
  },
  {
    id: '17712',
    cliente: 'CAMILA FERREIRA GOMES',
    aparelho: 'iPhone 12',
    servico: 'Reparo conector de carga + limpeza',
    valor: 340,
    data: '25/12/2026',
    tecnico: 'RAFAEL SOUZA',
    status: 'Em bancada',
    telefone: '(31) 98444-1122',
  },
  {
    id: '17720',
    cliente: 'MARCELO COSTA LIMA',
    aparelho: 'iPhone 15 Pro',
    servico: 'Tampa traseira vidro + Face ID',
    valor: 980,
    data: '23/12/2026',
    tecnico: 'TIAGO BRANDAO',
    status: 'Aguardando peça',
    telefone: '(31) 99221-8899',
  },
];

export const MOCK_PRODUTOS: ProdutoItem[] = [
  {
    id: 'p1',
    codigo: '12720811',
    modelo: 'IPHONE 16 PRO MAX',
    cor: 'PRETO',
    capacidade: '256GB',
    quantidade: 1,
    precoVarejo: 7290,
    precoAtacado: 6850,
    custo: 6150,
    bateria: 92,
    cofre: 'Vitrine Loja',
    status: 'Disponível para venda',
    categoria: 'Seminovos',
    imei: '359104829104811',
    lojaId: 'lucas-031',
  },
  {
    id: 'p2',
    codigo: '12720810',
    modelo: 'IPHONE 16 PRO',
    cor: 'PRETO',
    capacidade: '128GB',
    quantidade: 1,
    precoVarejo: 6190,
    precoAtacado: 5800,
    custo: 5250,
    bateria: 89,
    cofre: 'Cofre Principal',
    status: 'Disponível para venda',
    categoria: 'Seminovos',
    imei: '354829103948122',
    lojaId: 'lucas-031',
  },
  {
    id: 'p3',
    codigo: '12720809',
    modelo: 'IPHONE 15 PRO MAX',
    cor: 'AZUL',
    capacidade: '256GB',
    quantidade: 1,
    precoVarejo: 5490,
    precoAtacado: 5100,
    custo: 4600,
    bateria: 78,
    cofre: null,
    status: 'Reservado',
    categoria: 'Seminovos',
    imei: '357819203948133',
    lojaId: 'pc-centro',
  },
  {
    id: 'p4',
    codigo: '12720808',
    modelo: 'IPHONE 14 PRO MAX',
    cor: 'ROXO',
    capacidade: '256GB',
    quantidade: 2,
    precoVarejo: 4490,
    precoAtacado: 4100,
    custo: 3750,
    bateria: 79,
    cofre: 'Cofre Seminovos',
    status: 'Disponível para venda',
    categoria: 'Atacado',
    imei: '356718293049144',
    lojaId: 'lucas-031',
  },
  {
    id: 'p5',
    codigo: '12720807',
    modelo: 'IPHONE 12 PRO MAX',
    cor: 'DOURADO',
    capacidade: '128GB',
    quantidade: 1,
    precoVarejo: 2890,
    precoAtacado: 2590,
    custo: 2200,
    bateria: 74,
    cofre: null,
    status: 'Em upgrade',
    categoria: 'Seminovos',
    imei: '352910394857155',
    lojaId: 'pc-centro',
  },
  {
    id: 'p6',
    codigo: '12720806',
    modelo: 'IPHONE 15 LACRADO',
    cor: 'PRETO',
    capacidade: '128GB',
    quantidade: 3,
    precoVarejo: 4690,
    precoAtacado: 4380,
    custo: 4050,
    bateria: 100,
    cofre: 'Cofre Lacrados',
    status: 'Disponível para venda',
    categoria: 'Lacrados',
    imei: '359988776655441',
    lojaId: 'lucas-031',
  },
];

export const ROTULO_PENDENCIA: Record<PendenciaVenda, string> = {
  sem_termo: 'Sem foto do termo',
  sem_comprovante: 'Sem comprovante',
  sem_assinatura: 'Sem assinatura',
};

export function formatNumberBR(value: number): string {
  const fixed = Number.isFinite(value) ? value.toFixed(2) : '0.00';
  const [intPart, decPart] = fixed.split('.');
  const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${withDots},${decPart}`;
}

export function formatBRL(value: number, hidden = false): string {
  if (hidden) return 'R$ •••••';
  return `R$ ${formatNumberBR(value)}`;
}

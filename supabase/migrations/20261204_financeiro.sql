-- ====================================================================
-- MÓDULO FINANCEIRO
--
-- Até aqui o painel sabia o lucro de cada venda, mas não o lucro da LOJA:
-- aluguel, salário, anúncio e fornecedor não existiam no sistema. Este
-- módulo acrescenta:
--   * financeiro_lancamentos  — contas a pagar e a receber (com recorrência
--     mensal), que alimentam o DRE e o fluxo de caixa projetado;
--   * caixa_sessoes / caixa_movimentos — abertura e fechamento do caixa do
--     balcão, com sangria, suprimento e conferência do dinheiro contado;
--   * financeiro_comissoes_regras — percentual de comissão por vendedor.
--
-- Regras testadas: src/lib/financeiro/regras.ts.
-- Isolamento: mesma regra das demais tabelas (20260911_rls_por_loja_etapa1).
-- ====================================================================

create extension if not exists pgcrypto;

-- --------------------------------------------------------------------
-- Contas a pagar e a receber
-- --------------------------------------------------------------------
create table if not exists public.financeiro_lancamentos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  tipo text not null check (tipo in ('pagar', 'receber')),
  descricao text not null default '',
  categoria text not null default 'Outros',
  pessoa text not null default '',
  valor numeric(12,2) not null check (valor >= 0),
  vencimento date not null,
  pago_em date,
  valor_pago numeric(12,2),
  forma_pagamento text,
  recorrencia text not null default 'nenhuma' check (recorrencia in ('nenhuma', 'mensal')),
  recorrencia_grupo uuid,
  observacao text not null default '',
  criado_por text,
  created_at timestamptz not null default now(),
  ativo boolean not null default true
);

create index if not exists idx_financeiro_lancamentos_loja_vencimento
  on public.financeiro_lancamentos (loja_id, vencimento);
create index if not exists idx_financeiro_lancamentos_loja_pago_em
  on public.financeiro_lancamentos (loja_id, pago_em);

-- --------------------------------------------------------------------
-- Caixa do balcão
-- --------------------------------------------------------------------
create table if not exists public.caixa_sessoes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  aberto_em timestamptz not null default now(),
  aberto_por text,
  valor_abertura numeric(12,2) not null default 0 check (valor_abertura >= 0),
  fechado_em timestamptz,
  fechado_por text,
  valor_esperado numeric(12,2),
  valor_contado numeric(12,2),
  diferenca numeric(12,2),
  observacao text not null default ''
);

-- Só um caixa aberto por loja.
create unique index if not exists uq_caixa_sessoes_aberta_por_loja
  on public.caixa_sessoes (loja_id) where fechado_em is null;
create index if not exists idx_caixa_sessoes_loja_aberto_em
  on public.caixa_sessoes (loja_id, aberto_em desc);

create table if not exists public.caixa_movimentos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  sessao_id uuid not null references public.caixa_sessoes (id) on delete cascade,
  tipo text not null check (tipo in ('sangria', 'suprimento')),
  valor numeric(12,2) not null check (valor > 0),
  motivo text not null default '',
  criado_por text,
  created_at timestamptz not null default now()
);

create index if not exists idx_caixa_movimentos_sessao on public.caixa_movimentos (sessao_id);

-- --------------------------------------------------------------------
-- Comissão por vendedor
-- --------------------------------------------------------------------
create table if not exists public.financeiro_comissoes_regras (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  vendedor text not null,
  percentual numeric(6,2) not null default 0 check (percentual >= 0 and percentual <= 100),
  base text not null default 'faturamento' check (base in ('faturamento', 'lucro')),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_financeiro_comissoes_regras_vendedor
  on public.financeiro_comissoes_regras (loja_id, lower(btrim(vendedor)));

-- --------------------------------------------------------------------
-- RLS: cada loja só enxerga o próprio financeiro.
-- --------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'financeiro_lancamentos', 'caixa_sessoes', 'caixa_movimentos', 'financeiro_comissoes_regras'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Isolamento por loja" on public.%I', t);
    execute format(
      'create policy "Isolamento por loja" on public.%I for all to authenticated
         using (loja_id = public.get_user_loja_id() or public.eh_super_admin())
         with check (loja_id = public.get_user_loja_id() or public.eh_super_admin())',
      t
    );
  end loop;
end $$;

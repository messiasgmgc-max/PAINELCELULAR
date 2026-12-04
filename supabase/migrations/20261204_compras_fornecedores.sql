-- ====================================================================
-- COMPRAS E FORNECEDORES
--
-- Rodar DEPOIS de 20261204_financeiro.sql (usa financeiro_lancamentos).
--
-- Uma compra registrada no painel faz três coisas de uma vez:
--   * dá entrada dos itens no estoque (aparelhos por IMEI, acessórios por
--     quantidade e peças), com o custo já rateado do frete;
--   * lança as parcelas em Contas a pagar (financeiro_lancamentos.compra_id);
--   * guarda o histórico por fornecedor.
--
-- Parcela de compra é ESTOQUE, não despesa: o custo entra no DRE quando o
-- produto é vendido. Por isso o DRE ignora lançamentos com compra_id.
-- Regras testadas: src/lib/compras/regras.ts.
-- ====================================================================

create extension if not exists pgcrypto;

create table if not exists public.fornecedores (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  nome text not null,
  documento text not null default '',
  telefone text not null default '',
  email text not null default '',
  observacao text not null default '',
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_fornecedores_loja_nome on public.fornecedores (loja_id, nome);

create table if not exists public.compras (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  fornecedor_id uuid references public.fornecedores (id) on delete set null,
  fornecedor_nome text not null default '',
  numero_nota text not null default '',
  data_compra date not null,
  itens jsonb not null default '[]'::jsonb,
  valor_produtos numeric(12,2) not null default 0,
  frete numeric(12,2) not null default 0,
  desconto numeric(12,2) not null default 0,
  valor_total numeric(12,2) not null default 0,
  parcelas integer not null default 1 check (parcelas >= 1),
  status text not null default 'recebida' check (status in ('recebida', 'cancelada')),
  -- Lote das entradas em movimentacoes_estoque (permite achar o que a compra criou).
  lote_id uuid,
  observacao text not null default '',
  criado_por text,
  created_at timestamptz not null default now()
);

create index if not exists idx_compras_loja_data on public.compras (loja_id, data_compra desc);
create index if not exists idx_compras_fornecedor on public.compras (fornecedor_id);

alter table public.financeiro_lancamentos
  add column if not exists compra_id uuid references public.compras (id) on delete set null;

create index if not exists idx_financeiro_lancamentos_compra
  on public.financeiro_lancamentos (compra_id) where compra_id is not null;

do $$
declare
  t text;
begin
  foreach t in array array['fornecedores', 'compras']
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

-- ====================================================================
-- CREDIÁRIO PRÓPRIO (CARNÊ)
--
-- Venda parcelada pela própria loja: um contrato por cliente/venda e uma
-- linha por parcela, com baixa, multa e juros de atraso e cobrança pelo
-- WhatsApp (manual pelo painel ou automática pela rota de cron).
--
-- A receita já entrou no DRE na data da venda; a parcela do crediário é
-- recebimento (fluxo de caixa), não uma nova receita.
-- Regras testadas: src/lib/crediario/regras.ts.
-- ====================================================================

create extension if not exists pgcrypto;

create table if not exists public.crediario_contratos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  venda_id text,
  cliente_id text,
  cliente_nome text not null,
  cliente_telefone text not null default '',
  cliente_documento text not null default '',
  descricao text not null default '',
  valor_financiado numeric(12,2) not null check (valor_financiado > 0),
  entrada numeric(12,2) not null default 0 check (entrada >= 0),
  taxa_mensal numeric(6,2) not null default 0 check (taxa_mensal >= 0 and taxa_mensal <= 30),
  parcelas integer not null check (parcelas between 1 and 48),
  valor_total numeric(12,2) not null default 0,
  multa_atraso numeric(5,2) not null default 2 check (multa_atraso >= 0 and multa_atraso <= 2),
  juros_atraso_mensal numeric(5,2) not null default 1 check (juros_atraso_mensal >= 0 and juros_atraso_mensal <= 1),
  cobranca_automatica boolean not null default true,
  status text not null default 'ativo' check (status in ('ativo', 'quitado', 'cancelado')),
  observacao text not null default '',
  criado_por text,
  created_at timestamptz not null default now()
);

create index if not exists idx_crediario_contratos_loja on public.crediario_contratos (loja_id, created_at desc);

create table if not exists public.crediario_parcelas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  contrato_id uuid not null references public.crediario_contratos (id) on delete cascade,
  numero integer not null,
  valor numeric(12,2) not null check (valor > 0),
  vencimento date not null,
  pago_em date,
  valor_pago numeric(12,2),
  forma_pagamento text,
  ultima_cobranca_em date,
  cobrancas integer not null default 0,
  ativo boolean not null default true,
  unique (contrato_id, numero)
);

create index if not exists idx_crediario_parcelas_loja_vencimento on public.crediario_parcelas (loja_id, vencimento);
create index if not exists idx_crediario_parcelas_abertas on public.crediario_parcelas (vencimento) where pago_em is null and ativo;

do $$
declare
  t text;
begin
  foreach t in array array['crediario_contratos', 'crediario_parcelas']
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

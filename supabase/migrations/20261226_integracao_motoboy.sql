-- ====================================================================
-- INTEGRAÇÃO VENDAS (MINHA ÁREA) × MOTOBOY
--
-- Idempotente. NÃO adiciona colunas obrigatórias em public.vendas
-- (preserva 100% da RPC registrar_venda_atomica).
--
-- Aplicar no Supabase antes de usar em produção.
-- ====================================================================

begin;

-- 1. Garante colunas necessárias na tabela public.motoboys
create table if not exists public.motoboys (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid,
  nome text not null,
  telefone text,
  veiculo text default 'Moto',
  placa text default '',
  chave_pix text default '',
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.motoboys
  add column if not exists pin_hash text;

create index if not exists idx_motoboys_loja_ativo
  on public.motoboys (loja_id, ativo);

-- 2. Tabela dedicada de entregas de vendas
create table if not exists public.entregas_motoboy (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  venda_id uuid not null references public.vendas(id) on delete cascade,
  motoboy_id uuid references public.motoboys(id) on delete set null,
  token text unique not null,
  origem_aparelho text not null default 'estoque'
    check (origem_aparelho in ('estoque', 'fornecedor')),
  fornecedor_nome text,
  fornecedor_endereco text,
  fornecedor_telefone text,
  cliente_nome text,
  cliente_telefone text,
  endereco_entrega text not null,
  referencia_entrega text,
  maps_url text,
  aparelho_descricao text,
  imei_venda_confirmado text,
  valor_corrida numeric(10,2) not null default 0,
  status_pagamento_corrida text not null default 'pendente'
    check (status_pagamento_corrida in ('pendente', 'pago')),
  pago_em timestamptz,
  status text not null default 'aguardando_retirada'
    check (status in ('aguardando_retirada', 'retirado_fornecedor', 'em_rota', 'entregue', 'cancelada')),
  tem_upgrade boolean not null default false,
  upgrade_dados jsonb,
  upgrade_fila_id uuid,
  fotos jsonb not null default '[]'::jsonb,
  eventos jsonb not null default '[]'::jsonb,
  criado_por_id uuid,
  criado_por_nome text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  em_rota_em timestamptz,
  entregue_em timestamptz
);

create index if not exists idx_entregas_motoboy_loja_status
  on public.entregas_motoboy (loja_id, status, created_at desc);
create index if not exists idx_entregas_motoboy_motoboy
  on public.entregas_motoboy (motoboy_id, created_at desc);
create index if not exists idx_entregas_motoboy_venda
  on public.entregas_motoboy (venda_id);

alter table public.entregas_motoboy enable row level security;
revoke all on public.entregas_motoboy from public, anon, authenticated;
grant select, insert, update on public.entregas_motoboy to service_role;
grant select on public.entregas_motoboy to authenticated;

drop policy if exists "Entregas da propria loja" on public.entregas_motoboy;
create policy "Entregas da propria loja" on public.entregas_motoboy
  for select to authenticated
  using (loja_id = public.get_user_loja_id() or public.eh_super_admin());

-- 3. Sessões do portal do motoboy (login rápido por telefone + PIN 4 dígitos)
create table if not exists public.motoboy_sessoes (
  token text primary key,
  motoboy_id uuid not null references public.motoboys(id) on delete cascade,
  loja_id uuid not null,
  expira_em timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_motoboy_sessoes_expira
  on public.motoboy_sessoes (expira_em);

alter table public.motoboy_sessoes enable row level security;
revoke all on public.motoboy_sessoes from public, anon, authenticated;
grant select, insert, delete on public.motoboy_sessoes to service_role;

commit;

create table public.whatsapp_atendimento_config (
  loja_id uuid primary key references public.lojas(id) on delete cascade,
  ativo boolean not null default false
);
create table public.whatsapp_atendimento_conversas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  contato_hash text not null,
  final_telefone text not null,
  venda_id uuid not null references public.vendas(id) on delete cascade,
  pausa boolean not null default false,
  turnos jsonb not null default '[]'::jsonb,
  aberto_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (loja_id, contato_hash)
);
alter table public.whatsapp_atendimento_config enable row level security;
alter table public.whatsapp_atendimento_conversas enable row level security;
revoke all on public.whatsapp_atendimento_config, public.whatsapp_atendimento_conversas from public, anon, authenticated;
grant select, insert, update on public.whatsapp_atendimento_config, public.whatsapp_atendimento_conversas to service_role;
create index whatsapp_atendimento_recentes on public.whatsapp_atendimento_conversas (loja_id, atualizado_em desc);

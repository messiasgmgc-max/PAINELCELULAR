create table public.whatsapp_n8n_acoes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  fluxo text not null check (fluxo in ('pos-venda', 'estoque')),
  resultado text not null check (resultado in ('enviado','silenciado','humano','falha_n8n','falha_envio','sem_envio')),
  criado_em timestamptz not null default now()
);
alter table public.whatsapp_n8n_acoes enable row level security;
revoke all on public.whatsapp_n8n_acoes from public, anon, authenticated;
grant select,insert,delete on public.whatsapp_n8n_acoes to service_role;
create index whatsapp_n8n_acoes_loja_data on public.whatsapp_n8n_acoes(loja_id, criado_em desc);

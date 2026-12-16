-- Vínculo explícito. Um grupo jamais pertence a duas lojas, mesmo em bots diferentes.
create table public.whatsapp_grupos_loja (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  finalidade text not null check (finalidade in ('estoque','vendas','entradas','atacado')),
  instancia text not null check (length(trim(instancia)) > 0),
  jid text not null unique check (jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$'),
  nome text not null,
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now(),
  primary key (loja_id, finalidade)
);
alter table public.whatsapp_grupos_loja enable row level security;
revoke all on public.whatsapp_grupos_loja from public, anon, authenticated;
grant select,insert,update,delete on public.whatsapp_grupos_loja to service_role;

-- Histórico de configuração sem conteúdo das mensagens.
create table public.whatsapp_grupos_historico (
 id bigint generated always as identity primary key,
 loja_id uuid not null, finalidade text not null, instancia text not null, jid text not null,
 acao text not null, usuario_id uuid not null, em timestamptz not null default now()
);
alter table public.whatsapp_grupos_historico enable row level security;
revoke all on public.whatsapp_grupos_historico from public, anon, authenticated;
grant select on public.whatsapp_grupos_historico to service_role;
create function public.auditar_grupo_loja() returns trigger language plpgsql
 security definer set search_path='' as $$
begin
 insert into public.whatsapp_grupos_historico(loja_id,finalidade,instancia,jid,acao,usuario_id)
 values(new.loja_id,new.finalidade,new.instancia,new.jid,
 case when tg_op='INSERT' then 'vinculado' else 'desvinculado' end,new.atualizado_por);
 return new;
end $$;
revoke all on function public.auditar_grupo_loja() from public, anon, authenticated;
create trigger historico_grupo after insert or update on public.whatsapp_grupos_loja
 for each row execute function public.auditar_grupo_loja();

create function public.desvincular_grupo(p_loja uuid, p_canal text, p_jid text, p_usuario uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.whatsapp_grupos_loja set atualizado_por=p_usuario, atualizado_em=now()
 where loja_id=p_loja and finalidade=p_canal and jid=p_jid;
 if not found then return false; end if;
 delete from public.whatsapp_grupos_loja where loja_id=p_loja and finalidade=p_canal and jid=p_jid;
 return found;
end $$;
revoke all on function public.desvincular_grupo(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.desvincular_grupo(uuid,text,text,uuid) to service_role;

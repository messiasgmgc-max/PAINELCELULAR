-- Identidade de WhatsApp separada do usuário web. Não atribuir comandos a outro login.
create table public.whatsapp_autores_config (
 id uuid primary key default gen_random_uuid(),
 loja_id uuid not null references public.lojas(id) on delete cascade,
 telefone text not null, unique(loja_id,telefone)
);
alter table public.whatsapp_autores_config enable row level security;
revoke all on public.whatsapp_autores_config from public,anon,authenticated;
grant select,insert,update on public.whatsapp_autores_config to service_role;

create function public.configurar_grupo_bot(p_instancia text,p_grupo text,p_fone text,
 p_canal text,p_nome text,p_msg text)
returns text language plpgsql security invoker set search_path='' as $$
declare
 candidatos uuid[];
 loja uuid;
 autor uuid;
 atual public.whatsapp_grupos_loja%rowtype;
 numeros text[];
begin
 if p_fone !~ '^[1-9][0-9]{9,14}$' or p_grupo !~ '^[0-9]+(-[0-9]+)?@g[.]us$'
 or p_canal not in ('vendas','estoque','entradas','atacado','off')
 or nullif(trim(p_msg),'') is null then return 'negado'; end if;
 numeros := array[p_fone];
 if p_fone ~ '^55[0-9]{10,11}$' then numeros := array_append(numeros,substr(p_fone,3)); end if;
 select array_agg(distinct l.id) into candidatos from public.lojas l
 join public.whatsapp_sessions s on s.session_name=p_instancia and s.status='connected'
 where (p_instancia not like 'loja-%' or (s.loja_id=l.id and p_instancia='loja-'||l.id::text))
 and (p_canal='off' or (l.ativo and l.plano_status in ('ativo','vitalicio')))
 and (coalesce(p_nome,'')='' or lower(trim(l.nome))=lower(trim(p_nome)))
 and (exists (select 1 from public.whatsapp_permissoes w where w.loja_id=l.id
      and w.ativo and w.papel='owner' and regexp_replace(w.telefone,'[^0-9]','','g')=any(numeros))
  or (regexp_replace(l.dono_whatsapp,'[^0-9]','','g')=any(numeros)
      and not exists (select 1 from public.whatsapp_permissoes w where w.loja_id=l.id
      and regexp_replace(w.telefone,'[^0-9]','','g')=any(numeros))));
 if candidatos is null then return 'negado'; end if;
 if cardinality(candidatos)>1 then return 'ambiguo'; end if;
 loja := candidatos[1];
 insert into public.whatsapp_mensagens_processadas(message_id,loja_id,remote_jid)
 values('config:'||p_grupo||':'||p_msg,loja,p_grupo) on conflict do nothing;
 if not found then return 'repetido'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_grupo,0));
 select * into atual from public.whatsapp_grupos_loja where jid=p_grupo for update;
 if found and (atual.loja_id<>loja or atual.instancia<>p_instancia) then return 'negado'; end if;
 if atual.finalidade=p_canal then return 'ok'; end if;
 if p_canal='off' and atual.jid is null then return 'livre'; end if;
 insert into public.whatsapp_autores_config(loja_id,telefone) values(loja,p_fone)
 on conflict(loja_id,telefone) do update set telefone=excluded.telefone returning id into autor;
 begin
   if atual.jid is not null then
     perform public.desvincular_grupo(loja,atual.finalidade,p_grupo,autor);
   end if;
   if p_canal<>'off' then
     insert into public.whatsapp_grupos_loja(loja_id,finalidade,instancia,jid,nome,atualizado_por)
     values(loja,p_canal,p_instancia,p_grupo,'WhatsApp · '||p_canal||' · '||right(split_part(p_grupo,'@',1),5),autor);
   end if;
 exception when unique_violation then return 'ocupado';
 end;
 return 'ok';
end $$;
revoke all on function public.configurar_grupo_bot(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.configurar_grupo_bot(text,text,text,text,text,text) to service_role;

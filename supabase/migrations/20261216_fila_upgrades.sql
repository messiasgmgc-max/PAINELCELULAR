-- Aplicar antes de publicar a nova interface. Não altera vendas anteriores.
begin;
create table public.fila_upgrades (
 id uuid primary key default gen_random_uuid(),
 loja_id uuid not null, venda_id uuid not null, posicao int not null default 1, unique(venda_id,posicao), avaliacao_id uuid,
 dados jsonb not null check(jsonb_typeof(dados)='object'),
 estado text not null default 'pendente' check(estado in ('pendente','aprovado','devolvido','excluido','saiu')),
 aparelho_id uuid, criado_em timestamptz not null default now(),
 versao integer not null default 1, historico jsonb not null default '[]'
);
create index fila_upgrades_loja on public.fila_upgrades(loja_id,estado,criado_em);
alter table public.fila_upgrades enable row level security;
revoke all on public.fila_upgrades from public, anon, authenticated;
grant select,update,insert on public.fila_upgrades to service_role;
grant insert(id,loja_id,venda_id,posicao,avaliacao_id,dados,historico) on public.fila_upgrades to authenticated;
create policy registrar_upgrade on public.fila_upgrades for insert to authenticated
 with check ((loja_id=public.get_user_loja_id() or public.eh_super_admin())
 and jsonb_typeof(historico)='array' and jsonb_array_length(historico)=1
 and historico->0->>'acao'='recebido' and historico->0->'dados'=dados
 and historico->0->>'usuario_id'=auth.uid()::text
 and exists(select from public.vendas v where v.id=fila_upgrades.venda_id and v.loja_id=fila_upgrades.loja_id));

-- Preserva as demais regras da RPC instalada, inclusive baixa por quantidade.
do $migration$
declare
 fonte text := pg_get_functiondef('public.registrar_venda_atomica(jsonb,uuid[],uuid,uuid[],jsonb,jsonb,uuid,text,uuid,text,text)'::regprocedure);
 inicio int; fim int;
begin
 inicio := strpos(fonte,'    INSERT INTO public.aparelhos');
 fim := strpos(fonte,'  IF p_avaliacao_id IS NOT NULL THEN');
 if inicio=0 or fim<=inicio or strpos(fonte,'WHERE t.id = v_trade_in_id;')=0
    or strpos(fonte,'''trade_in_id'', v_trade_in_id')=0 then
   raise exception 'Versão inesperada de registrar_venda_atomica. Migração cancelada.';
 end if;
 fonte := left(fonte,inicio-1) || $fila$
    IF p_venda_id IS NOT NULL THEN
      RAISE EXCEPTION 'Não é possível adicionar outra troca ao editar a venda';
    END IF;
    v_trade_in_id := gen_random_uuid();
    INSERT INTO public.fila_upgrades(id,loja_id,venda_id,posicao,avaliacao_id,dados,historico)
    SELECT case when n=1 then v_trade_in_id else gen_random_uuid() end,
      v_loja,v_venda.id,n,case when n=1 then p_avaliacao_id end,ap,
      jsonb_build_array(jsonb_build_object('acao','recebido','em',now(),'usuario_id',coalesce(auth.uid(),p_usuario_id),
        'nome',p_usuario_nome,'dados',ap))
    FROM jsonb_array_elements(jsonb_build_array(v_trade_in - 'adicionais') ||
      coalesce(v_trade_in->'adicionais','[]'::jsonb)) with ordinality as itens(ap,n);
  END IF;

$fila$ || substr(fonte,fim);
 fonte := replace(fonte,'aparelho_id_gerado = coalesce(v_trade_in_id, aparelho_id_gerado)','aparelho_id_gerado = aparelho_id_gerado');
 if strpos(fonte,'coalesce(v_trade_in_id')>0 then raise exception 'Confira a avaliação do upgrade'; end if;
 execute replace(fonte,'''trade_in_id'', v_trade_in_id','''trade_in_id'', null, ''upgrade_pendente_id'', v_trade_in_id');
end $migration$;

-- A API valida a gestão da loja. Bloqueio e versão evitam dupla aprovação ou edição perdida.
create function public.conferir_upgrade(p_loja uuid,p_id uuid,p_versao int,p_acao text,p_dados jsonb,p_motivo text,p_usuario uuid,p_nome text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare
 f public.fila_upgrades;
 d jsonb;
 novo uuid;
 estado_venda text;
begin
 select * into f from public.fila_upgrades where loja_id=p_loja and id=p_id for update;
 if not found or f.estado<>'pendente' or f.versao is distinct from p_versao then
   raise exception 'Registro alterado ou encerrado. Atualize a fila.';
 end if;
 if p_acao is null or p_acao not in ('editar','aprovado','devolvido','excluido','saiu') then raise exception 'Ação inválida'; end if;
 if p_acao in ('devolvido','excluido','saiu') and nullif(trim(p_motivo),'') is null then raise exception 'Informe o motivo'; end if;
 select coalesce(jsonb_object_agg(key,value),'{}') into d
 from jsonb_each(case when p_acao in ('editar','aprovado') then f.dados || p_dados else f.dados end)
 where key in ('marca','modelo','capacidade','cor','imei','saude_bateria','condicao','custo','preco','precoAtacado','preco_atacado','observacoes')
 and value not in ('null'::jsonb,'""'::jsonb);
 if p_acao in ('editar','aprovado') then
   if coalesce(trim(d->>'modelo'),'')='' or coalesce(d->>'condicao','') not in ('novo','seminovo') then raise exception 'Confira modelo e condição'; end if;
   if d ? 'saude_bateria' and d->>'saude_bateria' !~ '^([1-9][0-9]?|100)%$' then raise exception 'Bateria inválida'; end if;
   if least((d->>'custo')::numeric,(d->>'preco')::numeric,(d->>'precoAtacado')::numeric)<0 then raise exception 'Valor negativo'; end if;
   d := d || jsonb_build_object('preco_atacado',coalesce(d->'precoAtacado','0'::jsonb));
 end if;
 if p_acao='aprovado' then
   select status into estado_venda from public.vendas where id=f.venda_id and loja_id=p_loja for update;
   if not found or coalesce(estado_venda,'') ~* '^(cancel|devol|estorn)' then raise exception 'Venda ausente ou cancelada'; end if;
   if coalesce(d->>'imei','') !~ '^[0-9]{15}$' then raise exception 'Confira os 15 dígitos do IMEI'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_loja::text || (d->>'imei'),0));
   if exists(select from public.aparelhos where loja_id=p_loja and ativo is not false and regexp_replace(imei::text,'[^0-9]','','g')=d->>'imei') then
     raise exception 'IMEI já está no estoque';
   end if;
   novo := gen_random_uuid();
   insert into public.aparelhos select (jsonb_populate_record(null::public.aparelhos,
     jsonb_build_object('preco',0,'custo',0,'precoAtacado',0,'preco_atacado',0) || d ||
     jsonb_build_object('id',novo,'loja_id',p_loja,'dataCadastro',now(),'categoria','aparelho','quantidade',1,
       'etiquetas_impressas',0,'custo_manutencao',0,'updated_at',now(),'ativo',true,'status','disponivel'))).*;
   insert into public.movimentacoes_estoque(loja_id,aparelho_id,tipo,origem,lote_id,usuario_id,usuario_nome,valor_novo,observacao)
   values(p_loja,novo,'entrada','venda',f.id,p_usuario,p_nome,d || '{"ativo":true,"status":"disponivel"}','Upgrade conferido da venda '||f.venda_id);
   update public.avaliacoes_upgrade set aparelho_id_gerado=novo where id=f.avaliacao_id and loja_id=p_loja and venda_id=f.venda_id;
 end if;
 update public.fila_upgrades set estado=case when p_acao='editar' then 'pendente' else p_acao end,
   dados=d,versao=versao+1,aparelho_id=novo,
   historico=historico || jsonb_build_array(jsonb_build_object('acao',p_acao,'em',now(),'usuario_id',p_usuario,
    'nome',p_nome,'motivo',p_motivo,'dados',d,'aparelho_id',novo))
 where id=f.id;
 return d;
end $$;
revoke execute on function public.conferir_upgrade from public,anon,authenticated;
grant execute on function public.conferir_upgrade to service_role;
commit;

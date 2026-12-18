alter table public.vendas add column if not exists revisao_notinha uuid;

-- A edição e o arquivamento do aceite anterior usam o mesmo bloqueio da venda.
create or replace function public.editar_notinha_mesmo_link(
  p_revisao text,
  p_reabrir_assinada boolean,
  p_contato jsonb,
  p_venda jsonb,
  p_aparelho_ids uuid[],
  p_venda_id uuid,
  p_permitir_fora_do_estoque uuid[],
  p_campos_aparelho jsonb,
  p_trade_in jsonb,
  p_avaliacao_id uuid,
  p_origem text,
  p_usuario_id uuid,
  p_usuario_nome text,
  p_observacao text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_loja uuid := (p_venda->>'loja_id')::uuid;
  v_cliente uuid := (p_venda->>'clienteId')::uuid;
  v_antes public.vendas;
  v_resultado jsonb;
  v_anexos jsonb;
  v_assinada boolean;
  v_revisao uuid := gen_random_uuid();
begin
  if not exists (
    select 1 from public.perfis p
    where (p.id = auth.uid() or (auth.uid() is not null and lower(p.email) = lower(auth.jwt()->>'email')))
      and (p.loja_id = v_loja or lower(p.role::text) = 'super_admin')
  ) then
    raise exception 'VENDA_NAO_ENCONTRADA';
  end if;

  select * into v_antes from public.vendas where id = p_venda_id and loja_id = v_loja for update;
  if not found then raise exception 'VENDA_NAO_ENCONTRADA'; end if;
  if coalesce(v_antes.revisao_notinha::text, 'original') is distinct from p_revisao then
    raise exception 'NOTINHA_DESATUALIZADA';
  end if;
  if v_cliente is not null and not exists (
    select 1 from public.clientes where id = v_cliente and loja_id = v_loja
  ) then
    raise exception 'CLIENTE_FORA_DA_LOJA';
  end if;

  v_anexos := case when jsonb_typeof(v_antes.anexos) = 'array' then v_antes.anexos else '[]'::jsonb end;
  v_assinada := v_anexos @> '[{"tipo":"termo_assinado"}]'::jsonb;
  if v_assinada and p_reabrir_assinada is distinct from true then
    raise exception 'NOTINHA_ASSINADA';
  end if;

  v_resultado := public.registrar_venda_atomica(
    p_venda, p_aparelho_ids, p_venda_id, p_permitir_fora_do_estoque,
    p_campos_aparelho, p_trade_in, p_avaliacao_id, p_origem,
    auth.uid(), p_usuario_nome, p_observacao
  );

  if p_contato is not null and v_cliente is not null then
    update public.clientes
    set cpf = nullif(p_contato->>'cpf', ''),
        telefone = nullif(p_contato->>'telefone', ''),
        email = nullif(p_contato->>'email', '')
    where id = v_cliente and loja_id = v_loja;
    if not found then raise exception 'CLIENTE_FORA_DA_LOJA'; end if;
  end if;

  -- Conserva os arquivos e o contexto do aceite anterior na venda, fora do recibo público.
  select coalesce(jsonb_agg(
    case when anexo->>'tipo' = 'termo_assinado' then
      anexo || jsonb_build_object(
        'tipo', 'termo_assinado_anterior',
        'substituido_em', now(),
        'revisao', coalesce(v_antes.revisao_notinha::text, 'original'),
        'venda_assinada', jsonb_build_object(
          'clienteNome', v_antes."clienteNome",
          'vendedor', v_antes.vendedor,
          'dataPagamento', v_antes."dataPagamento",
          'itens', v_antes.itens,
          'pagamentos', v_antes.pagamentos,
          'valor', v_antes.valor,
          'garantia', v_antes.garantia,
          'termo_garantia', to_jsonb(v_antes)->'termo_garantia'
        )
      )
    when anexo->>'tipo' = 'aguardando_ativacao' then
      anexo || jsonb_build_object('nome_sugerido', p_venda->>'clienteNome')
      || case
        when p_contato is not null then jsonb_build_object('telefone_sugerido', nullif(p_contato->>'telefone', ''))
        when v_antes."clienteId" is distinct from v_cliente then '{"telefone_sugerido":null}'::jsonb
        else '{}'::jsonb end
    else anexo end order by ordinal
  ), '[]'::jsonb) into v_anexos
  from jsonb_array_elements(v_anexos) with ordinality as itens(anexo, ordinal);

  if v_assinada and not (v_anexos @> '[{"tipo":"aguardando_ativacao"}]'::jsonb) then
    v_anexos := v_anexos || jsonb_build_array(jsonb_build_object(
      'tipo', 'aguardando_ativacao', 'criado_em', now(), 'nome_sugerido', p_venda->>'clienteNome',
      'telefone_sugerido', nullif(p_contato->>'telefone', '')
    ));
  end if;

  update public.vendas
  set anexos = v_anexos, revisao_notinha = v_revisao,
      origem_venda = case when p_venda ? 'origem_venda' then p_venda->>'origem_venda' else origem_venda end
  where id = p_venda_id and loja_id = v_loja
  returning jsonb_set(v_resultado, '{venda}', to_jsonb(vendas)) into v_resultado;
  return v_resultado;
end;
$$;

revoke execute on function public.editar_notinha_mesmo_link(text, boolean, jsonb, jsonb, uuid[], uuid, uuid[], jsonb, jsonb, uuid, text, uuid, text, text) from public, anon;
grant execute on function public.editar_notinha_mesmo_link(text, boolean, jsonb, jsonb, uuid[], uuid, uuid[], jsonb, jsonb, uuid, text, uuid, text, text) to authenticated;
notify pgrst, 'reload schema';

-- ====================================================================
-- FECHAMENTO DA LOJA — etapa 2: lançar venda pelo site com fotos
--
-- 1. vendas.anexos: fotos do termo de garantia e do comprovante de pagamento
--    ([{tipo, caminho, enviado_por, em}]). Os arquivos ficam no bucket privado
--    `vendas-anexos/<loja_id>/<venda_id>/...`; o upload é feito pelo servidor
--    (/api/vendas/anexos) e a leitura por link assinado.
-- 2. registrar_venda_atomica passa a descontar aparelhos.quantidade: vender
--    1 capinha de um lote de 10 deixava as 10 como vendidas. Agora o produto
--    só sai do estoque quando a quantidade zera.
-- 3. Volta o bloqueio de venda cancelada (VENDA_CANCELADA), que a migration
--    20260921 tinha removido sem querer ao recriar a função.
--
-- Idempotente.
-- ====================================================================

ALTER TABLE public.vendas
  ADD COLUMN IF NOT EXISTS anexos jsonb DEFAULT '[]'::jsonb;

-- Sem NOT NULL de propósito: registrar_venda_atomica monta a linha com
-- jsonb_populate_record, que grava NULL no que não vem no JSON (não usa o DEFAULT).
ALTER TABLE public.vendas ALTER COLUMN anexos DROP NOT NULL;

INSERT INTO storage.buckets (id, name, public)
VALUES ('vendas-anexos', 'vendas-anexos', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Anexos de venda: leitura da propria loja" ON storage.objects;
CREATE POLICY "Anexos de venda: leitura da propria loja"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'vendas-anexos'
    AND (
      (storage.foldername(name))[1] = public.get_user_loja_id()::text
      OR public.eh_super_admin()
    )
  );

CREATE OR REPLACE FUNCTION public.registrar_venda_atomica(
  p_venda jsonb,
  p_aparelho_ids uuid[] DEFAULT '{}'::uuid[],
  p_venda_id uuid DEFAULT NULL,
  p_permitir_fora_do_estoque uuid[] DEFAULT '{}'::uuid[],
  p_campos_aparelho jsonb DEFAULT '{}'::jsonb,
  p_trade_in jsonb DEFAULT NULL,
  p_avaliacao_id uuid DEFAULT NULL,
  p_origem text DEFAULT 'venda',
  p_usuario_id uuid DEFAULT NULL,
  p_usuario_nome text DEFAULT NULL,
  p_observacao text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_loja uuid;
  v_venda public.vendas;
  v_payload jsonb;
  v_itens jsonb;
  v_data timestamptz;
  v_lote uuid := gen_random_uuid();
  v_ids uuid[];
  v_permitidos uuid[] := coalesce(p_permitir_fora_do_estoque, '{}'::uuid[]);
  v_faltando text;
  v_fora text;
  v_baixados integer := 0;
  v_trade_in jsonb;
  v_trade_in_id uuid;
  v_qtd jsonb := '{}'::jsonb;
  v_qtd_antes jsonb := '{}'::jsonb;
  v_numero CONSTANT text := '^[0-9]+([.][0-9]+)?$';
  v_uuid CONSTANT text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  IF p_venda IS NULL OR jsonb_typeof(p_venda) <> 'object' THEN
    RAISE EXCEPTION 'VENDA_INVALIDA' USING errcode = 'P0001';
  END IF;

  SELECT coalesce(jsonb_object_agg(chave, valor), '{}'::jsonb)
    INTO v_payload
    FROM jsonb_each(p_venda - 'id') AS e(chave, valor)
   WHERE valor <> '""'::jsonb;

  v_loja := nullif(v_payload ->> 'loja_id', '')::uuid;
  IF v_loja IS NULL THEN
    RAISE EXCEPTION 'VENDA_SEM_LOJA' USING errcode = 'P0001';
  END IF;

  v_ids := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_aparelho_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL);

  IF p_venda_id IS NOT NULL THEN
    SELECT * INTO v_venda FROM public.vendas WHERE id = p_venda_id AND loja_id = v_loja FOR UPDATE;
    IF NOT found THEN
      RAISE EXCEPTION 'VENDA_NAO_ENCONTRADA' USING errcode = 'P0001';
    END IF;
    IF coalesce(v_venda.status, '') ILIKE 'cancel%' THEN
      RAISE EXCEPTION 'VENDA_CANCELADA' USING errcode = 'P0001';
    END IF;
    -- Unidades que esta venda já tinha baixado de cada produto (para a edição não baixar de novo).
    SELECT coalesce(jsonb_object_agg(q.id, q.qtd), '{}'::jsonb)
      INTO v_qtd_antes
      FROM (
        SELECT item ->> 'aparelhoId' AS id,
               sum(greatest(CASE WHEN item ->> 'quantidade' ~ v_numero THEN (item ->> 'quantidade')::numeric ELSE 1 END, 1))::integer AS qtd
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_venda.itens) = 'array' THEN v_venda.itens ELSE '[]'::jsonb END) AS item
         WHERE item ->> 'aparelhoId' ~ v_uuid
         GROUP BY 1
      ) q;
    v_permitidos := v_permitidos || ARRAY(
      SELECT (item ->> 'aparelhoId')::uuid
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_venda.itens) = 'array' THEN v_venda.itens ELSE '[]'::jsonb END) AS item
       WHERE item ->> 'aparelhoId' ~ v_uuid
    );
  END IF;

  PERFORM 1 FROM public.aparelhos WHERE id = ANY(v_ids) ORDER BY id FOR UPDATE;

  SELECT string_agg(x::text, ', ')
    INTO v_faltando
    FROM unnest(v_ids) AS x
   WHERE NOT EXISTS (SELECT 1 FROM public.aparelhos a WHERE a.id = x AND a.loja_id = v_loja);
  IF v_faltando IS NOT NULL THEN
    RAISE EXCEPTION 'APARELHO_NAO_ENCONTRADO: %', v_faltando USING errcode = 'P0001';
  END IF;

  SELECT string_agg(coalesce(nullif(trim(concat_ws(' ', a.modelo, a.capacidade)), ''), 'aparelho'), ', ')
    INTO v_fora
    FROM public.aparelhos a
   WHERE a.id = ANY(v_ids)
     AND NOT (
       a.ativo IS DISTINCT FROM FALSE
       AND coalesce(a.status, 'disponivel') NOT IN ('vendido', 'baixado')
       AND a.condicao IS DISTINCT FROM 'vendido'
     )
     AND NOT (a.id = ANY(v_permitidos));
  IF v_fora IS NOT NULL THEN
    RAISE EXCEPTION 'FORA_DO_ESTOQUE: %', v_fora USING errcode = 'P0001';
  END IF;

  SELECT jsonb_agg(
           CASE
             WHEN a.id IS NOT NULL
              AND NOT (e.item ? 'condicaoOriginal')
              AND a.condicao IS NOT NULL
              AND a.condicao <> 'vendido'
               THEN e.item || jsonb_build_object('condicaoOriginal', a.condicao)
             ELSE e.item
           END
           ORDER BY e.ordem)
    INTO v_itens
    FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(v_payload -> 'itens') = 'array' THEN v_payload -> 'itens' ELSE '[]'::jsonb END
         ) WITH ORDINALITY AS e(item, ordem)
    LEFT JOIN public.aparelhos a
      ON a.id::text = e.item ->> 'aparelhoId'
     AND a.loja_id = v_loja;

  v_payload := v_payload || jsonb_build_object('itens', coalesce(v_itens, '[]'::jsonb), 'loja_id', v_loja);

  -- Unidades vendidas de cada produto nesta venda.
  SELECT coalesce(jsonb_object_agg(q.id, q.qtd), '{}'::jsonb)
    INTO v_qtd
    FROM (
      SELECT item ->> 'aparelhoId' AS id,
             sum(greatest(CASE WHEN item ->> 'quantidade' ~ v_numero THEN (item ->> 'quantidade')::numeric ELSE 1 END, 1))::integer AS qtd
        FROM jsonb_array_elements(coalesce(v_itens, '[]'::jsonb)) AS item
       WHERE item ->> 'aparelhoId' ~ v_uuid
       GROUP BY 1
    ) q;

  IF p_venda_id IS NULL THEN
    INSERT INTO public.vendas
    SELECT (jsonb_populate_record(
      NULL::public.vendas,
      jsonb_build_object(
        'id', gen_random_uuid(),
        'itens', '[]'::jsonb,
        'pagamentos', '[]'::jsonb,
        'dataPagamento', now(),
        'ativo', true,
        'tipo_entrega', 'Varejo',
        'saldoDevedor', 0,
        'valorPago', 0,
        'taxaJurosMensal', 0,
        'valorJuros', 0,
        'historicoAbatimentos', '[]'::jsonb,
        'dados_cliente_pendente', false,
        'taxa_cartao', 0,
        'anexos', '[]'::jsonb
      ) || v_payload
    )).*
    RETURNING * INTO v_venda;
  ELSE
    v_venda := jsonb_populate_record(v_venda, v_payload);
    UPDATE public.vendas
       SET "clienteId" = v_venda."clienteId",
           "clienteNome" = v_venda."clienteNome",
           vendedor = v_venda.vendedor,
           "tipoEntrega" = v_venda."tipoEntrega",
           itens = v_venda.itens,
           valor = v_venda.valor,
           custo = v_venda.custo,
           lucro = v_venda.lucro,
           "percentualLucro" = v_venda."percentualLucro",
           "dataPagamento" = v_venda."dataPagamento",
           status = v_venda.status,
           metodo = v_venda.metodo,
           descricao = v_venda.descricao,
           garantia = v_venda.garantia,
           "descontoTotal" = v_venda."descontoTotal",
           pagamentos = coalesce(v_venda.pagamentos, '[]'::jsonb),
           ativo = v_venda.ativo,
           tipo_entrega = v_venda.tipo_entrega,
           "saldoDevedor" = v_venda."saldoDevedor",
           "valorPago" = v_venda."valorPago",
           "dataVencimento" = v_venda."dataVencimento",
           "taxaJurosMensal" = v_venda."taxaJurosMensal",
           "valorJuros" = v_venda."valorJuros",
           "historicoAbatimentos" = v_venda."historicoAbatimentos",
           dados_cliente_pendente = v_venda.dados_cliente_pendente,
           taxa_cartao = coalesce(v_venda.taxa_cartao, 0)
     WHERE id = p_venda_id
     RETURNING * INTO v_venda;
  END IF;

  v_data := coalesce(v_venda."dataPagamento", now());

  WITH candidatos AS (
    SELECT a.id, a.loja_id, a.ativo, a.status, a.condicao, a.data_saida, a.motivo_saida,
           greatest(coalesce(a.quantidade, 1), 1) AS quantidade,
           (v_qtd_antes ? a.id::text) AS ja_na_venda,
           greatest(coalesce((v_qtd ->> a.id::text)::integer, 1) - coalesce((v_qtd_antes ->> a.id::text)::integer, 0), 0) AS vender
      FROM public.aparelhos a
     WHERE a.id = ANY(v_ids)
       AND a.loja_id = v_loja
       AND (
         (a.ativo IS DISTINCT FROM FALSE
          AND coalesce(a.status, 'disponivel') NOT IN ('vendido', 'baixado')
          AND a.condicao IS DISTINCT FROM 'vendido')
         OR (a.ativo = FALSE AND a.status = 'baixado')
       )
  ),
  -- sobra = unidades que continuam no estoque depois desta venda. Só sai do estoque quem zera.
  -- Na edição, o produto que já estava na venda e não aumentou de quantidade fica como está.
  alvo AS (
    SELECT c.*,
           CASE WHEN c.ativo = FALSE THEN 0 ELSE greatest(c.quantidade - c.vender, 0) END AS sobra
      FROM candidatos c
     WHERE NOT (c.ja_na_venda AND c.vender = 0)
  ),
  atualizados AS (
    UPDATE public.aparelhos a
       SET quantidade = CASE WHEN alvo.sobra > 0 THEN alvo.sobra ELSE a.quantidade END,
           ativo = CASE WHEN alvo.sobra > 0 THEN a.ativo ELSE FALSE END,
           status = CASE WHEN alvo.sobra > 0 THEN a.status ELSE 'vendido' END,
           data_saida = CASE WHEN alvo.sobra > 0 THEN a.data_saida ELSE v_data END,
           motivo_saida = CASE WHEN alvo.sobra > 0 THEN a.motivo_saida ELSE 'venda' END,
           cliente = CASE
             WHEN alvo.sobra > 0 THEN a.cliente
             WHEN coalesce(p_campos_aparelho -> a.id::text, '{}'::jsonb) ? 'cliente'
               THEN p_campos_aparelho -> a.id::text ->> 'cliente'
             ELSE a.cliente
           END,
           observacoes = CASE
             WHEN alvo.sobra > 0 THEN a.observacoes
             WHEN coalesce(p_campos_aparelho -> a.id::text, '{}'::jsonb) ? 'observacoes'
               THEN p_campos_aparelho -> a.id::text ->> 'observacoes'
             ELSE a.observacoes
           END
      FROM alvo
     WHERE a.id = alvo.id
    RETURNING a.id
  ),
  movimentos AS (
    INSERT INTO public.movimentacoes_estoque
      (loja_id, aparelho_id, tipo, origem, lote_id, usuario_id, usuario_nome, valor_anterior, valor_novo, observacao)
    SELECT alvo.loja_id,
           alvo.id,
           'venda',
           coalesce(p_origem, 'venda'),
           v_lote,
           p_usuario_id,
           p_usuario_nome,
           jsonb_build_object('ativo', alvo.ativo, 'status', alvo.status, 'condicao', alvo.condicao,
                              'data_saida', alvo.data_saida, 'motivo_saida', alvo.motivo_saida)
             || CASE WHEN alvo.sobra > 0 THEN jsonb_build_object('quantidade', alvo.quantidade) ELSE '{}'::jsonb END,
           CASE WHEN alvo.sobra > 0
             THEN jsonb_build_object('ativo', alvo.ativo, 'status', alvo.status, 'quantidade', alvo.sobra,
                                     'data_saida', alvo.data_saida, 'motivo_saida', alvo.motivo_saida)
             ELSE jsonb_build_object('ativo', false, 'status', 'vendido', 'data_saida', v_data, 'motivo_saida', 'venda')
           END,
           coalesce(p_observacao, 'Venda') || ' #' || upper(right(v_venda.id::text, 6))
      FROM alvo
      JOIN atualizados USING (id)
    RETURNING 1
  )
  SELECT count(*) INTO v_baixados FROM movimentos;

  IF p_trade_in IS NOT NULL AND jsonb_typeof(p_trade_in) = 'object' THEN
    SELECT coalesce(jsonb_object_agg(chave, valor), '{}'::jsonb)
      INTO v_trade_in
      FROM jsonb_each(p_trade_in - 'id' - 'data_saida' - 'motivo_saida') AS e(chave, valor)
     WHERE valor <> '""'::jsonb AND valor <> 'null'::jsonb;

    IF coalesce(v_trade_in ->> 'condicao', '') IN ('', 'vendido') THEN
      v_trade_in := v_trade_in || jsonb_build_object('condicao', 'seminovo');
    END IF;

    INSERT INTO public.aparelhos
    SELECT (jsonb_populate_record(
      NULL::public.aparelhos,
      jsonb_build_object(
        'id', gen_random_uuid(),
        'dataCadastro', now(),
        'categoria', 'aparelho',
        'quantidade', 1,
        'precoAtacado', 0,
        'preco_atacado', 0,
        'etiquetas_impressas', 0,
        'custo_manutencao', 0,
        'updated_at', now()
      )
      || v_trade_in
      || jsonb_build_object('loja_id', v_loja, 'ativo', true, 'status', 'disponivel')
    )).*
    RETURNING id INTO v_trade_in_id;

    INSERT INTO public.movimentacoes_estoque
      (loja_id, aparelho_id, tipo, origem, lote_id, usuario_id, usuario_nome, valor_anterior, valor_novo, observacao)
    SELECT v_loja, t.id, 'entrada', coalesce(p_origem, 'venda'), v_lote, p_usuario_id, p_usuario_nome, NULL,
           jsonb_build_object('ativo', t.ativo, 'status', t.status, 'condicao', t.condicao,
                              'data_saida', null, 'motivo_saida', null),
           'Recebido como troca na venda #' || upper(right(v_venda.id::text, 6))
      FROM public.aparelhos t
     WHERE t.id = v_trade_in_id;
  END IF;

  IF p_avaliacao_id IS NOT NULL THEN
    UPDATE public.avaliacoes_upgrade
       SET status = 'convertido_venda',
           venda_id = v_venda.id,
           aparelho_id_gerado = coalesce(v_trade_in_id, aparelho_id_gerado)
     WHERE id = p_avaliacao_id
       AND loja_id = v_loja;
  END IF;

  RETURN jsonb_build_object(
    'venda', to_jsonb(v_venda),
    'baixados', v_baixados,
    'trade_in_id', v_trade_in_id,
    'lote_id', v_lote
  );
END;
$$;

-- ====================================================================
-- Etapa 3: fechamento do dia. Uma linha por loja e dia, gravada quando o dono
-- ou o gerente confere as vendas e fecha. Guarda quem conferiu e os totais
-- daquele momento.
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.fechamentos_dia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_id uuid NOT NULL,
  dia date NOT NULL,
  conferido_por text NOT NULL DEFAULT '',
  conferido_em timestamptz NOT NULL DEFAULT now(),
  total numeric(12,2) NOT NULL DEFAULT 0,
  quantidade integer NOT NULL DEFAULT 0,
  pendencias integer NOT NULL DEFAULT 0,
  observacao text NOT NULL DEFAULT '',
  UNIQUE (loja_id, dia)
);

ALTER TABLE public.fechamentos_dia ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fechamento so dono e gerente" ON public.fechamentos_dia;
CREATE POLICY "Fechamento so dono e gerente" ON public.fechamentos_dia
  FOR ALL TO authenticated
  USING ((loja_id = public.get_user_loja_id() AND public.pode_ver_financeiro()) OR public.eh_super_admin())
  WITH CHECK ((loja_id = public.get_user_loja_id() AND public.pode_ver_financeiro()) OR public.eh_super_admin());

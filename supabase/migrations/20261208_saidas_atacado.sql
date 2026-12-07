-- ====================================================================
-- ATACADO — saídas
--
-- O lojista leva o aparelho na hora; o preço pode ser definido depois pelo
-- dono. Cada saída guarda para quem saiu, quais aparelhos, quem entregou,
-- as fotos e tudo o que aconteceu depois (com dia, hora e minuto).
--
--   situacao  aberta | fechada (virou venda de atacado) | devolvida
--   itens     [{aparelhoId, descricao, imei, custo, preco, situacao: fora|devolvido, ...}]
--   fotos     [{caminho, enviado_por, em}]   (bucket privado vendas-anexos)
--   eventos   [{tipo: saida|foto|preco|devolucao, por, em, detalhe}]
--
-- O aparelho sai do estoque na hora da saída (status vendido). Quando o dono
-- fecha a saída, nasce a venda de atacado (venda_id) com a data da saída.
--
-- Idempotente.
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.saidas_atacado (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_id uuid NOT NULL,
  lojista_nome text NOT NULL,
  lojista_telefone text,
  itens jsonb NOT NULL DEFAULT '[]'::jsonb,
  fotos jsonb NOT NULL DEFAULT '[]'::jsonb,
  eventos jsonb NOT NULL DEFAULT '[]'::jsonb,
  situacao text NOT NULL DEFAULT 'aberta',
  observacao text,
  criado_por_id uuid,
  criado_por_nome text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  venda_id uuid,
  fechada_em timestamptz,
  fechada_por text
);

CREATE INDEX IF NOT EXISTS idx_saidas_atacado_loja ON public.saidas_atacado (loja_id, situacao, created_at DESC);

ALTER TABLE public.saidas_atacado ENABLE ROW LEVEL SECURITY;

-- Leitura pela própria loja. A escrita passa pela rota do servidor (/api/atacado/saidas),
-- que confere quem pode pôr preço e mexe no estoque junto.
DROP POLICY IF EXISTS "Saidas de atacado da propria loja" ON public.saidas_atacado;
CREATE POLICY "Saidas de atacado da propria loja" ON public.saidas_atacado
  FOR SELECT TO authenticated
  USING (loja_id = public.get_user_loja_id() OR public.eh_super_admin());

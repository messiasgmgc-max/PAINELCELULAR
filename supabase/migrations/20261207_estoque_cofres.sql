-- ====================================================================
-- ESTOQUE — cofres
--
-- Cofre = lugar físico onde as unidades ficam guardadas (cofre 1, cofre 2,
-- vitrine, gaveta do balcão...). Cada unidade do estoque fica em um cofre, e a
-- loja transfere unidades entre eles e confere um cofre por vez.
--
--   estoque_cofres      os cofres da loja
--   aparelhos.cofre_id  em qual cofre a unidade está (vazio = ainda sem cofre)
--
-- cofre_id é opcional de propósito: registrar_venda_atomica monta a linha do
-- aparelho recebido na troca com jsonb_populate_record, que grava NULL no que
-- não vem no JSON. Coluna NOT NULL aqui recusaria toda venda com troca.
--
-- A transferência é uma edição do aparelho: passa por aplicarMudancaEstoque e
-- fica em movimentacoes_estoque (origem 'transferencia_cofre').
--
-- Idempotente.
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.estoque_cofres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_id uuid NOT NULL,
  nome text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  ordem integer NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_estoque_cofres_nome
  ON public.estoque_cofres (loja_id, lower(btrim(nome)));

ALTER TABLE public.aparelhos
  ADD COLUMN IF NOT EXISTS cofre_id uuid REFERENCES public.estoque_cofres (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_aparelhos_cofre ON public.aparelhos (cofre_id) WHERE cofre_id IS NOT NULL;

ALTER TABLE public.estoque_cofres ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Cofres da propria loja" ON public.estoque_cofres;
CREATE POLICY "Cofres da propria loja" ON public.estoque_cofres
  FOR ALL TO authenticated
  USING (loja_id = public.get_user_loja_id() OR public.eh_super_admin())
  WITH CHECK (loja_id = public.get_user_loja_id() OR public.eh_super_admin());

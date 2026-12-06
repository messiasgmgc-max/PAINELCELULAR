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

-- Regra do cofre: quais linhas de iPhone ele guarda (vazio = sem limite). Serve para a
-- tela avisar quando um aparelho está, ou está indo, para o cofre errado.
-- Quem define é o lojista, no lápis do cofre; cofre novo nasce sem regra e sem aviso.
ALTER TABLE public.estoque_cofres
  ADD COLUMN IF NOT EXISTS iphone_de smallint,
  ADD COLUMN IF NOT EXISTS iphone_ate smallint;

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

-- ====================================================================
-- Lucas Imports (login lucasimports031@gmail.com): já nasce com os dois cofres.
--
--   1202  primeiro cofre: iPhones até a linha 13 (inclui o 13 Pro Max, X, XR, SE)
--   1406  iPhones da linha 14 para cima
--
-- Os celulares que estão no estoque e ainda sem cofre são distribuídos por essa
-- regra. O que não é iPhone (MacBook etc.) e os acessórios ficam "Sem cofre".
-- Só mexe em quem está sem cofre: rodar de novo não desfaz transferência.
-- Outras lojas não são tocadas. É só um ponto de partida: a regra e os nomes
-- continuam editáveis na tela.
-- ====================================================================

DO $$
DECLARE
  v_loja uuid;
  v_1202 uuid;
  v_1406 uuid;
BEGIN
  SELECT loja_id INTO v_loja
    FROM public.perfis
   WHERE lower(email) = 'lucasimports031@gmail.com'
     AND loja_id IS NOT NULL
   LIMIT 1;
  IF v_loja IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.estoque_cofres (loja_id, nome, descricao, ordem, iphone_de, iphone_ate)
  VALUES (v_loja, '1202', 'Sala 1202: iPhones até o 13 Pro Max', 1, NULL, 13),
         (v_loja, '1406', 'Sala 1406: iPhones da linha 14 para cima', 2, 14, NULL)
  ON CONFLICT (loja_id, lower(btrim(nome))) DO NOTHING;

  SELECT id INTO v_1202 FROM public.estoque_cofres WHERE loja_id = v_loja AND lower(btrim(nome)) = '1202';
  SELECT id INTO v_1406 FROM public.estoque_cofres WHERE loja_id = v_loja AND lower(btrim(nome)) = '1406';

  UPDATE public.aparelhos a
     SET cofre_id = CASE
           WHEN coalesce((substring(lower(a.modelo) FROM 'iphone\s*(\d{1,2})'))::integer, 0) >= 14 THEN v_1406
           ELSE v_1202
         END
   WHERE a.loja_id = v_loja
     AND a.cofre_id IS NULL
     AND a.ativo IS DISTINCT FROM FALSE
     AND coalesce(a.status, 'disponivel') NOT IN ('vendido', 'baixado', 'cliente')
     AND a.condicao IS DISTINCT FROM 'vendido'
     AND coalesce(a.categoria, 'aparelho') = 'aparelho'
     AND lower(a.modelo) LIKE '%iphone%';
END $$;

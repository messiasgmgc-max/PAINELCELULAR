-- ====================================================================
-- Origem da venda (Orgânico x Tráfego pago)
--
-- Nullable para não quebrar vendas antigas nem vendas lançadas fora
-- do PDV (bot WhatsApp/atacado), já que registrar_venda_atomica usa
-- jsonb_populate_record e grava NULL quando a chave não vem no JSON.
-- Idempotente.
-- ====================================================================

ALTER TABLE public.vendas
  ADD COLUMN IF NOT EXISTS origem_venda TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'vendas_origem_venda_check'
  ) THEN
    ALTER TABLE public.vendas
      ADD CONSTRAINT vendas_origem_venda_check
      CHECK (origem_venda IS NULL OR origem_venda IN ('organico', 'trafego_pago'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_vendas_loja_origem_venda
  ON public.vendas (loja_id, origem_venda)
  WHERE origem_venda IS NOT NULL;

-- ====================================================================
-- EQUIPE — segundo WhatsApp do colaborador
--
-- O vendedor pode falar com o bot pelo WhatsApp pessoal ou pelo número da
-- loja. O segundo número (whatsapp_2) também identifica a pessoa no bot e no
-- grupo de atacado.
--
-- Idempotente.
-- ====================================================================

ALTER TABLE public.tecnicos
  ADD COLUMN IF NOT EXISTS whatsapp_2 TEXT;

CREATE INDEX IF NOT EXISTS idx_tecnicos_whatsapp_2 ON public.tecnicos (whatsapp_2);

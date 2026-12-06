-- ====================================================================
-- FIX URGENTE: vendas.anexos não pode ser NOT NULL
--
-- A 20261206 criou a coluna como NOT NULL DEFAULT '[]'. registrar_venda_atomica
-- monta a linha com jsonb_populate_record, que grava NULL no que não vem no JSON
-- (não usa o DEFAULT): toda venda nova era recusada com
-- "null value in column anexos violates not-null constraint".
--
-- Idempotente.
-- ====================================================================

ALTER TABLE public.vendas ALTER COLUMN anexos DROP NOT NULL;

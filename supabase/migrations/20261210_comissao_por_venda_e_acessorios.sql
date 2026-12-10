-- Comissão por valor fixo por venda (celulares/eletrônicos) + percentual separado para acessórios.
-- Seguro para rodar mais de uma vez (idempotente).

alter table public.financeiro_comissoes_regras
  add column if not exists tipo_calculo text not null default 'percentual',
  add column if not exists valor_fixo_venda numeric(10,2) not null default 0,
  add column if not exists acessorio_percentual numeric(6,2) not null default 0,
  add column if not exists acessorio_base text not null default 'faturamento',
  add column if not exists incluir_atacado boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_financeiro_comissoes_tipo_calculo'
  ) then
    alter table public.financeiro_comissoes_regras
      add constraint chk_financeiro_comissoes_tipo_calculo
      check (tipo_calculo in ('percentual', 'valor_fixo_venda'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_financeiro_comissoes_valor_fixo_venda'
  ) then
    alter table public.financeiro_comissoes_regras
      add constraint chk_financeiro_comissoes_valor_fixo_venda
      check (valor_fixo_venda >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_financeiro_comissoes_acessorio_percentual'
  ) then
    alter table public.financeiro_comissoes_regras
      add constraint chk_financeiro_comissoes_acessorio_percentual
      check (acessorio_percentual >= 0 and acessorio_percentual <= 100);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_financeiro_comissoes_acessorio_base'
  ) then
    alter table public.financeiro_comissoes_regras
      add constraint chk_financeiro_comissoes_acessorio_base
      check (acessorio_base in ('faturamento', 'lucro'));
  end if;
end $$;

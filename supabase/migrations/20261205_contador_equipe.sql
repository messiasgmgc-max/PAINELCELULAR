-- ====================================================================
-- CONTADOR & PAINEL DO VENDEDOR
--
-- Rodar DEPOIS de 20261204_financeiro.sql e 20261205_financeiro_restrito.sql.
--
-- A loja sabia quanto cada vendedor vendeu, mas não quanto ele custa nem o
-- que a loja deve a ele. Este módulo acrescenta:
--   * equipe_colaboradores — ficha de cada pessoa: salário, dia de pagamento,
--     vale (adiantamento), meta do mês, chave Pix e o login que ela usa;
--   * equipe_beneficios    — VT, VR, ajuda de custo: valor e recorrência
--     (única, semanal, quinzenal ou mensal);
--   * equipe_solicitacoes  — as "cobranças": salário e benefício gerados
--     sozinhos, comissão fechada no mês e pedidos que o próprio colaborador
--     abre (reembolso, adiantamento, pedido de material) para o dono aprovar
--     e pagar. Cada cobrança aprovada vira uma conta a pagar no Financeiro.
--
-- Regras testadas: src/lib/contador/regras.ts.
--
-- Acesso: o navegador nunca lê estas tabelas direto. Tudo passa por
-- /api/contador, que confere o usuário e entrega ao vendedor só a ficha
-- dele. A política abaixo libera leitura direta apenas a dono e gerente.
-- ====================================================================

create extension if not exists pgcrypto;

create table if not exists public.equipe_colaboradores (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  nome text not null,
  cargo text not null default 'vendedor',
  -- E-mail do login no sistema: é por ele que o vendedor encontra a própria ficha.
  email text,
  -- Nome como aparece no campo "vendedor" das vendas (vazio = usa o nome).
  vendedor_nome text not null default '',
  telefone text not null default '',
  chave_pix text not null default '',
  salario numeric(12,2) not null default 0 check (salario >= 0),
  dia_pagamento smallint not null default 5 check (dia_pagamento between 1 and 31),
  -- Vale: parte do salário paga antes, em outro dia do mês.
  adiantamento_percentual numeric(5,2) not null default 0 check (adiantamento_percentual >= 0 and adiantamento_percentual < 100),
  adiantamento_dia smallint check (adiantamento_dia between 1 and 31),
  meta_mensal numeric(12,2) not null default 0 check (meta_mensal >= 0),
  data_admissao date,
  observacao text not null default '',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_equipe_colaboradores_loja on public.equipe_colaboradores (loja_id);
create unique index if not exists uq_equipe_colaboradores_email
  on public.equipe_colaboradores (loja_id, lower(email)) where email is not null and email <> '';

create table if not exists public.equipe_beneficios (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null,
  colaborador_id uuid not null references public.equipe_colaboradores (id) on delete cascade,
  nome text not null,
  valor numeric(12,2) not null check (valor > 0),
  recorrencia text not null default 'mensal' check (recorrencia in ('unica', 'semanal', 'quinzenal', 'mensal')),
  -- semanal: dia da semana (0 = domingo ... 6 = sábado)
  dia_semana smallint check (dia_semana between 0 and 6),
  -- mensal: dia do mês
  dia_mes smallint check (dia_mes between 1 and 31),
  -- unica: o dia do pagamento; quinzenal: a primeira data (as próximas vêm de 14 em 14 dias);
  -- semanal e mensal: a partir de quando vale (vazio = desde já).
  data_inicio date,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_equipe_beneficios_colaborador on public.equipe_beneficios (colaborador_id);

create table if not exists public.equipe_solicitacoes (
  id uuid primary key default gen_random_uuid(),
  numero bigserial,
  loja_id uuid not null,
  colaborador_id uuid not null references public.equipe_colaboradores (id) on delete cascade,
  tipo text not null check (tipo in ('salario', 'adiantamento', 'beneficio', 'comissao', 'reembolso', 'bonus', 'pedido', 'outro')),
  -- automatico: gerado pela ficha; colaborador: pedido de quem trabalha; gestor: lançado pelo dono.
  origem text not null default 'colaborador' check (origem in ('automatico', 'colaborador', 'gestor')),
  titulo text not null,
  descricao text not null default '',
  valor numeric(12,2) not null default 0 check (valor >= 0),
  competencia text,
  vencimento date not null,
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'recusado', 'pago', 'cancelado')),
  resposta text not null default '',
  decidido_por text,
  decidido_em timestamptz,
  pago_em date,
  forma_pagamento text,
  -- Conta a pagar correspondente no Financeiro.
  lancamento_id uuid,
  -- Identifica a cobrança automática (ex.: salario:<colaborador>:2026-12) para nunca gerar duas vezes.
  chave_auto text,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_equipe_solicitacoes_chave_auto
  on public.equipe_solicitacoes (loja_id, chave_auto);
create index if not exists idx_equipe_solicitacoes_loja_status
  on public.equipe_solicitacoes (loja_id, status, vencimento);
create index if not exists idx_equipe_solicitacoes_colaborador
  on public.equipe_solicitacoes (colaborador_id, created_at desc);

-- --------------------------------------------------------------------
-- RLS: leitura direta só para dono e gerente (o vendedor usa /api/contador).
-- --------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['equipe_colaboradores', 'equipe_beneficios', 'equipe_solicitacoes']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Contador so dono e gerente" on public.%I', t);
    execute format(
      'create policy "Contador so dono e gerente" on public.%I for all to authenticated
         using ((loja_id = public.get_user_loja_id() and public.pode_ver_financeiro()) or public.eh_super_admin())
         with check ((loja_id = public.get_user_loja_id() and public.pode_ver_financeiro()) or public.eh_super_admin())',
      t
    );
  end loop;
end $$;

-- ====================================================================
-- FINANCEIRO, COMPRAS E FORNECEDORES: SÓ DONO E GERENTE
--
-- Rodar DEPOIS de 20261204_financeiro.sql e 20261204_compras_fornecedores.sql.
--
-- Até aqui o bloqueio do vendedor era só na tela (a aba sumia do menu); o
-- banco entregava os dados a qualquer usuário da loja. Agora a política
-- exige o mesmo que canViewFinancials (src/lib/utils.ts): papel admin ou
-- gerente da loja, ou o administrador da plataforma.
--
-- Vendas, estoque, clientes e crediário continuam abertos ao vendedor.
-- ====================================================================

create or replace function public.pode_ver_financeiro()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.eh_super_admin()
    or exists (
      select 1
        from public.perfis p
       where lower(coalesce(p.role, '')) in ('admin', 'gerente', 'super_admin')
         and (p.id = auth.uid() or lower(p.email) = lower(auth.email()))
    ),
    false
  );
$$;

revoke all on function public.pode_ver_financeiro() from public;
grant execute on function public.pode_ver_financeiro() to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'financeiro_lancamentos', 'caixa_sessoes', 'caixa_movimentos',
    'financeiro_comissoes_regras', 'fornecedores', 'compras'
  ]
  loop
    if to_regclass('public.' || t) is null then
      raise notice 'Tabela % não existe; pulei.', t;
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Isolamento por loja" on public.%I', t);
    execute format('drop policy if exists "Financeiro so dono e gerente" on public.%I', t);
    execute format(
      'create policy "Financeiro so dono e gerente" on public.%I for all to authenticated
         using ((loja_id = public.get_user_loja_id() and public.pode_ver_financeiro()) or public.eh_super_admin())
         with check ((loja_id = public.get_user_loja_id() and public.pode_ver_financeiro()) or public.eh_super_admin())',
      t
    );
  end loop;
end $$;

alter table public.lojas add column termo_garantia text check (char_length(termo_garantia)<=8000);
alter table public.vendas add column termo_garantia text;

create function public.fixar_termo_venda() returns trigger language plpgsql
security definer set search_path='' as $$
declare modelo text; dias integer;
begin
 if tg_op='UPDATE' then
   new.termo_garantia := old.termo_garantia;
   return new;
 end if;
 select nullif(trim(termo_garantia),''),coalesce(garantia_dias,dias_garantia,90) into modelo,dias from public.lojas where id=new.loja_id;
 if nullif(trim(new.garantia),'') is null then new.garantia := coalesce(dias,90)::text || ' dias'; end if;
 new.termo_garantia := coalesce(modelo,$termo$1. Objeto e entrega. A loja vende ao comprador identificado neste recibo os aparelhos e acessórios discriminados, pelos valores e formas de pagamento indicados. A oferta integra a venda. Confira modelo, IMEI, capacidade, condição (novo lacrado ou seminovo), acessórios e comprovantes. Peça o registro de qualquer divergência. A assinatura não impede reclamações posteriores.

2. Condição do aparelho. A loja responde pela procedência e pela conformidade com a oferta. Em seminovos, registre antes da compra marcas de uso, reparos conhecidos, peças substituídas e a saúde da bateria, quando disponível. Desgaste compatível com o uso informado não se confunde com falha prematura, vício oculto ou condição diferente da anunciada.

3. Garantia legal. Para produtos duráveis, inclusive usados, o consumidor tem 90 dias para reclamar de vícios aparentes ou de fácil constatação, contados da entrega efetiva. Para vício oculto, o prazo começa quando o problema fica evidente. A reclamação comprovada ao fornecedor obsta a decadência até a resposta negativa inequívoca (art. 26 do CDC).

4. Garantia contratual. Se oferecida pela loja ou fabricante, complementa a legal e respeita a oferta e o termo específico, inclusive quanto ao prazo, cobertura e local de atendimento. Cadastro, assinatura digital, embalagem original e ativação pelo aplicativo não condicionam a garantia legal.

5. Atendimento. Procure a loja no endereço ou telefone do recibo com o aparelho, relato da falha e prova da compra. Solicite protocolo com data, IMEI, estado e acessórios entregues. A loja orientará o encaminhamento e arcará com os custos necessários ao atendimento coberto. Qualquer serviço cobrado depende de orçamento prévio e autorização expressa.

6. Solução. Se o vício não for sanado em até 30 dias, o consumidor poderá escolher substituição por produto da mesma espécie em perfeitas condições, restituição imediata da quantia paga, atualizada, ou abatimento proporcional, sem prejuízo dos demais direitos. Essas opções são imediatas nas hipóteses do art. 18, § 3º, do CDC, inclusive para produto essencial.

7. Danos externos. Danos causados por queda, líquido, uso inadequado ou intervenção de terceiros podem ficar fora da cobertura quando demonstrada a relação com a falha reclamada. A análise deve ser fundamentada. Lacre rompido ou marcas de uso não anulam automaticamente a garantia de outros vícios.

8. Dados pessoais. Quando possível, faça cópia dos dados e remova cartões antes do atendimento. A loja deve avisar sobre risco de perda de dados e limitar o acesso ao necessário para o serviço. Não entregue senhas pessoais. Essas orientações não afastam a responsabilidade legal da loja.

9. Troca ou upgrade. Se houver aparelho entregue como parte do pagamento, registre modelo, IMEI, estado e valor do crédito. O comprador declara ter direito de transferi-lo e deve remover contas e bloqueios pessoais. A conferência será documentada. Divergências devem ser comunicadas e eventual ajuste de preço ou devolução depende de acordo, preservados os direitos legais.

10. Arrependimento e aceite. Nas contratações fora do estabelecimento, inclusive pela internet, o consumidor pode desistir em sete dias a contar da assinatura ou do recebimento, conforme aplicável, com devolução imediata e atualizada dos valores pagos (art. 49 do CDC). Na loja física, trocas por preferência seguem a oferta. O comprador recebe uma via deste termo, que não substitui o documento fiscal nem afasta direitos previstos em lei.$termo$);
 return new;
end $$;
revoke all on function public.fixar_termo_venda() from public,anon,authenticated;
create trigger fixar_termo_venda before insert or update of termo_garantia on public.vendas
for each row execute function public.fixar_termo_venda();

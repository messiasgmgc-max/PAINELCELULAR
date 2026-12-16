# Um bot para várias lojas

## Ativação

1. Em **Configurações → Grupos do WhatsApp por loja**, o administrador da plataforma seleciona a loja e a instância conectada. A mesma instância pode atender outras lojas. Quando o número é exclusivo da loja (`loja-<id>`), o administrador ou gerente local também pode configurá-lo.
2. Confira o nome e o final do ID de cada grupo com o responsável pela loja. Vincule **Vendas e anexos**, **Estoque e upgrades**, **Entradas** e **Atacado**. Grupos podem ter nomes iguais. O ID do WhatsApp é exclusivo. Um grupo não pode ser associado a outra loja nem ocupar dois canais.
3. Para trocar um destino, desvincule o anterior e escolha o novo. O histórico guarda loja, instância, grupo, canal, responsável e data. Não há importação automática por nome ou pelo último grupo utilizado.
4. Em **Equipe & Acessos ao Bot**, confira os números dos colaboradores de cada loja e suas funções. O bot identifica a loja pela instância e pelo grupo antes de consultar o remetente. O plano é da loja vinculada. O privado da instância atende a loja da sessão. Para atuar em outra loja no bot compartilhado, use o grupo vinculado a ela.

| Evento | Destino |
| --- | --- |
| Venda do PDV e anexos | Vendas e anexos |
| Saída, upgrade pendente, aprovação e conferência | Estoque e upgrades |
| Entrada avulsa | Entradas ou, se ausente, estoque da mesma loja |
| Venda de atacado | Atacado |

Sem vínculo, as vendas continuam gravadas e não há envio ao grupo. Mensagens de grupos desconhecidos são ignoradas. O envio privado pelo serviço do painel usa a sessão conectada da loja ou a instância central configurada explicitamente em `EVOLUTION_SHARED_INSTANCE`. O envio de grupo usa sempre a instância vinculada ao grupo.

## Validação antes de ampliar

- Comece com dois grupos de teste de mesmo nome em lojas diferentes. Use dados fictícios. Faça uma venda com foto e upgrade em cada loja e confirme que avisos, anexos e consultas aparecem apenas no destino esperado.
- Remova um vínculo, simule a desconexão e confirme que nenhum outro destino recebe a mensagem. Verifique um colaborador com vínculos nas duas lojas e um número sem cadastro.
- Confira o plano Entrada e um plano superior com um comando restrito. Para investigar uma ocorrência, preserve apenas horário, ID da loja, canal, instância e referência da venda. Evite copiar dados de clientes.

## Próxima etapa para alto volume

Antes de expandir para milhares de grupos, criar uma fila persistente de entregas por loja, evento e canal. Definir limite de envio por instância, registrar falhas e revalidar o vínculo antes de cada tentativa. Se o destino mudar, exigir revisão manual para mensagens antigas. Em conversas privadas com várias lojas, implementar seleção explícita de loja por remetente com expiração e nova validação de vínculo. Essas etapas ainda não estão ativas.

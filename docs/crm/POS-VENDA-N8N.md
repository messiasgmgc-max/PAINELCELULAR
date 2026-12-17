# Pós-venda do WhatsApp com n8n

A Evolution entrega os eventos ao webhook do Phone Center. O painel autentica o evento, resolve a loja, bloqueia duplicatas e seleciona conversas nas quais enviou o link de preenchimento da notinha. O n8n recebe a conversa sanitizada e decide se responde, silencia ou encaminha para atendimento humano. O painel aplica a decisão e faz o envio ao mesmo chat.

## Operação

Em **Configurações → Atendimento no WhatsApp**, ligue as respostas automáticas por loja. A lista mostra conversas das últimas 48 horas com final do WhatsApp e código da venda. **Assumir conversa** pausa a automação para aquele contato. **Retomar automação** libera novas respostas. Pedidos de atendente, reclamações, erro no formulário e questões fora do preenchimento entram em pausa para a equipe.

O fluxo trabalha com o link enviado pelo botão da venda, guarda até 12 turnos por contato e encaminha o contexto sem incluir a ligação da venda, telefone completo ou link do recibo no payload. Textos livres ainda podem conter dados pessoais. O n8n está configurado para evitar guardar execuções. A equipe deve usar o WhatsApp para responder às conversas em pausa.

## Reinstalação

1. Importe `infra/crm/n8n/workflows/phonecenter-pos-venda.json` e associe a credencial do Google Gemini e uma credencial Header Auth de entrada com o cabeçalho `x-phonecenter-token`.
2. Configure `N8N_POS_VENDA_URL` com o webhook de produção do fluxo e `N8N_POS_VENDA_TOKEN` com o valor da credencial no servidor do Phone Center. Aplique a migração do atendimento antes de publicar a aplicação.
3. Valide um exemplo por decisão usando conteúdo fictício. Teste sem token, com dúvida sobre preenchimento, com agradecimento e com pedido de atendente. Use um telefone de teste para a validação de ponta a ponta.
4. Ative primeiro em uma loja. O grupo de estoque e o copiloto de lojistas continuam no webhook do Phone Center.

## Consultas internas de estoque

Importe também `phonecenter-consulta-estoque.json` e use as mesmas credenciais. Ative **Consultas inteligentes no grupo de estoque** por loja. O painel exige vínculo do grupo e número autorizado no cadastro da mesma loja. O n8n interpreta modelo, capacidade, condição, faixa de preço e bateria. O Phone Center executa a ferramenta de leitura `consultar_estoque` compartilhada com o MCP e monta a resposta a partir do estoque real. O n8n não recebe credencial do ERP, dados de clientes nem pode escolher a loja ou executar ferramentas de escrita.

Perguntas como “Tem algum telefone?” e “Tem iPhone 15 Pro Max com bateria acima de 90%?” entram nesse caminho. As conversas de clientes no privado seguem o fluxo de pós-venda e não consultam estoque interno.

## Transporte da Evolution pelo n8n

Os workflows `phonecenter-evolution-operacao.json` e `phonecenter-evolution-eventos.json` transportam chamadas e eventos. O painel usa `N8N_EVOLUTION_URL` e `N8N_EVOLUTION_TOKEN` para as operações. Configure `N8N_EVOLUTION_EVENTOS_URL` no painel para criar novas instâncias com o webhook do n8n, usando o mesmo cabeçalho de entrada autenticado. Os workflows são importados sem valores de credenciais.

A ponte de saída aceita somente operações e métodos previstos, com destino fixo. A entrada encaminha para o webhook autenticado do painel. Nenhum workflow grava o corpo dos eventos no histórico de execuções. Os comandos de venda e estoque continuam sujeitos às permissões, transações e regras de idempotência do painel.

Para migrar uma instância existente, preserve a configuração do webhook atual, publique primeiro o painel, valide uma leitura sem efeitos colaterais pela ponte e só então redirecione o webhook da instância ao n8n. Para reverter, restaure o webhook anterior. A variável de saída permite reverter separadamente o transporte do painel pelo Coolify.

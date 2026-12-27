# Configurações · Minha loja

À esquerda está o formulário original. À direita está a proposta. As capturas mostram o trecho do componente renderizado isoladamente no Chromium com dados de exemplo, CSS do painel e sem a navegação externa.

## Celular

![Comparação em 390 px](390.png)

## Desktop

![Comparação em 1360 px](1360.png)

## Revisão por skill

1. **Baseline UI** · Título neutro e campos com fundo do tema. Os dois botões “Aplicar” agora identificam o que salvam.
2. **Interface Design** · Nome e subtítulo vêm primeiro. Os dois seletores de arquivo compartilham o mesmo padrão. A altura da amostra móvel caiu de 1.115 para 1.019 px.
3. **Better Interface** · Campos ligados aos rótulos, instruções ligadas aos arquivos e botões de remoção com nome acessível. A assinatura informa o limite de 12 MB.
4. **Improve Animations** · Sete transições genéricas foram limitadas a cores em ConfiguracoesTab.tsx. A troca de seção continua imediata.
5. **Transitions.dev** · Entrada de 150 ms nos resultados de busca, desligada com redução de movimento. A lista ocupa até metade da altura disponível e tem rolagem própria.

O teste estático cobriu larguras de 360, 390, 768, 1024 e 1360 px. Ainda falta testar o envio de arquivos, a persistência e a busca no painel autenticado.

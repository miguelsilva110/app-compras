# Design visual: a etiqueta de prateleira

Data: 2026-11-24. Aprovado pelo Miguel na conversa. Muda só o aspeto e a estrutura visual dos ecrãs. Não muda API, dados nem comportamento.

## Intenção

A app é usada com uma mão, de pé, no supermercado, para saber depressa onde um produto é mais barato. O aspeto atual é o padrão de uma interface genérica (cartões iguais, cinzentos, verde de botão). O Miguel quer algo que não pareça gerado por IA e que tenha UI/UX cuidada.

A direção vem do assunto: o vocabulário visual de um supermercado. A etiqueta de prateleira com o preço grande, o amarelo da promoção, a fita de cor por secção.

## Objetivos

- Em Comparar, ver a diferença de preço de relance, sem ler números.
- Marcar a mais barata e a escolhida de forma inequívoca.
- Identificar a loja pela cor, em Comparar, Lista e Produtos.
- Manter todos os alvos de toque, tamanhos de letra e contrastes já cumpridos (alvos de pelo menos 44 px, letra de pelo menos 16 px, contraste AA, foco visível).
- Funcionar sem rede: a tipografia vai embutida na app.

## Não objetivos e anti-objetivos

- Sem alterações à API, à base de dados nem às regras de negócio.
- Sem novas funcionalidades. A ideia de "quanto poupas na lista" que o Miguel não pediu fica de fora.
- Evitar os sinais de design gerado por IA: fundo creme com serifa e laranja-barro, preto com um verde ácido, cartões iguais com a mesma sombra e gradientes, rótulos em maiúsculas com espaçamento, setas em botões, fade-in em tudo.
- Movimento só como resposta a uma ação (abrir, confirmar). Respeitar `prefers-reduced-motion`.

## Decisões

- **Paleta (claro):** papel `#EEF1EC`, tinta `#17211B`, amarelo etiqueta `#FFD400` (só para "Mais barata" e "Escolhida"), verde poupança `#1F7A4D`, aviso `#C23B22`. O modo escuro mantém o amarelo e usa uma tinta escura `#101713` como fundo. Contrastes têm de passar AA nos dois modos.
- **Tipografia:** uma família, Barlow, em duas larguras. Barlow Condensed ExtraBold para preços e números, Barlow Semi Condensed para o resto. Embutida com `@fontsource` (pesos usados apenas), sem pedidos a servidores externos.
- **Cor da loja (minha escolha):** derivada do id da loja, a partir de uma paleta fixa de 8 cores com contraste suficiente sobre o papel e sobre a tinta. O Miguel não escolhe a cor. Sem coluna nova na base de dados. Dizer isto ao Miguel.
- **Barras de preço (elemento memorável):** em Comparar, cada oferta tem uma barra horizontal cujo comprimento é proporcional ao preço por unidade base, relativo à mais cara. A mais barata é a etiqueta amarela com o preço grande. As outras mostram a diferença (`+0,20 €/L`). Sem cor como único portador de informação: a diferença vem também em texto.
- **Lista:** linhas grandes com a fita da cor da loja, o preço por unidade em Barlow Condensed, a loja atual fixa no topo.
- **Ícone e meta:** `theme-color` e o fundo do manifesto passam à nova paleta. Os ícones provisórios ficam como estão.

## Aprovação e verificação

- Verificação visual com capturas de ecrã a 390 px (claro e escuro) usando o Chrome instalado, com a API simulada e dados de exemplo, para não precisar de login Google. As capturas servem para rever, não entram na app.
- Os testes existentes continuam a passar. Novos testes cobrem só lógica nova (cor da loja, proporção das barras).

## Deixado ao construtor

- Nomes de classes CSS, estrutura dos ficheiros de estilos, detalhes de espaçamento e de raios, dentro das decisões acima.

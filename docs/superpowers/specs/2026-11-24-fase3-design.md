# App de compras: fase 3 (grupo, categorias, históricos, ícones)

Data: 2026-11-24. Base: `feat/fase2`. Os passos de partilha por email e de sugestões de lista ficam em desenhos à parte.

## Intenção

Quem usa a app compra nas mesmas lojas todas as semanas e quer:
- organizar produtos por categoria (laticínios, proteínas…) e ver a lista assim;
- não ter produtos repetidos por diferenças de maiúsculas ("Leite Soja" e "Leite soja");
- ver como o preço de cada oferta mudou, e porquê interessa (subiu, desceu);
- guardar o que comprou, para mais tarde a app sugerir o que e quanto comprar;
- reconhecer produtos de relance com um ícone.

Mais tarde quer partilhar produtos e lista com outra pessoa (por email). Esse passo muda o dono dos dados, por isso a fase começa por preparar o grupo, sem interface.

## Objetivos

1. Os dados pertencem a um grupo, não a um utilizador. Cada utilizador tem um grupo próprio.
2. Categorias editáveis, filtro por categoria, lista agrupável por categoria.
3. Aviso de nome repetido e ação "Juntar com outro produto".
4. Histórico de preços por oferta, com variação visível e gráfico simples.
5. Histórico de compras, gravado ao concluir uma compra, num separador próprio.
6. Emoji por produto e por categoria, com sugestão opcional da IA.

## Fora de âmbito

- Convites por email e ecrãs de grupo (fase seguinte).
- Sugestões de lista por histórico e por número de dias; plano nutricional.
- Fotos dos produtos. Fica só um ponto único de apresentação do ícone (`ProductIcon`), para trocar depois por miniatura.
- Editar ou apagar entradas do histórico de preços. Anti-objetivo: perder dados do histórico em juntar produtos ou apagar uma loja.
- Escrita offline. A leitura offline mantém-se como na fase 1.

## Abordagens consideradas

**Dono dos dados (passo 1)**
- A. *Colunas novas `group_id` ao lado de `user_id`* (migração só com `ALTER TABLE ADD COLUMN`, preenchimento e índices novos). Sem recriar tabelas. `user_id` passa a significar "criado por".
- B. Recriar cada tabela com `group_id` no lugar de `user_id`. Fica mais limpo, mas no D1 `DROP TABLE` com chaves estrangeiras `ON DELETE CASCADE` pode apagar dados filhos se algo correr mal.
- C. Usar o id do utilizador como id do grupo e não migrar nada. Mais barato, mas torna o nome das colunas enganador.

Escolhida: **A**. É a mais segura para dados reais e não precisa de migração destrutiva.

**Histórico de preços (passo 3):** tabela própria com uma linha por mudança (escolhida), ou guardar o histórico dentro da oferta como JSON. A tabela permite consultas e gráficos sem reescrever a oferta.

**Ícones (passo 4):** emoji (escolhido; custa 0, funciona offline, sem armazenamento). Fotos do utilizador e imagens da internet ficam fora, e imagens geradas por IA foram rejeitadas por custo e inconsistência.

## Desenho

### 1. Grupo como dono dos dados
- Tabelas novas: `groups(id, name, created_at)` e `group_members(group_id, user_id, role, joined_at)`, chave primária `(group_id, user_id)`. Nesta fase cada utilizador está em exatamente um grupo.
- `stores`, `products`, `offers`, `choices`, `list_items` ganham `group_id` (referência a `groups`, `ON DELETE CASCADE`). Todas as consultas e verificações de dono (`findOwned`, `requireOwned`, snapshot, rotas) passam a filtrar por `group_id`.
- Índice único das ofertas passa a `(group_id, product_id, store_id, brand_norm, pack_qty_base)`. As escolhas ganham índice único `(group_id, product_id)`.
- `ai_settings` continua por utilizador (a chave é pessoal).
- Migração: para cada utilizador existente cria o grupo `g_<user_id>` e a pertença, e preenche `group_id` em todas as linhas. Novos utilizadores recebem o grupo no primeiro login.
- O middleware de sessão põe `groupId` no contexto. As rotas deixam de usar `user.id` como dono.
- Antes de aplicar a migração, copiar a base: `npx wrangler d1 export app-compras --local --output backup.sql` (a documentar no README).

### 2. Categorias, nomes e juntar produtos
- `categories(id, group_id, name, emoji)`; `products.category_id` (opcional, `ON DELETE SET NULL`).
- Categorias iniciais para cada grupo (editáveis e apagáveis): Laticínios, Proteínas, Fruta e legumes, Cereais e massas, Bebidas, Casa e higiene.
- Produtos: escolher categoria ao criar e editar. O ecrã Produtos ganha filtro por categoria.
- Lista: alternador "Agrupar por: Loja | Categoria". Na vista por categoria, a loja aparece como etiqueta em cada linha.
- Nome repetido: ao criar ou renomear, se existir um produto com o mesmo nome (sem maiúsculas, acentos e espaços a mais), o servidor responde 409 com mensagem a sugerir juntar. Verificação na aplicação, sem índice único (os dados atuais podem já ter repetidos).
- Juntar: `POST /api/products/:id/merge { intoId }`. Só entre produtos do mesmo tipo (peso, volume, unidades).
  - Ofertas do produto origem passam para o destino. Se colidirem com uma oferta igual, fica a mais recente e o histórico de preços da outra é reapontado para a que fica.
  - Escolha: mantém a do destino; se o destino não tiver, passa a da origem.
  - Itens da lista: se os dois estiverem na lista, somam-se as quantidades.
  - Compras do histórico passam para o destino.
  - O produto origem é apagado. Tudo num único `db.batch`, para ser atómico.
- UI: em Produto, "Juntar com outro produto…", seletor de produtos do mesmo tipo, e um resumo antes de confirmar (quantas ofertas e itens mudam).

### 3. Histórico de preços e de compras
**Preços**
- `price_history(id, group_id, offer_id, price_cents, price_per_base_cents, recorded_at)`, `ON DELETE CASCADE` com a oferta.
- Grava uma linha ao criar a oferta e sempre que `price_cents` ou o preço por unidade mudam (registo rápido e edição). Repetir o mesmo preço não cria linha. A migração cria uma linha inicial por oferta existente.
- Cada oferta no snapshot ganha `previousPriceCents` e `changedAt` (última mudança), para mostrar a seta sem pedidos extra. Exemplo na linha da oferta: "▲ +0,10 € desde 12 nov".
- Detalhe da oferta: lista das mudanças e gráfico em SVG simples (sem biblioteca), a partir de 2 pontos. `GET /api/offers/:id/history`.

**Compras**
- `purchases(id, group_id, trip_id, product_id, product_name, store_id, store_name, qty, unit_price_cents, bought_at)`. `product_id` e `store_id` ficam a nulo se o original for apagado; os nomes ficam gravados.
- O botão "Limpar comprados" passa a "Concluir compras". `POST /api/list/checkout { storeId? }` grava uma linha por item comprado e depois apaga-os da lista, tudo num `batch`.
  - Loja de cada linha: a loja "Estou em" se tiver oferta do produto; senão a loja da oferta escolhida (ou a mais barata). Sem oferta, fica sem loja nem preço.
  - O preço é o da oferta nesse momento.
- Novo separador "Histórico": compras agrupadas por ida (`trip_id`), mais recentes primeiro, com data, loja e total dos itens com preço. `GET /api/purchases` paginado.
- O histórico só se lê com rede (não entra no snapshot).

### 4. Ícones (emoji)
- `products.emoji` e `categories.emoji`, opcionais. Mostra o emoji do produto, senão o da categoria, senão nada.
- `ProductIcon` é o único componente que desenha o ícone (lista, produtos, comparar).
- Escolha: grelha de cerca de 60 emoji de comida, mais um campo livre para qualquer emoji do teclado do telemóvel. Validação: um só emoji.
- Sugestão da IA: botão "Sugerir" ao criar produto. `POST /api/ai/emoji { name }`, chamada só de texto, com o fornecedor e a chave já guardados, sem foto. Opcional e sem IA ligada o botão não aparece.

## Restrições
- Cloudflare Workers + D1, React + Vite. Sem novas dependências sem necessidade.
- Interface mobile-first, mesmas regras de acessibilidade da fase 1 (alvos de 44 px, letra de 16 px, contraste).
- Poupar tokens: testes automáticos, sem capturas de ecrã.

## O que fica para o construtor
Detalhes do SQL da migração, forma exata do preenchimento do `previousPriceCents` no snapshot, paginação do histórico, textos finais, lista exata dos emoji.

## Decisões minhas (mudam sem custo)
- Categorias iniciais criadas automaticamente. Podes apagá-las.
- Nome repetido bloqueia (409) em vez de só avisar.
- "Concluir compras" substitui "Limpar comprados".
- Histórico de compras só com ligação.
- Branch nova `feat/fase3` a partir de `feat/fase2`.

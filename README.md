# Compras

Aplicação web instalável (PWA) para comparar preços de produtos entre lojas e montar a lista de compras. Cada produto tem ofertas em várias lojas; a aplicação ordena-as pelo preço por unidade, com a opção "Qualquer marca" ou "Mesma marca", e a lista de compras mostra em que loja comprar cada produto. A lista e as comparações abrem sem ligação à internet; gravar alterações exige ligação.

Stack: Cloudflare Workers (API em Hono) + D1 (SQLite) + ficheiros estáticos no próprio Worker, com a interface em React. O início de sessão é feito com Google, e só os emails em `ALLOWED_EMAILS` entram.

## Desenvolvimento local

1. Instalar dependências:

   ```sh
   npm install
   ```

2. Criar o ficheiro de variáveis locais a partir do exemplo (o `.dev.vars` está no `.gitignore`) e preencher os valores:

   ```sh
   cp .dev.vars.example .dev.vars
   ```

   Variáveis: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAILS` (emails separados por vírgula) e `APP_URL` (`http://localhost:8787` em local). Para o início de sessão funcionar em local é preciso um cliente OAuth da Google com o URI de redirecionamento `http://localhost:8787/auth/google/callback` (ver passo 6 do deploy). O início de sessão em `http://localhost` ainda não foi verificado de ponta a ponta (os cookies do fluxo OAuth têm a opção `Secure`); o arranque local, `/api/health`, `/api/me` e o redirecionamento de `/auth/google` foram verificados.

3. Aplicar a migração à base de dados local:

   ```sh
   npx wrangler d1 migrations apply app-compras --local
   ```

4. Compilar a interface e arrancar o Worker local:

   ```sh
   npm run build
   npm run dev:worker
   ```

   A aplicação fica em http://localhost:8787. O comando `npm run build` tem de ser repetido quando a interface muda, porque o Worker serve a pasta `dist/`.

5. Testes e verificação de tipos:

   ```sh
   npm test
   npm run typecheck
   ```

## Plano grátis da Cloudflare

Consultado em 2026-11-23 nas páginas oficiais da Cloudflare:

- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/platform/limits/

Limites do plano Workers Free relevantes para uma aplicação com um utilizador:

| Recurso | Limite no plano grátis |
| --- | --- |
| Pedidos ao Worker | 100 000 por dia (reinicia às 00:00 UTC) |
| Pedidos a ficheiros estáticos | Grátis e sem limite |
| Tempo de CPU | 10 ms por pedido |
| D1: linhas lidas | 5 milhões por dia |
| D1: linhas escritas | 100 000 por dia |
| D1: armazenamento | 5 GB no total da conta (máximo de 500 MB por base de dados) |
| D1: bases de dados | 10 por conta |
| D1: consultas por pedido ao Worker | 50 |

Conclusão: o plano grátis cobre este uso. Os pedidos à interface (HTML, JavaScript, ícones) são ficheiros estáticos e não contam para os 100 000 pedidos diários; só contam os pedidos a `/api/*` e `/auth/*`. Se os pedidos ao Worker passarem os 100 000 diários, o Worker devolve o erro 1027 até às 00:00 UTC. No D1, se a conta atingir o limite diário de linhas lidas ou escritas, as consultas deixam de correr e a API do D1 devolve erros a indicar que o limite diário foi excedido; os limites diários do D1 reiniciam às 00:00 UTC.

Estas páginas foram obtidas com sucesso. Os valores podem mudar, por isso confirme-os nas páginas acima antes de depender deles.

## Deploy (para o dono da app)

Nada disto está feito: o `database_id` em `wrangler.jsonc` é um valor de substituição e não há credenciais Google nem Worker publicado.

Antes de começar, instalar as dependências com `npm install` (se ainda não o fez).

1. Iniciar sessão na Cloudflare e criar a base de dados D1:

   ```sh
   npx wrangler login
   npx wrangler d1 create app-compras
   ```

   O `wrangler` pode perguntar se quer escrever a ligação (binding) da base de dados no ficheiro de configuração. Responda que não: a ligação `DB` já existe em `wrangler.jsonc`.

2. Copiar o `database_id` devolvido para `d1_databases[0].database_id` em `wrangler.jsonc`, substituindo o valor de substituição (`00000000-0000-0000-0000-000000000000`).

3. Aplicar as migrações na base remota:

   ```sh
   npx wrangler d1 migrations apply app-compras --remote
   ```

4. Fazer um primeiro deploy para obter o URL do Worker (o início de sessão ainda não funciona nesta fase):

   ```sh
   npm run deploy
   ```

   O `npm run deploy` compila a interface (`npm run build`) antes de chamar `wrangler deploy`. O `wrangler` mostra o URL, do tipo `https://app-compras.<subdomínio>.workers.dev`.

5. Em `wrangler.jsonc`, substituir o valor de `vars.APP_URL` (`http://localhost:8787`, marcado como valor de substituição) pelo URL do Worker, sem barra final. O `APP_URL` e o URI de redirecionamento registado na Google (passo 6) têm de coincidir exatamente, incluindo `https://` e sem barra final; se diferirem, o início de sessão falha.

6. Criar as credenciais OAuth na Google Cloud (https://console.cloud.google.com/):
   1. Criar ou escolher um projeto.
   2. Em "APIs e serviços", configurar o ecrã de consentimento OAuth (tipo "Externo", com o seu email como utilizador de teste, ou "Interno" se usar Google Workspace). Com o tipo "Externo" em modo de teste, só os utilizadores de teste listados conseguem iniciar sessão; a Google bloqueia as restantes contas antes de a aplicação ser chamada. Para a verificação "email fora da lista é recusado", adicione uma segunda conta Gmail como utilizador de teste aqui, mas **não** a inclua em `ALLOWED_EMAILS`.
   3. Em "Credenciais", criar um "ID de cliente OAuth" do tipo "Aplicação Web".
   4. Em "URIs de redirecionamento autorizados", adicionar:
      - `${APP_URL}/auth/google/callback`, por exemplo `https://app-compras.<subdomínio>.workers.dev/auth/google/callback` (tem de coincidir exatamente com o `APP_URL` do Worker)
      - `http://localhost:8787/auth/google/callback` (desenvolvimento local)
   5. Guardar o ID de cliente e o segredo de cliente. Não os coloque no repositório.

7. Configurar os segredos do Worker (cada comando pede o valor):

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put ALLOWED_EMAILS
   ```

   `ALLOWED_EMAILS` é uma lista de emails separados por vírgula, por exemplo `eu@gmail.com,outra.pessoa@gmail.com`. Não está em `vars` de `wrangler.jsonc` para não colidir com o segredo do mesmo nome.

8. Fazer o deploy final com o `APP_URL` correto:

   ```sh
   npm run deploy
   ```

### Verificação no telemóvel

Abrir o URL do Worker no telemóvel e confirmar, por ordem:

- [ ] Entrar com Google.
- [ ] Um email fora da lista é recusado (usar uma segunda conta que seja utilizador de teste na Google mas não esteja em `ALLOWED_EMAILS`; ver passo 6.2).
- [ ] Instalar no ecrã inicial e abrir como aplicação.
- [ ] Criar uma loja, um produto e três ofertas em lojas diferentes.
- [ ] "Qualquer marca" e "Mesma marca" dão as ordens corretas.
- [ ] Escolher uma oferta.
- [ ] Adicionar à lista e ver a loja certa.
- [ ] Ligar o modo de avião: a lista e as comparações abrem, e gravar mostra a mensagem de falta de ligação.

## Privacidade e IA

A fase de IA ainda não foi construída. Esta versão não envia dados da aplicação para nenhum serviço de IA. Os dados (lojas, produtos, ofertas, lista) ficam na base D1 da sua conta Cloudflare e numa cópia local no telemóvel; a Google só recebe o pedido de início de sessão.


## Fase 2: IA para ler fotos

1. Gera o segredo que cifra as chaves de IA e guarda-o:
   - Local: `openssl rand -base64 32` e põe o resultado em `AI_KEY_SECRET` no `.dev.vars`.
   - Produção: `npx wrangler secret put AI_KEY_SECRET`.
   Se o perderes, as chaves guardadas deixam de ser legíveis e voltas a introduzi-las.
2. Aplica a migração: `npx wrangler d1 migrations apply app-compras --local` (e `--remote` em produção).
3. Em Definições, escolhe o fornecedor (Gemini, Claude ou GPT), o modelo e cola a chave da API. A chave nunca volta ao telemóvel.
4. No formulário de oferta, "Preencher com foto (IA)" abre a câmara, lê a foto e preenche marca, preço, tamanho e nutrição. Confirma sempre os valores antes de guardar.

A foto é reduzida no telemóvel (1280 px, JPEG) e enviada ao fornecedor que escolheste. Os nomes de modelo por omissão podem ficar desatualizados: se o fornecedor os recusar, escreve outro em Definições.

## Fase 3: grupo, categorias, históricos e ícones

O que mudou:
- **Grupo:** os dados (lojas, produtos, ofertas, escolhas, lista) passam a pertencer a um grupo. Cada pessoa tem um grupo próprio, criado no primeiro login. A migração `0002` cria o grupo de cada utilizador existente e liga os dados. Ainda não há convites. `choices` mantém a chave primária por utilizador, que a fase da partilha terá de refazer.
- **Categorias:** seis categorias iniciais, editáveis em Definições. Cada produto tem categoria e emoji. A Lista agrupa por Loja ou por Categoria.
- **Nomes e juntar:** nomes repetidos (sem contar maiúsculas e acentos) são recusados. Em Produto, "Juntar com outro produto…" passa ofertas, escolha, itens da lista e compras para o produto de destino.
- **Histórico de preços:** cada mudança de preço de uma oferta fica registada. A oferta mostra "Subiu/Desceu" e o gráfico.
- **Histórico de compras:** "Concluir compras" na Lista grava a compra e limpa os itens marcados. O separador Histórico só funciona com ligação.
- **Emoji:** escolhido por ti, ou sugerido pela IA se estiver ligada.

### Antes de atualizar uma base com dados

Faz uma cópia, porque a migração `0002` altera todas as tabelas de dados:

```sh
npx wrangler d1 export app-compras --local --output backup-AAAA-MM-DD.sql
npx wrangler d1 export app-compras --remote --output backup-AAAA-MM-DD.sql
```

Depois aplica as migrações (`0002` a `0005`):

```sh
npx wrangler d1 migrations apply app-compras --local
npx wrangler d1 migrations apply app-compras --remote
```

Aplica as migrações remotas antes do deploy do código novo. Um grupo criado pelo código antigo depois da migração `0003` ficaria sem categorias iniciais.

## Fase 4: fotos, partilha do grupo e sugestões

- **Fotos dos produtos:** miniaturas de 256 px guardadas na D1 (tabela `product_photos`). Em Produto, "Categoria e ícone" permite tirar, trocar ou remover a foto. As já vistas ficam em cache no telemóvel e aparecem sem rede. Ao ler um rótulo com IA, podes usar a foto também para o produto.
- **Partilha do grupo:** em Definições, "Grupo". O dono convida por email (a app não envia emails: avisa a pessoa tu). Quem tem um convite pendente entra com a conta Google desse email, **sem precisar de estar em `ALLOWED_EMAILS`**. O convite não é aceite sozinho: em Definições aparece "X convidou-te" com **Aceitar** e **Recusar**. Ao aceitar, passa a ver o teu grupo em vez do dele (que fica guardado). Todos os membros editam tudo. Só o dono convida e remove (máximo de 10 convites pendentes). Quem sai ou é removido e não está em `ALLOWED_EMAILS` perde o acesso.
  - Com a app Google em modo de teste, a pessoa convidada tem de estar como utilizador de teste (Google Auth Platform, Público-alvo). Publicando a app ("Em produção"), que só pede `openid`, `email` e `profile`, deixa de ser preciso; o acesso continua limitado por `ALLOWED_EMAILS` e pelos convites.
  - `ALLOWED_EMAILS` continua a ser a lista de quem pode usar a app por conta própria (o dono, tu).
- **Sugestões de compras:** na Lista, "Sugestões de compras". Indicas para quantos dias e a app sugere o que costumas comprar, com base no histórico (intervalo e quantidade habituais, mínimo 2 compras por produto). Opcionalmente, "Pedir à IA para rever" envia ao fornecedor os nomes, datas e quantidades; só aceita produtos que já existem.

Migrações novas: `0006_product_photos` e `0007_group_invites`. Aplica-as antes do deploy:

```sh
npx wrangler d1 migrations apply app-compras --local
npx wrangler d1 migrations apply app-compras --remote
```

## Fase 5: preços, histórico, código de barras, descontos e gastos

- **Preços desatualizados:** passados 60 dias sem registar ou editar a oferta, aparece "⚠ preço de há N meses" em Comparar, Produto e Lista. Na Lista, com "Estou em" essa loja, "Confirmar preço" regista o mesmo preço com a data de hoje. Não muda a ordem nem a escolha "a mais barata".
- **Desfazer e corrigir:** depois de "Concluir compras" aparece "Desfazer" durante 15 segundos. No Histórico, cada ida tem "Voltar a pôr na lista" e "Apagar compra", e cada linha "Corrigir" (loja, preço pago, quantidade) e "Apagar".
- **Código de barras (opcional):** no formulário de oferta, "Código de barras (opcional)". Escreves o código ou lês com a câmara. A app consulta o Open Food Facts (pelo servidor) e preenche marca, tamanho e nutrição por 100 g/ml. Se o código não existir ou o serviço falhar, preenches à mão ou com foto. A leitura usa o `BarcodeDetector` nativo do Chrome/Android e, onde não existe (Safari no iPhone), a biblioteca `barcode-detector` (ZXing em WebAssembly, ~900 KB, só descarrega quando abres a câmara). A cobertura de produtos portugueses no Open Food Facts não está verificada.
- **Desconto da loja:** em Definições, cada loja pode ter um desconto em toda a compra (percentagem, data de fim opcional, nota). Na Lista, "Compensa fazer tudo numa loja?" compara "tudo na loja com desconto" com "repartido pelas lojas" usando os itens por comprar. O desconto não altera os preços das ofertas, a comparação por produto nem a escolha "a mais barata".
- **Resumo de gastos:** em Histórico, "Resumo de gastos" mostra, por mês (últimos 12), o total e a divisão por categoria e por loja. Só conta linhas com preço.

Migração nova: `0008_store_discount` (aditiva).

## Deploy com migrações

`npm run deploy` exporta a base remota para `backups/` (fora do git), aplica as migrações remotas e só depois faz o deploy do código. As migrações são aditivas, por isso o código antigo continua a funcionar entre os dois passos. Para publicar só o código: `npm run deploy:code`. Este script ainda não foi corrido contra a Cloudflare: confirma no primeiro deploy se o comando de migrações pede confirmação.

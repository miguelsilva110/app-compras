# App de compras, fase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PWA para telemóvel que regista ofertas de produtos por loja, compara preços por kg/L/unidade e mantém uma lista de compras que diz onde comprar cada item.

**Architecture:** Um só Cloudflare Worker (Hono) serve a API e os ficheiros estáticos de uma app React (Vite). A base é D1 (SQLite) com Drizzle. A app lê de uma cópia local (IndexedDB) do estado completo do utilizador, que se atualiza a partir de `GET /api/snapshot`. A lógica de preços e de comparação vive em `src/shared` e é usada pelo Worker e pela app.

**Tech Stack:** TypeScript, Cloudflare Workers + D1, Hono, Drizzle ORM, Arctic (OAuth Google), React + Vite, vite-plugin-pwa, idb, Zod, Vitest (`@cloudflare/vitest-pool-workers` para o Worker, jsdom + fake-indexeddb para a app).

**Spec:** `docs/superpowers/specs/2026-11-23-app-compras-fase1-design.md`

## Global Constraints

- Interface em português de Portugal. Moeda euro. Sem outras línguas.
- Dinheiro guardado em cêntimos inteiros. O preço por unidade base (kg, L ou un) é guardado em cêntimos como número real.
- Cada produto tem uma unidade fixa: peso (kg), volume (L) ou unidades. Ofertas com unidade de outro tipo são rejeitadas.
- Unidades de embalagem aceites: `g`, `kg`, `ml`, `l`, `un`.
- Informação nutricional por 100 g ou 100 ml: energia, lípidos, saturados, hidratos, açúcares, fibra, proteína, sal.
- Nota de qualidade: inteiro de 1 a 5.
- Todas as tabelas têm `user_id` e toda a leitura e escrita filtra por ele.
- Só entram emails da variável de ambiente `ALLOWED_EMAILS` (lista separada por vírgulas, comparada sem distinguir maiúsculas).
- Unicidade de oferta: produto + loja + marca (normalizada) + tamanho da embalagem. Se existe, a criação atualiza o preço e a data.
- Marca: texto livre, sem espaços nas pontas, comparada sem distinguir maiúsculas.
- Uma só lista permanente, com "limpar comprados".
- Escolha por produto: oferta concreta ou "mais barata de qualquer marca" (avaliada na leitura).
- Itens sem loja definida vão para o grupo "Sem loja definida". A loja atual aparece primeiro.
- Sem rede: leitura funciona a partir da cópia local. Criar ou alterar mostra mensagem clara e não perde nada em silêncio.
- Fora de âmbito: IA, fotos, partilha, plano nutricional, escrita offline, histórico de preços.

## Review Focus

- Preço escrito à portuguesa ("1,89") e entradas inválidas (vazio, 0, negativo, texto): aceitar a vírgula, rejeitar o resto com mensagem.
- Quantidade 0, negativa ou enorme na embalagem: rejeitar, nunca dividir por zero.
- Marcas "Mimosa", "mimosa " e " MIMOSA" são a mesma marca e não criam ofertas duplicadas.
- Gravar sem rede: erro visível, formulário mantém o que foi escrito.
- Um utilizador nunca vê nem altera dados de outro, mesmo conhecendo ids. Email fora da lista, ou com maiúsculas diferentes, tratado de forma correta.

---

## File Structure

```
app-compras/
  package.json  wrangler.jsonc  vite.config.ts  vitest.config.ts  tsconfig.json  drizzle.config.ts
  migrations/                       (gerado pelo drizzle-kit)
  public/manifest.webmanifest  public/icons/
  src/shared/units.ts               unidades, preço por unidade base, parse e formato de preço
  src/shared/types.ts               tipos partilhados (Store, Product, Offer, Choice, ListItem, Snapshot)
  src/shared/schemas.ts             schemas Zod dos pedidos da API
  src/shared/compare.ts             ordenar ofertas, resolver escolha, agrupar a lista
  src/worker/index.ts               app Hono, rotas, ficheiros estáticos
  src/worker/db/schema.ts           tabelas Drizzle
  src/worker/auth.ts                OAuth Google, sessões, middleware requireUser
  src/worker/routes/{stores,products,offers,choices,list,snapshot}.ts
  src/web/main.tsx  App.tsx         arranque, estado de sessão, navegação por separadores
  src/web/api.ts                    cliente da API com OfflineError
  src/web/localStore.ts             cópia local em IndexedDB e sincronização
  src/web/screens/{ListScreen,CompareScreen,ProductScreen,SettingsScreen,LoginScreen}.tsx
  src/web/components/OfferForm.tsx  formulário de oferta (3 modos de preço)
  tests/{shared,worker,web}/...
  README.md                         passos de configuração e deploy
```

## Task 1: Projeto base com Worker, app e testes a correr

**Files:**
- Create: todos os ficheiros de configuração acima, `src/worker/index.ts`, `src/web/main.tsx`, `src/web/App.tsx`, `tests/worker/health.test.ts`
- Modify: nenhum

**Interfaces:**
- Produces: `app` (instância Hono) exportada por `src/worker/index.ts` como `default` com `fetch`. Tipo `Env = { DB: D1Database; ASSETS: Fetcher; GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string; ALLOWED_EMAILS: string; APP_URL: string }` em `src/worker/env.ts`. Projetos Vitest com os nomes `shared`, `worker`, `web`.

- [ ] **Step 1:** Em `app-compras/`, correr `git init` e criar o projeto com as dependências da stack. Confirmar as versões compatíveis de `@cloudflare/vitest-pool-workers` com o Vitest e o `wrangler` antes de fixar.
- [ ] **Step 2:** Escrever `tests/worker/health.test.ts` com o teste `GET /api/health devolve 200 e {ok:true}`. Correr `npx vitest run --project worker`. Esperado: FALHA (rota não existe).
- [ ] **Step 3:** Implementar `GET /api/health` em `src/worker/index.ts`, com qualquer outro pedido a ir para `env.ASSETS`.
- [ ] **Step 4:** Correr `npx vitest run --project worker`. Esperado: PASSA. Correr `npm run build`. Esperado: sem erros e `dist/` criado.
- [ ] **Step 5:** Criar `.gitignore` (inclui `node_modules`, `dist`, `.dev.vars`, `.wrangler`) e fazer commit `chore: project scaffold`.

## Task 2: Unidades e preço por unidade base

**Files:**
- Create: `src/shared/units.ts`, `src/shared/types.ts` (só `Unit`, `UnitKind`), `tests/shared/units.test.ts`

**Interfaces:**
- Produces:
  - `type Unit = 'g'|'kg'|'ml'|'l'|'un'`, `type UnitKind = 'weight'|'volume'|'count'`
  - `unitKind(unit: Unit): UnitKind`
  - `isUnitCompatible(productKind: UnitKind, unit: Unit): boolean`
  - `pricePerBase(priceCents: number, qty: number, unit: Unit): number` (cêntimos por kg, L ou un)
  - `parsePriceInput(text: string): number | null` (cêntimos inteiros)
  - `formatEuro(cents: number): string` (formato `1,89 €`)
  - `normalizeBrand(brand: string): string` (trim + minúsculas)

- [ ] **Step 1:** Escrever os testes: `pricePerBase(95, 500, 'g') === 190`; `pricePerBase(79, 1, 'l') === 79`; `pricePerBase(300, 250, 'ml') === 1200`; `pricePerBase(250, 6, 'un') ≈ 41.67`; `parsePriceInput('1,89') === 189`; `parsePriceInput('1.89') === 189`; `parsePriceInput('0')`, `('-1')`, `('')`, `('abc')` devolvem `null`; `isUnitCompatible('weight','ml') === false`; `pricePerBase(100, 0, 'g')` lança erro; `normalizeBrand('  MiMosa ') === 'mimosa'`.
- [ ] **Step 2:** Correr `npx vitest run --project shared`. Esperado: FALHA.
- [ ] **Step 3:** Implementar as funções em `src/shared/units.ts`. `parsePriceInput` aceita vírgula ou ponto, até 2 casas, valor > 0 e abaixo de 100 000 €.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: unit and price helpers`.

## Task 3: Comparação, escolha e agrupamento da lista

**Files:**
- Create: `src/shared/compare.ts`, completar `src/shared/types.ts`, `tests/shared/compare.test.ts`

**Interfaces:**
- Consumes: `Unit`, `normalizeBrand` da Task 2.
- Produces em `types.ts`: `Store {id,name}`, `Product {id,name,kind: UnitKind}`, `Offer {id,productId,storeId,brand,packQty:number|null,packUnit:Unit|null,priceMode:'pack'|'per_base',priceCents:number,pricePerBaseCents:number,nutrition:Nutrition|null,quality:number|null,notes:string,updatedAt:string}`, `Choice {productId,kind:'offer'|'cheapest',offerId:string|null}`, `ListItem {id,productId,qty:number,bought:boolean}`, `Snapshot {stores,products,offers,choices,listItems}`.
- Produces em `compare.ts`:
  - `compareOffers(offers: Offer[], opts?: { brand?: string }): Offer[]` (ordem crescente por `pricePerBaseCents`; empates por nota desc, depois `updatedAt` desc; filtro de marca sem distinguir maiúsculas)
  - `resolveChoice(choice: Choice | undefined, offers: Offer[]): Offer | null`
  - `groupList(snapshot: Snapshot, currentStoreId: string | null): Array<{ storeId: string | null; storeName: string; items: Array<{ item: ListItem; product: Product; offer: Offer | null }> }>`

- [ ] **Step 1:** Escrever os testes: `compareOffers` ordena por preço por unidade; em "Mesma marca" filtra a marca ignorando maiúsculas; empate de preço desempata por nota; `resolveChoice` com `kind:'cheapest'` devolve a mais barata de todas as marcas; com `kind:'offer'` cuja oferta foi apagada devolve `null`; produto sem ofertas e sem escolha dá `null`; `groupList` põe a loja atual primeiro, as restantes por nome, e "Sem loja definida" (`storeId: null`) por último.
- [ ] **Step 2:** Correr `npx vitest run --project shared`. Esperado: FALHA.
- [ ] **Step 3:** Implementar as três funções.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: comparison and list grouping`.

## Task 4: Base de dados D1 e schemas da API

**Files:**
- Create: `src/worker/db/schema.ts`, `src/shared/schemas.ts`, `migrations/0000_init.sql` (gerado), `tests/worker/db.test.ts`

**Interfaces:**
- Consumes: tipos da Task 3.
- Produces: tabelas Drizzle `users`, `sessions`, `stores`, `products`, `offers`, `choices`, `listItems`. `offers` tem `brandNorm` e índice único em `(userId, productId, storeId, brandNorm, coalesce(packQtyBase, 0))`, em que `packQtyBase` é a quantidade da embalagem convertida para kg, L ou un. Schemas Zod: `storeInput`, `productInput`, `offerInput` (campos: `productId`, `storeId`, `brand`, `priceMode`, `price` em texto como o utilizador escreve, `packQty?`, `packUnit?`, `nutrition?`, `quality?`, `notes?`), `choiceInput`, `listItemInput`.

- [ ] **Step 1:** Escrever `tests/worker/db.test.ts`: a migração aplica-se a uma D1 de teste; inserir duas ofertas com a mesma chave (marca com maiúsculas diferentes) viola o índice único; ofertas de `userId` diferentes com a mesma chave são permitidas.
- [ ] **Step 2:** Correr `npx vitest run --project worker`. Esperado: FALHA.
- [ ] **Step 3:** Definir o schema em `schema.ts`, gerar a migração com `drizzle-kit generate` e configurar os testes para a aplicarem.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Definir os schemas Zod em `schemas.ts`. O `offerInput` usa `parsePriceInput` e rejeita `quality` fora de 1 a 5.
- [ ] **Step 6:** Commit `feat: database schema and input schemas`.

## Task 5: Login Google, sessões e lista de emails

**Files:**
- Create: `src/worker/auth.ts`, `tests/worker/auth.test.ts`
- Modify: `src/worker/index.ts`

**Interfaces:**
- Consumes: `Env`, tabelas `users` e `sessions`.
- Produces: rotas `GET /auth/google` (redireciona, guarda `state` e `code_verifier` em cookies HttpOnly), `GET /auth/google/callback`, `POST /auth/logout`, `GET /api/me` (`{id,email,name}` ou 401). `requireUser: MiddlewareHandler` que põe `c.get('user')` e devolve 401 sem sessão válida. `exchangeGoogleCode` injetável por `createApp({ exchangeGoogleCode })`, para os testes não chamarem a Google. Cookie de sessão `HttpOnly; Secure; SameSite=Lax`, validade de 30 dias.

- [ ] **Step 1:** Escrever os testes: email permitido cria utilizador e sessão e `GET /api/me` devolve 200; o mesmo email com maiúsculas diferentes da lista também entra; email fora da lista devolve 403 e não cria sessão; `state` errado devolve 400; sessão expirada devolve 401; logout apaga a sessão; `/api/stores` sem sessão devolve 401.
- [ ] **Step 2:** Correr `npx vitest run --project worker`. Esperado: FALHA.
- [ ] **Step 3:** Implementar `auth.ts` com Arctic (Google + PKCE) e o middleware. Fazer de `createApp(deps)` a fábrica da app Hono em `index.ts`.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: google login with email allowlist`.

## Task 6: API de lojas, produtos, ofertas, escolhas, lista e snapshot

**Files:**
- Create: `src/worker/routes/{stores,products,offers,choices,list,snapshot}.ts`, `tests/worker/api.test.ts`
- Modify: `src/worker/index.ts`

**Interfaces:**
- Consumes: `requireUser`, schemas da Task 4, `pricePerBase`, `isUnitCompatible`, `normalizeBrand`.
- Produces (todas exigem sessão e filtram por `userId`):
  - `GET /api/snapshot` devolve `Snapshot`.
  - `POST /api/stores`, `PATCH /api/stores/:id`, `DELETE /api/stores/:id`.
  - `POST /api/products`, `PATCH /api/products/:id`, `DELETE /api/products/:id`.
  - `POST /api/offers` devolve `{ offer: Offer; created: boolean }`; se a chave única já existe, atualiza preço, nutrição, nota, notas e `updatedAt` e devolve `created: false`.
  - `PATCH /api/offers/:id`, `DELETE /api/offers/:id`.
  - `PUT /api/choices/:productId` com `{kind, offerId?}`.
  - `POST /api/list`, `PATCH /api/list/:id` (`qty`, `bought`), `DELETE /api/list/:id`, `DELETE /api/list/bought`.
  - Erros de validação: 400 com `{ error: string }` em português.

- [ ] **Step 1:** Escrever os testes (nomes sugeridos, uma sessão de teste por utilizador): `cria oferta e calcula 190 cêntimos por kg para 500 g a 0,95`; `oferta em ml num produto de peso devolve 400`; `quantidade 0 devolve 400`; `preço "1,89" é aceite`; `mesma oferta com marca "MIMOSA " atualiza em vez de duplicar`; `modo per_base sem packQty guarda o preço dado como preço por unidade base`; `utilizador B recebe 404 ao alterar oferta do A`; `utilizador B não vê dados do A no snapshot`; `PUT choice 'offer' com oferta de outro produto devolve 400`; `apagar oferta escolhida deixa a escolha sem oferta e o snapshot continua válido`; `DELETE /api/list/bought remove só os comprados`.
- [ ] **Step 2:** Correr `npx vitest run --project worker`. Esperado: FALHA.
- [ ] **Step 3:** Implementar as rotas. Cada handler valida com Zod, confirma que os ids referidos pertencem ao utilizador e usa o `userId` da sessão em todas as consultas.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: shopping data api`.

## Task 7: Cliente da API e cópia local

**Files:**
- Create: `src/web/api.ts`, `src/web/localStore.ts`, `tests/web/localStore.test.ts`

**Interfaces:**
- Consumes: `Snapshot`, rotas da Task 6.
- Produces:
  - `class OfflineError extends Error`
  - `api.get<T>(path): Promise<T>` e `api.send<T>(method, path, body?): Promise<T>`; erro de rede lança `OfflineError`, 401 lança `UnauthorizedError`, 400 lança `ApiError` com a mensagem do servidor.
  - `loadLocalSnapshot(): Promise<Snapshot | null>`, `saveLocalSnapshot(s: Snapshot): Promise<void>`, `refreshSnapshot(): Promise<Snapshot>` (vai buscar à API, guarda e devolve; se offline devolve a cópia local).
  - `mutate<T>(method, path, body?): Promise<T>` que faz o pedido e depois `refreshSnapshot()`; offline lança `OfflineError` sem alterar a cópia local.

- [ ] **Step 1:** Escrever os testes com `fake-indexeddb` e `fetch` simulado: `guarda e lê o snapshot`; `refreshSnapshot offline devolve a cópia local`; `refreshSnapshot sem cópia e sem rede lança OfflineError`; `mutate offline lança OfflineError e não altera a cópia`; `mutate com sucesso atualiza a cópia`; `401 lança UnauthorizedError`.
- [ ] **Step 2:** Correr `npx vitest run --project web`. Esperado: FALHA.
- [ ] **Step 3:** Implementar `api.ts` e `localStore.ts` com a biblioteca `idb`.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: api client and local snapshot`.

## Task 8: Estrutura da app, login e PWA

**Files:**
- Create: `src/web/screens/LoginScreen.tsx`, `src/web/screens/SettingsScreen.tsx`, `public/manifest.webmanifest`, `public/icons/`, `tests/web/app.test.tsx`
- Modify: `src/web/App.tsx`, `src/web/main.tsx`, `vite.config.ts`

**Interfaces:**
- Consumes: `refreshSnapshot`, `loadLocalSnapshot`, `UnauthorizedError`.
- Produces: `App` com estado `{ snapshot, user, currentStoreId }` num contexto React (`useAppData()` devolve `{ snapshot, currentStoreId, setCurrentStoreId, reload }`) e navegação por quatro separadores: Lista, Comparar, Produtos, Definições. `currentStoreId` fica em `localStorage`. `SettingsScreen` gere lojas e tem o botão de sair. Manifesto com `display: "standalone"`, `lang: "pt-PT"`, ícones 192 e 512. Service worker (vite-plugin-pwa) guarda o shell da app e responde a navegações com `index.html`. Pedidos a `/api` e `/auth` não passam pela cache do service worker.

- [ ] **Step 1:** Escrever os testes: sem sessão e sem cópia local mostra o `LoginScreen` com o botão "Entrar com Google"; com cópia local e rede em baixo mostra os separadores e os dados locais; `UnauthorizedError` mostra o login; criar uma loja nas Definições chama `POST /api/stores`.
- [ ] **Step 2:** Correr `npx vitest run --project web`. Esperado: FALHA.
- [ ] **Step 3:** Implementar o contexto, os separadores, o login e as Definições. Configurar o manifesto e o service worker.
- [ ] **Step 4:** Correr os testes e `npm run build`. Esperado: PASSA e o build gera `manifest.webmanifest` e o service worker.
- [ ] **Step 5:** Commit `feat: app shell, login screen and pwa setup`.

## Task 9: Formulário de oferta

**Files:**
- Create: `src/web/components/OfferForm.tsx`, `tests/web/OfferForm.test.tsx`

**Interfaces:**
- Consumes: `parsePriceInput`, `pricePerBase`, `isUnitCompatible`, `mutate`, `useAppData`.
- Produces: `OfferForm({ product, offer?, onSaved, onCancel })`. Modos de preço selecionáveis: "Preço e embalagem", "Preço por kg/L", "Preço por unidade". Mostra o preço por unidade base calculado enquanto se escreve. Campos: loja (por omissão a loja atual), marca com sugestões das marcas já usadas no produto, tamanho e unidade (só unidades compatíveis com o produto), preço, nota 1 a 5, informação nutricional (opcional, recolhida por omissão), observações. O modo "Preço por unidade" só existe para produtos em unidades e usa tamanho 1 un.

- [ ] **Step 1:** Escrever os testes: escrever "0,95" e "500 g" mostra "1,90 €/kg"; "1,89" é aceite e "abc" mostra erro junto ao campo; as unidades `ml` e `l` não aparecem num produto de peso; a loja atual vem preenchida; ao gravar com falha de rede aparece "Sem ligação. Não foi possível gravar." e os campos mantêm o que foi escrito; marcas já usadas aparecem como sugestões; gravar uma oferta existente (marca com outras maiúsculas) mostra "Oferta atualizada" em vez de "Oferta criada".
- [ ] **Step 2:** Correr `npx vitest run --project web`. Esperado: FALHA.
- [ ] **Step 3:** Implementar o componente com poucos toques: teclado numérico (`inputmode="decimal"`) nos campos de preço e tamanho.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: offer form`.

## Task 10: Ecrãs Produtos e Comparar

**Files:**
- Create: `src/web/screens/ProductScreen.tsx`, `src/web/screens/CompareScreen.tsx`, `tests/web/compare-screen.test.tsx`

**Interfaces:**
- Consumes: `compareOffers`, `resolveChoice`, `OfferForm`, `mutate`, `useAppData`.
- Produces: `ProductScreen` com a lista de produtos (pesquisa por nome), criar produto (nome + tipo de unidade), detalhe com ofertas, adicionar ou editar oferta, botão "Escolher esta" por oferta e a opção "A mais barata de qualquer marca". `CompareScreen` com pesquisa de produto, alternância "Qualquer marca" e "Mesma marca" e seletor de marca (por omissão a marca da oferta escolhida, se existir). Cada linha mostra loja, marca, tamanho, preço da embalagem, preço por kg, L ou un, nota e data da atualização. A linha expande para mostrar a informação nutricional da oferta, quando existe.

- [ ] **Step 1:** Escrever os testes: ofertas aparecem ordenadas por preço por unidade; "Mesma marca" mostra só a marca escolhida; o seletor de marca começa na marca da oferta escolhida; produto sem ofertas mostra a mensagem "Ainda sem ofertas" e um botão para adicionar; "Escolher esta" chama `PUT /api/choices/:productId` com `kind:'offer'`.
- [ ] **Step 2:** Correr `npx vitest run --project web`. Esperado: FALHA.
- [ ] **Step 3:** Implementar os dois ecrãs.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: product and compare screens`.

## Task 11: Ecrã Lista

**Files:**
- Create: `src/web/screens/ListScreen.tsx`, `tests/web/list-screen.test.tsx`

**Interfaces:**
- Consumes: `groupList`, `resolveChoice`, `mutate`, `useAppData`.
- Produces: `ListScreen` com seletor da loja atual no topo, itens agrupados por `groupList`, cada item com nome, quantidade, loja e preço da escolha, caixa para marcar como comprado, adicionar produto (pesquisa) e botão "Limpar comprados". Itens do grupo "Sem loja definida" mostram um aviso "Escolher oferta" que abre o produto.

- [ ] **Step 1:** Escrever os testes: a loja atual aparece primeiro; muda ao trocar o seletor; item sem escolha vai para "Sem loja definida" com o aviso; marcar comprado chama `PATCH /api/list/:id`; "Limpar comprados" chama `DELETE /api/list/bought` e só os comprados desaparecem; offline, marcar mostra "Sem ligação" e o item não muda de estado.
- [ ] **Step 2:** Correr `npx vitest run --project web`. Esperado: FALHA.
- [ ] **Step 3:** Implementar o ecrã.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: shopping list screen`.

## Task 12: Configuração, deploy e verificação no telemóvel

**Files:**
- Create: `README.md`, `.dev.vars.example`
- Modify: `wrangler.jsonc`

**Interfaces:**
- Consumes: tudo o que está acima.
- Produces: instruções verificadas e um deploy a funcionar.

- [ ] **Step 1:** Executar `npm test` na raiz. Esperado: todos os projetos passam.
- [ ] **Step 2:** Confirmar nas páginas oficiais da Cloudflare que o plano grátis cobre Workers e D1 para este uso. Anotar no README.
- [ ] **Step 3:** Escrever o README com os passos: criar a D1 (`wrangler d1 create`), preencher o `database_id` em `wrangler.jsonc`, aplicar migrações (`wrangler d1 migrations apply`), criar as credenciais OAuth na Google Cloud (URI de redirecionamento `${APP_URL}/auth/google/callback`), definir `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (como segredos), `ALLOWED_EMAILS` e `APP_URL`, e fazer deploy com `wrangler deploy`.
- [ ] **Step 4:** Pedir ao Miguel as credenciais Google ou orientá-lo a criá-las, e fazer o deploy. Não guardar segredos no repositório.
- [ ] **Step 5:** Verificação manual no telemóvel, com o Miguel: entrar com Google; um email fora da lista é recusado; instalar no ecrã inicial e abrir como app; criar loja, produto e três ofertas em lojas diferentes; "Qualquer marca" e "Mesma marca" dão ordens corretas; escolher uma oferta; adicionar à lista e ver a loja certa; ligar o modo de avião e confirmar que lista e comparações abrem e que gravar mostra a mensagem de falta de ligação.
- [ ] **Step 6:** Commit `docs: setup and deploy instructions`.

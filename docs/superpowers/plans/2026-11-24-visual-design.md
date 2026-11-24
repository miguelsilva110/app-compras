# Design visual (etiqueta de prateleira) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar à app uma identidade visual própria (etiqueta de prateleira) com barras de preço em Comparar e cor por loja, sem mudar comportamento.

**Architecture:** Tokens de design em CSS (variáveis) com modo escuro, tipografia Barlow embutida, dois módulos puros e testados (`storeColor`, `priceBars`) e alterações de marcação nos ecrãs Comparar, Lista e Produtos. Uma script de capturas com Chrome e API simulada serve para rever o resultado.

**Tech Stack:** React, CSS puro, `@fontsource/barlow-condensed` e `@fontsource/barlow-semi-condensed`, `playwright-core` (só desenvolvimento, usa o Chrome instalado), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-24-design-visual-design.md`

## Global Constraints

- Sem alterações a `src/worker`, `src/shared` (exceto se uma função nova for puramente visual e viver em `src/web`), `migrations` nem à API.
- Interface em português de Portugal. Moeda euro.
- Alvos de toque de pelo menos 44x44 px, letra de pelo menos 16 px, contraste AA em claro e escuro, foco visível, `prefers-reduced-motion` respeitado.
- Amarelo `#FFD400` só para "Mais barata" e "Escolhida". Paleta: papel `#EEF1EC`, tinta `#17211B`, poupança `#1F7A4D`, aviso `#C23B22`, escuro `#101713`.
- Tipografia sem pedidos de rede em execução (fontes embutidas, só os pesos usados).
- A diferença de preço nunca depende só da cor: tem sempre texto.
- Os testes existentes (294) têm de continuar a passar.
- Evitar: fundo creme com serifa, preto com verde ácido, cartões iguais com a mesma sombra, gradientes, rótulos em maiúsculas espaçadas, setas nos botões, fade-in em tudo.

## Review Focus

- Preço por unidade igual em todas as ofertas: as barras não podem dividir por zero nem ficar todas a zero.
- Uma só oferta, ou preços muito diferentes (0,10 contra 9,99): a barra mínima continua legível.
- Nomes de loja com acentos e lojas apagadas: a cor da loja é estável e nunca lança erro.
- Contraste das cores das lojas sobre o papel e sobre a tinta, e do amarelo com a tinta.
- Letra grande do sistema (200%) e ecrã de 320 px: nada sobreposto nem cortado.

---

## File Structure

```
src/web/storeColor.ts            cor da loja a partir do id
src/web/priceBars.ts             proporção das barras e diferença para a mais barata
src/web/styles.css               tokens, claro/escuro, componentes (reorganizado em secções)
src/web/main.tsx                 importa as fontes
src/web/components/OfferRow.tsx  linha de oferta com barra e fita da loja
src/web/components/ListItemRow.tsx  linha da lista com fita da loja
src/web/screens/CompareScreen.tsx, ListScreen.tsx, ProductScreen.tsx, SettingsScreen.tsx, LoginScreen.tsx  ajustes de marcação
src/web/TabBar.tsx               ajustes visuais
index.html, public/manifest.webmanifest  theme-color e cores de fundo
scripts/shots.mjs                capturas a 390 px (claro e escuro) com API simulada
tests/web/storeColor.test.ts, tests/web/priceBars.test.ts
```

## Task 1: Cor da loja e proporção das barras (lógica pura)

**Files:**
- Create: `src/web/storeColor.ts`, `src/web/priceBars.ts`, `tests/web/storeColor.test.ts`, `tests/web/priceBars.test.ts`

**Interfaces:**
- Produces:
  - `storeColor(storeId: string): { hue: number; index: number }` onde `index` está em 0..7 e escolhe uma de 8 cores da paleta CSS `--store-0` a `--store-7`. Determinístico: o mesmo id dá sempre o mesmo resultado.
  - `priceBars(pricesPerBase: number[]): Array<{ ratio: number; deltaCents: number }>` na mesma ordem da entrada. `ratio` em (0,1], mínimo 0,18 para a barra se ler; a mais cara tem 1. `deltaCents` é a diferença para o mínimo (0 para o mínimo). Lista vazia devolve lista vazia. Valores não finitos ou menores ou iguais a 0 são tratados como "sem barra" (`ratio: 0.18`, `deltaCents: 0`) e nunca lançam erro.

- [ ] **Step 1:** Escrever os testes. `storeColor('abc')` é igual em duas chamadas; ids diferentes cobrem pelo menos 4 índices num conjunto de 40 ids; o índice está sempre em 0..7; id vazio não lança erro. `priceBars([75, 95, 79])` dá ratios `[75/95, 1, 79/95]` com mínimo 0,18, deltas `[0, 20, 4]`; `priceBars([100, 100])` dá ratios `[1, 1]` e deltas `[0, 0]`; `priceBars([10, 999])` tem o primeiro ratio igual a 0,18 (mínimo); `priceBars([])` é `[]`; `priceBars([0, 50])` e `priceBars([NaN, 50])` não lançam erro.
- [ ] **Step 2:** Correr `npx vitest run --project web tests/web/storeColor.test.ts tests/web/priceBars.test.ts`. Esperado: FALHA.
- [ ] **Step 3:** Implementar as duas funções. `storeColor` usa um hash simples e estável do id (por exemplo FNV-1a de 32 bits) módulo 8.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA.
- [ ] **Step 5:** Commit `feat: store color and price bar helpers`.

## Task 2: Tokens, tipografia e base visual

**Files:**
- Modify: `src/web/styles.css`, `src/web/main.tsx`, `index.html`, `public/manifest.webmanifest`, `package.json`
- Test: `tests/web/app.test.tsx` (os testes existentes continuam a passar)

**Interfaces:**
- Consumes: nada de código.
- Produces: variáveis CSS `--paper`, `--ink`, `--label` (amarelo), `--saving`, `--warn`, `--store-0` a `--store-7`, `--font-num` (Barlow Condensed) e `--font-ui` (Barlow Semi Condensed), em claro e escuro. Mantém os nomes que os ecrãs já usam (`--bg`, `--surface`, `--text`, `--muted`, `--border`, `--accent`, `--danger`, `--focus`) apontados para os novos valores, para não partir nada. Classe `.num` para números e preços em Barlow Condensed ExtraBold, com `font-variant-numeric: tabular-nums`.

- [ ] **Step 1:** Instalar `@fontsource/barlow-condensed` e `@fontsource/barlow-semi-condensed` e importar em `main.tsx` apenas os pesos usados (800 condensada; 400 e 600 semi-condensada, subset `latin` e `latin-ext` para acentos portugueses).
- [ ] **Step 2:** Reescrever as variáveis de `:root` e do bloco escuro com a paleta da spec. Cada cor de loja `--store-N` tem um valor para claro e outro para escuro, com contraste pelo menos 3:1 contra o fundo respetivo.
- [ ] **Step 3:** Aplicar `--font-ui` ao corpo e `.num` aos preços existentes sem mudar a estrutura. Atualizar `theme-color` em `index.html` e `theme_color`/`background_color` do manifesto.
- [ ] **Step 4:** Correr `npm test`, `npm run typecheck` e `npm run build`. Esperado: tudo verde, e o `dist/` não referencia nenhuma URL externa de fontes (`grep -r "fonts.googleapis" dist` não encontra nada).
- [ ] **Step 5:** Commit `feat: design tokens and embedded typography`.

## Task 3: Comparar com barras de preço

**Files:**
- Modify: `src/web/components/OfferRow.tsx`, `src/web/screens/CompareScreen.tsx`, `src/web/styles.css`
- Test: `tests/web/compare-screen.test.tsx`

**Interfaces:**
- Consumes: `priceBars`, `storeColor` (Task 1), `compareOffers`, `formatEuro`.
- Produces: `OfferRow` aceita `bar?: { ratio: number; deltaCents: number }` e `storeIndex?: number`. A linha da mais barata é a etiqueta amarela com o preço em `.num` grande. As outras têm uma barra proporcional (largura por `ratio`) e o texto `+0,20 €/L` (diferença com `formatEuro` e o sufixo da unidade). A fita lateral usa `--store-N`. A barra é decorativa (`aria-hidden`); o texto da diferença é o que o leitor de ecrã lê. Os textos "Mais barata" e "Escolhida" mantêm-se.

- [ ] **Step 1:** Escrever os testes: a linha mais barata mostra o preço grande e "Mais barata"; as outras mostram `+0,20 €/L` (valores do cenário do teste existente); duas ofertas com o mesmo preço por unidade mostram ambas diferença `+0,00` ou nenhuma diferença, sem erro; com uma só oferta não há texto de diferença; em "Mesma marca" as barras e a diferença usam só as ofertas filtradas.
- [ ] **Step 2:** Correr `npx vitest run --project web tests/web/compare-screen.test.tsx`. Esperado: FALHA nos testes novos.
- [ ] **Step 3:** Implementar as alterações de marcação e o CSS das barras. O comprimento vem de uma variável CSS `--ratio` definida em linha, e a animação de largura (se existir) só corre quando o utilizador muda de modo e é desligada por `prefers-reduced-motion`.
- [ ] **Step 4:** Correr os testes. Esperado: PASSA, incluindo os 294 anteriores.
- [ ] **Step 5:** Commit `feat: price bars in compare screen`.

## Task 4: Lista, Produtos, formulários e barra de separadores

**Files:**
- Modify: `src/web/components/ListItemRow.tsx`, `src/web/screens/ListScreen.tsx`, `src/web/screens/ProductScreen.tsx`, `src/web/components/ProductDetail.tsx`, `src/web/components/OfferForm.tsx`, `src/web/screens/SettingsScreen.tsx`, `src/web/screens/LoginScreen.tsx`, `src/web/TabBar.tsx`, `src/web/styles.css`
- Test: os testes existentes dos ecrãs

**Interfaces:**
- Consumes: `storeColor`, tokens da Task 2.
- Produces: fita da cor da loja nas linhas da lista, nos grupos por loja e nas ofertas de Produtos; preço por unidade em `.num`; grupo da loja atual com cabeçalho fixo (`position: sticky`) abaixo do seletor; barra de separadores com o separador ativo marcado por mais do que cor (peso e sublinhado); ecrã de login com a identidade nova. Nenhum comportamento muda: os mesmos nomes acessíveis e papéis nos testes.

- [ ] **Step 1:** Aplicar a fita de loja e `.num` em `ListItemRow`, nos cabeçalhos de grupo de `ListScreen` e nas linhas de `ProductDetail`. Cabeçalho fixo para o grupo "(aqui)".
- [ ] **Step 2:** Rever formulários, botões, avisos, estados vazios, `TabBar`, `SettingsScreen` e `LoginScreen` com os tokens novos (um só estilo de botão principal, um secundário, um perigoso; raios coerentes).
- [ ] **Step 3:** Correr `npm test`, `npm run typecheck`, `npm run build`. Esperado: tudo verde (nenhum teste existente foi alterado, salvo seletores por classe se existirem; dizer quais no relatório).
- [ ] **Step 4:** Commit `feat: apply shelf-label look to list, products and forms`.

## Task 5: Capturas de verificação e correção do que a vista mostrar

**Files:**
- Create: `scripts/shots.mjs`, `scripts/shots-fixture.json`
- Modify: `package.json` (script `shots`, devDependency `playwright-core`), ficheiros de estilo conforme as capturas

**Interfaces:**
- Consumes: o `dist/` compilado e o Chrome instalado (`/Applications/Google Chrome.app`).
- Produces: `npm run shots` serve o `dist/` localmente, abre a app a 390x844 em claro e escuro, simula `/api/me` e `/api/snapshot` com dados de exemplo (3 lojas, leite com 3 ofertas, ovos, uma lista com itens de lojas diferentes, itens comprados) e grava PNG em `shots/` (ignorada pelo git) dos ecrãs Lista, Comparar (Qualquer marca e Mesma marca), Produtos, detalhe de produto, formulário de oferta e Definições. Não envia nada para fora e não usa credenciais.

- [ ] **Step 1:** Escrever o `scripts/shots.mjs` com `playwright-core` e `channel: 'chrome'`, interceptando `/api/*` e `/auth/*`. Adicionar `shots/` ao `.gitignore`.
- [ ] **Step 2:** Correr `npm run build && npm run shots`. Esperado: PNG criados para todos os ecrãs, nos dois modos.
- [ ] **Step 3:** Ler cada PNG e verificar contra a spec: barras legíveis, mais barata clara, fita de loja visível, nada cortado ou sobreposto, texto de pelo menos 16 px, contraste. Corrigir o CSS no que falhar e repetir até limpo. Repetir a captura Comparar com 320 px de largura e com o tamanho de letra a 200% e corrigir quebras.
- [ ] **Step 4:** Correr `npm test`, `npm run typecheck`, `npm run build`. Esperado: verde.
- [ ] **Step 5:** Commit `feat: screenshot script and visual fixes`.

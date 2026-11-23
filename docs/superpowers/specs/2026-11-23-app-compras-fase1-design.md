# App de compras: desenho da fase 1

Data: 2026-11-23. Idioma da app: português de Portugal. Moeda: euro.

Legenda: "(decisão do Miguel)" foi dito por ele. "(minha escolha)" foi escolha de quem escreveu este documento e pode ser alterada.

## Intenção e porquê

O Miguel faz compras em várias lojas (Continente, Lidl, Mercadona, etc.) e quer saber onde compensa comprar cada produto. Para isso regista o mesmo produto em cada loja com preço, informação nutricional e uma nota de qualidade dele. A lista de compras diz o que comprar e onde, com base nas escolhas que ele já fez.

Uso principal (decisão do Miguel): no supermercado, no telemóvel. Ele vê a lista e, para um produto que tem na mão, vê a comparação com o que registou antes.

Produto final (decisão do Miguel): site para telemóvel que se instala pelo navegador e se comporta como app (PWA). Alojamento grátis ou barato, com base de dados.

## Fases

1. **Fase 1 (este documento):** login Google, produtos, ofertas, comparação, escolha e lista de compras. Sem IA.
2. **Fase 2 (fora deste documento):** ligar uma IA (Gemini, Claude ou GPT, com chave do próprio utilizador) para preencher ofertas a partir de fotos de rótulos e preços, e extrair informação nutricional.
3. **Mais tarde (a pensar ainda):** partilhar a lista com outra pessoa por email, e gerar listas a partir de um plano nutricional lido por IA.

A fase 1 deve deixar a base preparada para as fases seguintes (cada registo pertence a um utilizador), sem construir nada delas.

## Objetivos da fase 1

- Instalar no telemóvel e abrir como app.
- Entrar com conta Google.
- Criar lojas e produtos genéricos (por exemplo "Leite meio-gordo").
- Registar ofertas de um produto numa loja: marca, tamanho da embalagem, preço, informação nutricional, nota de qualidade.
- Comparar as ofertas de um produto, em dois modos: "Qualquer marca" (todas as ofertas do produto) e "Mesma marca" (só ofertas dessa marca, loja a loja). Ordenar por preço por kg, por L ou por unidade.
- Escolher a oferta preferida de um produto.
- Fazer uma lista de compras de produtos. Cada item mostra a loja onde comprar, segundo a escolha. Os itens da loja onde o Miguel está aparecem primeiro.
- Marcar itens como comprados.
- Consultar lista e comparações com pouco sinal.

## Não objetivos

- IA de qualquer tipo, upload de fotos, leitura de códigos de barras.
- Partilhar listas ou ter mais de uma pessoa a ver os mesmos dados.
- Plano nutricional.
- Gravar alterações sem rede (só a leitura funciona offline).
- Histórico de preços. Guarda-se apenas a data da última atualização de cada oferta.
- Outras línguas ou moedas.

## Anti-objetivos (falha mesmo que tecnicamente funcione)

- Registar uma oferta no supermercado ser lento ou obrigar a muitos toques. A introdução de preço deve ser rápida.
- Os números de comparação estarem errados por unidades mal convertidas.
- Qualquer pessoa com conta Google poder entrar e ocupar a base de dados (ver "Acesso").

## Restrições

- Alojamento e base de dados com plano grátis ou muito barato.
- Telemóvel primeiro. O ecrã é pequeno e usa-se com uma mão.
- Deve continuar a funcionar com sinal fraco para leitura.

## Abordagens consideradas

| Abordagem | Resumo | Prós | Contras |
|---|---|---|---|
| **A. Cloudflare Workers + D1** | Um só serviço para app e API, base SQLite | Mais simples, um só fornecedor, plano grátis | Preso ao Cloudflare (a D1 é SQLite, por isso migrar dados é fácil) |
| B. Cloudflare Pages + Supabase | Postgres com login Google incluído | Menos código de login | Dois fornecedores. Projetos grátis pausam após uma semana sem uso |
| C. Base local no telemóvel com sincronização | Funciona sem rede | Offline completo | Sincronização e partilha ficam difíceis |
| D. Vercel + Neon (Postgres) | App e API na Vercel, Postgres na Neon | Postgres padrão, muita documentação | Dois fornecedores, limites grátis podem mudar |

O Miguel escolheu a A, Cloudflare (decisão do Miguel). Chegou a ponderar a D, depois de pedir alternativas, mas voltou ao Cloudflare. Também se consideraram Netlify, Render, Fly.io, Firebase e Turso. Os limites dos planos grátis não foram confirmados nas páginas oficiais. Quem construir deve confirmá-los antes de criar conta.

## Desenho

### Escolhas técnicas (minha escolha)

- Um só projeto Cloudflare Workers, em TypeScript. Os ficheiros estáticos da app são servidos pelo próprio Worker e a API corre no mesmo Worker (Hono).
- App de cliente em React com Vite, sem renderização no servidor. Lista, comparar e produto leem de uma cópia local dos dados no telemóvel (IndexedDB) e sincronizam com a API quando há rede. Isto serve a leitura offline. Escolhi isto em vez de Next.js porque o Next.js no Cloudflare exige um adaptador extra e esta app não precisa de renderização no servidor.
- Base de dados D1 (SQLite), acedida com Drizzle ORM.
- Login Google por OAuth no Worker (por exemplo com a biblioteca Arctic), com sessão em cookie guardada na D1. O Auth.js não foi escolhido por estar mais ligado ao Next.js.
- PWA: manifesto e service worker. O service worker guarda a aplicação e as últimas listas e comparações lidas, para leitura offline.
- Interface em português de Portugal, pensada para ecrã de telemóvel.

### Modelo de dados

Todas as tabelas têm `user_id`, para preparar partilha futura.

- **Loja:** nome.
- **Produto:** nome genérico, por exemplo "Leite meio-gordo". Tem um tipo de unidade base: peso (kg), volume (L) ou unidades.
- **Oferta:** produto, loja, marca (pode ser marca branca), quantidade da embalagem com a unidade (g, kg, ml, L ou un), preço da embalagem, preço por unidade base (calculado e guardado), informação nutricional (por 100 g ou 100 ml: energia, lípidos, saturados, hidratos, açúcares, fibra, proteína, sal), nota de qualidade de 1 a 5, observações, data da última atualização.
- **Escolha:** por produto, uma de duas formas: uma oferta concreta (por exemplo "Mimosa no Continente"), ou "a mais barata de qualquer marca" (esta segunda forma é minha escolha, para o caso de o Miguel não querer fixar marca).
- **Item da lista:** produto, quantidade, marcado como comprado.

### Preços

Três formas de introduzir o preço:

1. Preço da embalagem e tamanho. A app calcula o preço por kg, L ou unidade.
2. Preço já por kg ou L, sem tamanho de embalagem.
3. Preço por unidade.

Os valores de comparação são sempre por unidade base do produto. Uma oferta cuja unidade não é compatível com a do produto (por exemplo, litros num produto medido em kg) deve ser rejeitada na introdução.

### Ecrãs principais

- **Lista:** itens agrupados por loja, com a loja atual em primeiro lugar. Cada item mostra a escolha e o preço.
- **Comparar:** pesquisa de produto, ofertas ordenadas por preço por unidade base, com nota, marca e nutrição. Alternância entre "Qualquer marca" e "Mesma marca".
- **Produto:** ofertas, edição, escolha preferida.
- **Lojas e definições:** gerir lojas e conta.

### Acesso

Só podem entrar os emails indicados numa lista configurada no servidor (minha escolha). Quem entra com Google mas não está na lista é recusado. Na fase 1 há um só utilizador previsto.

### Offline

Leitura offline da aplicação, da lista e das comparações já abertas. Criar ou alterar dados exige rede e mostra uma mensagem clara se falhar.

## Decisões do Miguel após a revisão

- **Unidades:** cada produto tem uma unidade fixa (kg, L ou unidades) e ofertas com outra unidade são rejeitadas. Ovos e fruta à peça comparam-se por unidade ou por dúzia, nunca ao kg.
- **Promoções:** um só preço por oferta. Numa promoção, atualiza-se o preço e a data.
- **Listas:** uma só lista permanente, com botão "limpar comprados" no fim de cada ida às compras.

## Decisões menores (minha escolha, resultado da revisão do documento)

- **"Mesma marca":** o utilizador escolhe a marca num seletor com as marcas que existem nesse produto. Por omissão aparece a marca da oferta escolhida, se houver. A marca é texto livre, guardado sem espaços nas pontas e comparado sem distinguir maiúsculas. Ao escrever, a app sugere marcas já usadas.
- **Item da lista sem escolha, ou com "mais barata" e sem ofertas:** vai para um grupo "Sem loja definida", com um aviso para escolher. A regra "mais barata de qualquer marca" avalia-se na altura da leitura, não fica guardada.
- **Ofertas repetidas:** a combinação produto + loja + marca + tamanho da embalagem é única. Se já existe, a app abre essa oferta para atualizar o preço, em vez de criar outra.
- **Lista de emails permitidos:** variável de ambiente do Worker. Mudá-la exige novo deploy.
- **Offline:** ao abrir a app com rede, guarda-se uma cópia de todos os produtos, ofertas, escolhas e da lista. Não depende de o Miguel ter aberto cada página antes.

## Deixado ao construtor

- Estrutura de pastas, nomes de ficheiros, bibliotecas de interface e testes.
- Aspeto visual, dentro das indicações para telemóvel.
- Regras de arredondamento e formato dos preços.
- Configuração do Cloudflare (Worker e D1) e das credenciais Google.
- Como o Miguel indica a loja onde está (seletor simples, por exemplo).

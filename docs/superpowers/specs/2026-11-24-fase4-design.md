# App de compras: fase 4 (fotos, partilha do grupo, sugestões)

Data: 2026-11-24. Base: `feat/fase3` (PR 3 aberto). Ordem de construção: fotos, partilha, sugestões. Cada parte tem o seu plano.

## Decisões do utilizador
- **Partilha:** convite sem envio de email. A pessoa convidada entra com o email dela na conta Google. Opção de adicionar e remover. Uso para compras de casa. Os emails convidados passam a poder entrar na app sem mexer em `ALLOWED_EMAILS`. Regras de grupo aprovadas (abaixo).
- **Sugestões:** regras sem IA como base. IA opcional por cima, que só pode sugerir produtos que já existem.
- **Fotos:** miniaturas guardadas na D1.

## Parte A: fotos dos produtos

**Armazenamento.** Tabela `product_photos(product_id PK → products ON DELETE CASCADE, group_id, mime, data BLOB, updated_at)`. A foto não entra no snapshot. O produto ganha `photoVersion: string | null` (o `updated_at` da foto), para saber se existe e para invalidar a cache.

**API.**
- `PUT /api/products/:id/photo` com `{ mime: 'image/jpeg' | 'image/webp', data: base64 }`. Máximo de 150 000 caracteres de base64. Substitui a foto existente. Resposta `{ ok, photoVersion }`.
- `GET /api/products/:id/photo` devolve os bytes com o `Content-Type` e `Cache-Control: private, max-age=31536000, immutable`. O ecrã pede com `?v=<photoVersion>`. 404 se não existir ou for de outro grupo.
- `DELETE /api/products/:id/photo`.
- Juntar produtos: se a origem tem foto e o destino não, a foto passa para o destino.

**App.**
- A foto é reduzida no telemóvel para 256 px de lado maior, JPEG com qualidade 0,8 (cerca de 15 KB).
- `ProductIcon` mostra a foto (círculo de 32 px) se existir, senão o emoji. Em Produto, a foto aparece maior.
- Em "Categoria e ícone" do produto: "Tirar ou escolher foto" (campo de ficheiro, câmara ou galeria) e "Remover foto".
- Na leitura de um rótulo por IA, a mesma foto pode ficar como foto do produto, com uma opção explícita ("Usar também como foto do produto"), se o produto ainda não tiver.
- O service worker guarda as fotos já vistas (`CacheFirst`, até 500), para aparecerem sem rede.

## Parte B: partilha do grupo

**Modelo.** Um utilizador pode estar em mais de um grupo (o próprio e o de quem o convidou). O grupo ativo é o de papel `member`, se existir, senão o próprio. Todos os membros editam tudo. A chave de IA continua pessoal.

**Tabela nova.** `group_invites(id, group_id, email, invited_by, created_at)`, único por `(group_id, email)`. Email em minúsculas.

**Quem pode entrar na app.** Passa a ser: está em `ALLOWED_EMAILS`, **ou** tem um convite pendente, **ou** é membro (`member`) de um grupo. Isto vale no login e em cada pedido. Quem é removido de um grupo e não está em `ALLOWED_EMAILS` perde o acesso e a sessão é terminada.

**Aceitar.** No login, se existe convite para o email: cria a pertença `member`, apaga o convite. O grupo próprio só é criado se a pessoa ficar sem nenhuma pertença.

**API** (`/api/group`):
- `GET /` devolve o grupo ativo, o papel de quem pede, os membros (nome, email, papel) e os convites pendentes.
- `POST /invites { email }`, só o dono. Valida o email. Recusa se já for membro (409), se já houver convite (409), ou se houver 10 convites pendentes (400).
- `DELETE /invites/:id`, só o dono.
- `DELETE /members/:userId`, só o dono. Não pode remover o próprio dono. Termina as sessões da pessoa removida.
- `POST /leave`, para membros. O dono não pode sair (400).

**Dados.** Quando alguém sai ou é removido, o que criou continua no grupo. Os dados do grupo próprio dessa pessoa ficam guardados à parte e voltam a aparecer se voltar a esse grupo.

**Interface.** Em Definições, secção "Grupo": lista de membros, convites pendentes com "Cancelar", campo de email com "Convidar", "Remover" por membro (dono) e "Sair do grupo" (membro). Texto a avisar: a pessoa tem de estar como utilizador de teste na consola Google, e ao aceitar passa a ver o teu grupo e deixa de ver o dela (que fica guardado).

**Segurança.** Só o dono convida e remove. Emails normalizados. Convites e membros só visíveis para membros do grupo. Termina a sessão ao perder o acesso.

**Fora de âmbito.** Link de convite. Envio de email. Mais de um dono. Escolher o grupo ativo na interface.

**Chave de `choices`.** A chave primária `(user_id, product_id)` não precisa de ser refeita: o upsert usa `(group_id, product_id)`, por isso um segundo membro atualiza a mesma linha. O plano inclui um teste com dois membros para confirmar.

## Parte C: sugestões de lista

**Regras (sem IA).** A partir do histórico de compras (`purchases`), por produto: intervalo habitual entre compras (mediana), quantidade típica (mediana) e data da última compra. O utilizador escolhe "compras para N dias". Um produto é sugerido se `última compra + intervalo ≤ hoje + N dias`. Quantidade: `round(quantidade típica × N / intervalo)`, mínimo 1. Produtos com menos de 2 compras não são sugeridos. Cada sugestão mostra o motivo ("compras de 5 em 5 dias, última há 4 dias"). Produtos já na lista não são sugeridos. A lógica é uma função pura em `src/shared`.

**IA opcional.** Botão "Pedir à IA para rever". Envia só nomes de produto, datas, quantidades e a lista sugerida (sem preços nem fotos). A resposta pode **ajustar quantidades, remover sugestões e acrescentar produtos que já existem na app**. O servidor recusa qualquer produto cujo id não exista, e descarta quantidades inválidas. Avisa que o histórico vai ao fornecedor.

**Interface.** Ecrã "Compras para N dias" aberto a partir da Lista. Marcas cada sugestão, e "Adicionar à lista" junta as marcadas. Nada é gravado sem confirmação.

**Fora de âmbito.** Plano nutricional.

## Restrições
Mesmas da fase 3: texto em pt-PT, migrações só aditivas, sem dependências novas, nunca tocar em `.dev.vars`, sem capturas de ecrã, sem revisão final (pedido do utilizador para poupar tokens).

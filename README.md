# Compras

[Versão em português](README.pt.md)

Installable web app (PWA) for comparing product prices across stores and building the shopping list. Each product has offers in several stores; the app sorts them by unit price, with an "Any brand" or "Same brand" option, and the shopping list shows which store to buy each product in. The list and the comparisons open without an internet connection; saving changes needs a connection.

Stack: Cloudflare Workers (API in Hono) + D1 (SQLite) + static files served by the same Worker, with a React UI. Sign-in is with Google, and only the emails in `ALLOWED_EMAILS` get in.

The UI is in Portuguese. Button and screen names below are quoted as they appear in the app.

## Local development

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create the local variables file from the example (`.dev.vars` is in `.gitignore`) and fill in the values:

   ```sh
   cp .dev.vars.example .dev.vars
   ```

   Variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAILS` (comma-separated emails) and `APP_URL` (`http://localhost:8787` locally). For sign-in to work locally you need a Google OAuth client with the redirect URI `http://localhost:8787/auth/google/callback` (see deploy step 6). Sign-in on `http://localhost` has not been verified end to end yet (the OAuth flow cookies have the `Secure` flag); local startup, `/api/health`, `/api/me` and the `/auth/google` redirect have been verified.

3. Apply the migration to the local database:

   ```sh
   npx wrangler d1 migrations apply app-compras --local
   ```

4. Build the UI and start the local Worker:

   ```sh
   npm run build
   npm run dev:worker
   ```

   The app runs at http://localhost:8787. Re-run `npm run build` when the UI changes, because the Worker serves the `dist/` folder.

5. Tests and type checking:

   ```sh
   npm test
   npm run typecheck
   ```

## Cloudflare free plan

Checked on 2026-11-23 on Cloudflare's official pages:

- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/platform/limits/

Workers Free limits that matter for a single-user app:

| Resource | Free plan limit |
| --- | --- |
| Worker requests | 100,000 per day (resets at 00:00 UTC) |
| Static asset requests | Free and unlimited |
| CPU time | 10 ms per request |
| D1: rows read | 5 million per day |
| D1: rows written | 100,000 per day |
| D1: storage | 5 GB per account (500 MB max per database) |
| D1: databases | 10 per account |
| D1: queries per Worker request | 50 |

Conclusion: the free plan covers this use. Requests for the UI (HTML, JavaScript, icons) are static assets and don't count toward the 100,000 daily requests; only requests to `/api/*` and `/auth/*` count. If Worker requests go over 100,000 in a day, the Worker returns error 1027 until 00:00 UTC. In D1, if the account hits the daily rows read or written limit, queries stop running and the D1 API returns errors saying the daily limit was exceeded; D1 daily limits reset at 00:00 UTC.

These values can change, so confirm them on the pages above before relying on them.

## Deploy (for the app owner)

None of this is done yet: the `database_id` in `wrangler.jsonc` is a placeholder, and there are no Google credentials or published Worker.

Before starting, install dependencies with `npm install` (if you haven't already).

1. Sign in to Cloudflare and create the D1 database:

   ```sh
   npx wrangler login
   npx wrangler d1 create app-compras
   ```

   `wrangler` may ask whether to write the database binding to the config file. Answer no: the `DB` binding already exists in `wrangler.jsonc`.

2. Copy the returned `database_id` into `d1_databases[0].database_id` in `wrangler.jsonc`, replacing the placeholder (`00000000-0000-0000-0000-000000000000`).

3. Apply the migrations to the remote database:

   ```sh
   npx wrangler d1 migrations apply app-compras --remote
   ```

4. Deploy once to get the Worker URL (sign-in doesn't work yet at this point):

   ```sh
   npm run deploy
   ```

   `npm run deploy` builds the UI (`npm run build`) before calling `wrangler deploy`. `wrangler` prints the URL, which looks like `https://app-compras.<subdomain>.workers.dev`.

5. In `wrangler.jsonc`, replace `vars.APP_URL` (`http://localhost:8787`, marked as a placeholder) with the Worker URL, without a trailing slash. `APP_URL` and the redirect URI registered with Google (step 6) must match exactly, including `https://` and no trailing slash; if they differ, sign-in fails.

6. Create the OAuth credentials in Google Cloud (https://console.cloud.google.com/):
   1. Create or pick a project.
   2. Under "APIs & Services", configure the OAuth consent screen (type "External", with your email as a test user, or "Internal" if you use Google Workspace). With type "External" in testing mode, only the listed test users can sign in; Google blocks other accounts before the app is called. To check that "an email not on the list is refused", add a second Gmail account as a test user here, but do **not** include it in `ALLOWED_EMAILS`.
   3. Under "Credentials", create an "OAuth client ID" of type "Web application".
   4. Under "Authorized redirect URIs", add:
      - `${APP_URL}/auth/google/callback`, for example `https://app-compras.<subdomain>.workers.dev/auth/google/callback` (must match the Worker's `APP_URL` exactly)
      - `http://localhost:8787/auth/google/callback` (local development)
   5. Save the client ID and client secret. Don't put them in the repository.

7. Set the Worker secrets (each command prompts for the value):

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put ALLOWED_EMAILS
   ```

   `ALLOWED_EMAILS` is a comma-separated list of emails, for example `me@gmail.com,another.person@gmail.com`. It isn't in `vars` in `wrangler.jsonc` so it doesn't clash with the secret of the same name.

8. Do the final deploy with the correct `APP_URL`:

   ```sh
   npm run deploy
   ```

### Checking on a phone

Open the Worker URL on a phone and confirm, in order:

- [ ] Sign in with Google.
- [ ] An email not on the list is refused (use a second account that is a Google test user but isn't in `ALLOWED_EMAILS`; see step 6.2).
- [ ] Install to the home screen and open it as an app.
- [ ] Create a store, a product and three offers in different stores.
- [ ] "Qualquer marca" (Any brand) and "Mesma marca" (Same brand) give the right order.
- [ ] Pick an offer.
- [ ] Add it to the list and see the right store.
- [ ] Turn on airplane mode: the list and comparisons open, and saving shows the no-connection message.

## Privacy and AI

The app's data (stores, products, offers, list) is stored in the D1 database in your Cloudflare account and in a local copy on the phone; Google only receives the sign-in request. The AI features below are optional: nothing is sent to an AI provider unless you configure one in Settings and use those features.

## Phase 2: AI to read photos

1. Generate the secret that encrypts the AI keys and store it:
   - Local: `openssl rand -base64 32` and put the result in `AI_KEY_SECRET` in `.dev.vars`.
   - Production: `npx wrangler secret put AI_KEY_SECRET`.
   If you lose it, the stored keys can no longer be read and you have to enter them again.
2. Apply the migration: `npx wrangler d1 migrations apply app-compras --local` (and `--remote` in production).
3. In Settings ("Definições"), pick the provider (Gemini, Claude or GPT), the model, and paste the API key. The key is never sent back to the phone.
4. In the offer form, "Preencher com foto (IA)" (Fill from photo) opens the camera, reads the photo and fills in brand, price, size and nutrition. Always check the values before saving.

The photo is resized on the phone (1280 px, JPEG) and sent to the provider you chose. The default model names may go out of date: if the provider rejects them, type another one in Settings.

## Phase 3: groups, categories, history and icons

What changed:
- **Groups:** data (stores, products, offers, choices, list) now belongs to a group. Each person has their own group, created on first sign-in. Migration `0002` creates a group for each existing user and links the data.
- **Categories:** six starter categories, editable in Settings. Each product has a category and an emoji. The List can be grouped by store or by category.
- **Names and merging:** duplicate names (ignoring case and accents) are refused. In Product, "Juntar com outro produto…" (Merge with another product) moves offers, choice, list items and purchases to the target product.
- **Price history:** every price change on an offer is recorded. The offer shows up/down and a chart.
- **Purchase history:** "Concluir compras" (Finish shopping) on the List records the purchase and clears the checked items. The History tab needs a connection.
- **Emoji:** picked by you, or suggested by the AI if it's set up.

### Before upgrading a database with data

Make a backup, because migration `0002` changes every data table:

```sh
npx wrangler d1 export app-compras --local --output backup-YYYY-MM-DD.sql
npx wrangler d1 export app-compras --remote --output backup-YYYY-MM-DD.sql
```

Then apply the migrations (`0002` to `0005`):

```sh
npx wrangler d1 migrations apply app-compras --local
npx wrangler d1 migrations apply app-compras --remote
```

Apply the remote migrations before deploying the new code. A group created by the old code after migration `0003` would have no starter categories.

## Phase 4: photos, group sharing and suggestions

- **Product photos:** 256 px thumbnails stored in D1 (`product_photos` table). In Product, "Categoria e ícone" (Category and icon) lets you take, replace or remove the photo. Photos already seen are cached on the phone and show without a network. When reading a label with AI, you can also use the photo for the product.
- **Group sharing:** in Settings, "Grupo". The owner invites by email (the app doesn't send emails: tell the person yourself). Someone with a pending invite signs in with that email's Google account, **without needing to be in `ALLOWED_EMAILS`**. The invite isn't accepted automatically: Settings shows "X invited you" with **Accept** and **Decline**. After accepting, they see your group instead of theirs (which is kept). All members can edit everything. Only the owner invites and removes (up to 10 pending invites). Someone who leaves or is removed and isn't in `ALLOWED_EMAILS` loses access.
  - The invited person must be a test user in the Google console (Google Auth Platform, Audience) while the app is in testing mode.
  - `ALLOWED_EMAILS` is still the list of people who can use the app on their own (the owner, you).
- **Shopping suggestions:** on the List, "Sugestões de compras" (Shopping suggestions). You say how many days to plan for and the app suggests what you usually buy, based on history (usual interval and quantity, at least 2 purchases per product). Optionally, "Pedir à IA para rever" (Ask the AI to review) sends the provider the names, dates and quantities; it only accepts products that already exist.

New migrations: `0006_product_photos` and `0007_group_invites`. Apply them before deploying:

```sh
npx wrangler d1 migrations apply app-compras --local
npx wrangler d1 migrations apply app-compras --remote
```

## Phase 5: prices, history, barcodes, discounts and spending

- **Stale prices:** after 60 days without recording or editing an offer, "⚠ price from N months ago" appears in Compare, Product and List. On the List, with "Estou em" (I'm at) set to that store, "Confirmar preço" (Confirm price) records the same price with today's date. It doesn't change the order or the "cheapest" choice.
- **Undo and fix:** after "Concluir compras", "Desfazer" (Undo) shows for 15 seconds. In History, each trip has "put back on the list" and "delete purchase", and each line has "fix" (store, price paid, quantity) and "delete".
- **Barcode (optional):** in the offer form, "Código de barras (opcional)". You type the code or scan it with the camera. The app queries Open Food Facts (through the server) and fills in brand, size and nutrition per 100 g/ml. If the code doesn't exist or the service fails, you fill it in by hand or from a photo. Scanning uses Chrome/Android's native `BarcodeDetector` and, where it doesn't exist (Safari on iPhone), the `barcode-detector` library (ZXing in WebAssembly, ~900 KB, only downloaded when you open the camera). Coverage of Portuguese products in Open Food Facts hasn't been checked.
- **Store discount:** in Settings, each store can have a discount on the whole purchase (percentage, optional end date, note). On the List, "Compensa fazer tudo numa loja?" (Is it worth buying everything in one store?) compares "everything in the discounted store" with "split across stores" using the items still to buy. The discount doesn't change offer prices, the per-product comparison or the "cheapest" choice.
- **Spending summary:** in History, "Resumo de gastos" (Spending summary) shows, per month (last 12), the total and the split by category and by store. It only counts lines with a price.

New migration: `0008_store_discount` (additive).

## Deploy with migrations

`npm run deploy` exports the remote database to `backups/` (outside git), applies the remote migrations and only then deploys the code. The migrations are additive, so the old code keeps working between the two steps. To deploy only the code: `npm run deploy:code`. This script hasn't been run against Cloudflare yet: on the first deploy, check whether the migrations command asks for confirmation.

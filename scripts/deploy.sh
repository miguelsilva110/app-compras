#!/bin/sh
set -e
mkdir -p backups
stamp=$(date +%Y-%m-%d-%H%M%S)
echo "A exportar a base remota para backups/remote-$stamp.sql"
npx wrangler d1 export app-compras --remote --output "backups/remote-$stamp.sql"
echo "A aplicar migrações remotas"
npx wrangler d1 migrations apply app-compras --remote
npm run deploy:code

#!/usr/bin/env bash
set -euo pipefail

# Builds ONLY the safe public static files for Cloudflare Pages.
# Never copies server.mjs, native/, .env, SQLite data, or docs.
rm -rf dist
mkdir -p dist/assets dist/crm

cp index.html dist/index.html
cp _headers dist/_headers
cp -r assets/* dist/assets/
cp crm/embed.js dist/embed.js
cp crm/app/* dist/crm/

# Avoid a 404 if someone builds before copying supabase-config.example.js
if [ ! -f dist/crm/supabase-config.js ] && [ -f dist/crm/supabase-config.example.js ]; then
  cp dist/crm/supabase-config.example.js dist/crm/supabase-config.js
fi

echo "Built Cloudflare Pages output in ./dist"
find dist -maxdepth 3 | sort

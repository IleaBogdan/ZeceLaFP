#!/usr/bin/env bash
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN secret is required}"

API="https://api.cloudflare.com/client/v4"
PROJECT="${PAGES_PROJECT_NAME:-zecelafp}"
BRANCH="${DEPLOY_BRANCH:-master}"
ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}" 
COMPAT_DATE="${PAGES_COMPATIBILITY_DATE:-2026-08-04}"

cf() {
  curl -sS \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    -H "Content-Type: application/json" \
    "$@"
}

if [ -z "${ACCOUNT_ID}" ]; then
  echo "Looking up Cloudflare account id..."
  ACCOUNT_ID=$(cf "${API}/accounts?per_page=1" | jq -r '.result[0].id // empty')
fi
if [ -z "${ACCOUNT_ID}" ]; then
  echo "::error::Could not determine Cloudflare account id. Set the CLOUDFLARE_ACCOUNT_ID secret."
  exit 1
fi

STATUS=$(curl -sS -o /tmp/pages-project.json -w '%{http_code}' \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  "${API}/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}")

if [ "${STATUS}" = "404" ]; then
  echo "Pages project '${PROJECT}' not found, creating it..."
  BODY=$(jq -n --arg name "${PROJECT}" --arg branch "${BRANCH}" --arg date "${COMPAT_DATE}" '{
    name: $name,
    production_branch: $branch,
    deployment_configs: {
      production: {
        compatibility_date: $date,
        compatibility_flags: ["nodejs_compat"],
        always_use_latest_compatibility_date: false
      },
      preview: {
        compatibility_date: $date,
        compatibility_flags: ["nodejs_compat"],
        always_use_latest_compatibility_date: false
      }
    }
  }')
  RESP=$(cf -X POST "${API}/accounts/${ACCOUNT_ID}/pages/projects" -d "${BODY}")
  if ! jq -e '.success == true' >/dev/null 2>&1 <<<"${RESP}"; then
    echo "::error::Failed to create Pages project"
    echo "${RESP}"
    exit 1
  fi
elif [ "${STATUS}" != "200" ]; then
  echo "::error::Failed to read Pages project (HTTP ${STATUS})"
  cat /tmp/pages-project.json
  exit 1
else
  echo "Pages project '${PROJECT}' already exists."
fi

if [ -n "${BACKEND_URL:-}" ]; then
  echo "Pointing Pages project at backend ${BACKEND_URL}..."
  BODY=$(jq -n --arg url "${BACKEND_URL}" --arg date "${COMPAT_DATE}" '{
    deployment_configs: {
      production: {
        compatibility_date: $date,
        compatibility_flags: ["nodejs_compat"],
        env_vars: { BACKEND_URL: { type: "plain_text", value: $url } }
      },
      preview: {
        compatibility_date: $date,
        compatibility_flags: ["nodejs_compat"],
        env_vars: { BACKEND_URL: { type: "plain_text", value: $url } }
      }
    }
  }')
  RESP=$(cf -X PATCH "${API}/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}" -d "${BODY}")
  if ! jq -e '.success == true' >/dev/null 2>&1 <<<"${RESP}"; then
    echo "::error::Failed to update Pages environment variables"
    echo "${RESP}"
    exit 1
  fi
fi

cd client

echo "Installing dependencies..."
npm ci --no-audit --no-fund
npm install --no-save --package-lock=false --no-audit --no-fund \
  @opennextjs/cloudflare@latest wrangler@latest

echo "Toolchain: node $(node -v), next $(node -p "require('./package.json').dependencies.next"), opennext $(node -p "require('@opennextjs/cloudflare/package.json').version")"

# Force webpack. Turbopack output is the source of several OpenNext runtime
# crashes (Error 1101), so use the bundler the adapter is tested against.
npm pkg set scripts.build="next build --webpack"

echo "Building Next.js app with the OpenNext Cloudflare adapter..."
cat > wrangler.jsonc <<JSON
{
  "\$schema": "./node_modules/wrangler/config-schema.json",
  "name": "${PROJECT}",
  "main": ".open-next/worker.js",
  "compatibility_date": "${COMPAT_DATE}",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": ".open-next/assets",
    "binding": "ASSETS"
  }
}
JSON
CF_PAGES=1 npx opennextjs-cloudflare build
rm -f wrangler.jsonc
git checkout -- package.json 2>/dev/null || true

echo "Preparing Cloudflare Pages advanced-mode output..."
cp .open-next/worker.js .open-next/_worker.js
cp -r .open-next/assets/. .open-next/

cat > .open-next/_routes.json <<'JSON'
{
  "version": 1,
  "include": ["/*"],
  "exclude": [
    "/_next/static/*",
    "/favicon.ico",
    "/file.svg",
    "/globe.svg",
    "/next.svg",
    "/vercel.svg",
    "/window.svg",
    "/*.css",
    "/*.js",
    "/*.png",
    "/*.jpg",
    "/*.jpeg",
    "/*.webp",
    "/*.svg",
    "/*.ico",
    "/*.woff",
    "/*.woff2",
    "/*.txt",
    "/*.xml",
    "/*.map"
  ]
}
JSON

echo "Deploying to Cloudflare Pages..."
CLOUDFLARE_ACCOUNT_ID="${ACCOUNT_ID}" \
  npx wrangler pages deploy .open-next \
    --project-name "${PROJECT}" \
    --branch "${BRANCH}"

ensure_custom_domain() {
  local domain="${CUSTOM_DOMAIN:-}"
  [ -z "${domain}" ] && return 0

  local zone="${CUSTOM_DOMAIN_ZONE:-}"
  [ -z "${zone}" ] && zone="${domain#*.}"

  echo "Attaching custom domain ${domain} (zone ${zone}) to Pages project ${PROJECT}..."
  local code
  code=$(curl -sS -o /tmp/pages-domain.json -w '%{http_code}' \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    -H "Content-Type: application/json" \
    -X POST "${API}/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}/domains" \
    -d "$(jq -n --arg name "${domain}" '{name:$name}')")
  if [ "${code}" = "200" ]; then
    echo "Custom domain attached to Pages."
  elif grep -qi "already" /tmp/pages-domain.json 2>/dev/null; then
    echo "Custom domain already attached to Pages."
  else
    echo "::warning::Could not attach ${domain} (HTTP ${code}): $(jq -c '.errors // .' /tmp/pages-domain.json 2>/dev/null || cat /tmp/pages-domain.json)"
  fi

  local zone_id
  zone_id=$(cf "${API}/zones?name=${zone}&account.id=${ACCOUNT_ID}" | jq -r '.result[0].id // empty')
  if [ -z "${zone_id}" ]; then
    zone_id=$(cf "${API}/zones?name=${zone}" | jq -r '.result[0].id // empty')
  fi
  if [ -z "${zone_id}" ]; then
    echo "::warning::Zone ${zone} not found in this account. Add a proxied CNAME ${domain} -> ${PROJECT}.pages.dev manually."
    return 0
  fi

  local target
  target=$(cf "${API}/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}" | jq -r '.result.subdomain // empty')
  [ -z "${target}" ] && target="${PROJECT}.pages.dev"

  local record_id
  record_id=$(cf "${API}/zones/${zone_id}/dns_records?name=${domain}" | jq -r '.result[0].id // empty')
  local dns_body
  dns_body=$(jq -n --arg name "${domain}" --arg target "${target}" '{
    type: "CNAME", name: $name, content: $target, proxied: true, ttl: 1
  }')
  if [ -n "${record_id}" ]; then
    echo "Updating CNAME ${domain} -> ${target}..."
    RESP=$(cf -X PATCH "${API}/zones/${zone_id}/dns_records/${record_id}" -d "${dns_body}")
  else
    echo "Creating CNAME ${domain} -> ${target}..."
    RESP=$(cf -X POST "${API}/zones/${zone_id}/dns_records" -d "${dns_body}")
  fi
  if ! jq -e '.success == true' >/dev/null 2>&1 <<<"${RESP}"; then
    echo "::warning::Failed to write DNS record for ${domain}: $(jq -c '.errors // .' <<<"${RESP}")"
    return 0
  fi

  local status="" attempt
  for attempt in $(seq 1 20); do
    status=$(cf "${API}/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}/domains/${domain}" | jq -r '.result.status // empty')
    echo "  domain status: ${status:-unknown}"
    [ "${status}" = "active" ] && break
    sleep 15
  done

  local http="000"
  for attempt in $(seq 1 12); do
    http=$(curl -sS -o /dev/null -w '%{http_code}' "https://${domain}/" || true)
    echo "  https://${domain}/ -> HTTP ${http}"
    [ "${http}" = "200" ] && break
    sleep 10
  done
  if [ "${http}" != "200" ]; then
    echo "::warning::https://${domain}/ is not ready yet (HTTP ${http}); DNS/certificate may still be provisioning."
  else
    echo "Custom domain is live at https://${domain}"
  fi
}

SITE_URL="https://${PROJECT}.pages.dev"
echo "Smoke testing ${SITE_URL} ..."
CODE="000"
for attempt in 1 2 3 4 5 6; do
  CODE=$(curl -sS -o /tmp/pages-smoke.html -w '%{http_code}' "${SITE_URL}/" || true)
  echo "  attempt ${attempt}: HTTP ${CODE}"
  [ "${CODE}" = "200" ] && break
  sleep 5
done

if [ "${CODE}" != "200" ]; then
  echo "::error::${SITE_URL} returned HTTP ${CODE} after deployment."
  echo "::error::Inspect the runtime exception with: npx wrangler pages deployment tail --project-name ${PROJECT}"
  head -c 500 /tmp/pages-smoke.html || true
  exit 1
fi
echo "Frontend is live at ${SITE_URL}"

ensure_custom_domain

#!/usr/bin/env bash
set -euo pipefail

: "${RENDER_API_KEY:?RENDER_API_KEY secret is required}"

API="https://api.render.com/v1"
NAME="${RENDER_SERVICE_NAME:-zecelafp-api}"
BRANCH="${DEPLOY_BRANCH:-master}"
REPO="${REPO_URL:-https://github.com/${GITHUB_REPOSITORY:-}}"
WAIT="${WAIT_FOR_DEPLOY:-true}"
TIMEOUT_SECONDS="${DEPLOY_TIMEOUT_SECONDS:-1200}"

render() {
  local method="$1" url="$2" payload="${3:-}"
  local response status body
  local -a args=(-sS -X "${method}"
    -H "Authorization: Bearer ${RENDER_API_KEY}"
    -H "Accept: application/json")

  if [ -n "${payload}" ]; then
    args+=(-H "Content-Type: application/json" -d "${payload}")
  fi

  if ! response=$(curl "${args[@]}" -w $'\n%{http_code}' "${url}"); then
    echo "::error::Could not reach Render API (${method} ${url})" >&2
    return 1
  fi

  status="${response##*$'\n'}"
  body="${response%$'\n'*}"

  if [ "${status}" -lt 200 ] || [ "${status}" -ge 300 ]; then
    echo "::error::Render API ${method} ${url} failed with HTTP ${status}" >&2
    echo "${body}" >&2
    return 1
  fi

  printf '%s' "${body}"
}

# Build the env var array from whichever secrets are present.
ENV_JSON='[]'
add_env() {
  local key="$1" value="${2:-}"
  if [ -n "${value}" ]; then
    ENV_JSON=$(jq --arg k "${key}" --arg v "${value}" '. + [{key: $k, value: $v}]' <<<"${ENV_JSON}")
  fi
}
add_env GROQ_API_KEY "${GROQ_API_KEY:-}"
add_env SUPABASE_URL "${SUPABASE_URL:-}"
add_env SUPABASE_KEY "${SUPABASE_KEY:-}"
add_env APP_ORIGIN "${APP_ORIGIN:-}"
add_env APP_ORIGIN_EXTRA "${APP_ORIGIN_EXTRA:-}"

echo "Checking Render API key..."
render GET "${API}/owners?limit=1" >/dev/null

SERVICE_ID="${RENDER_SERVICE_ID:-}"

if [ -z "${SERVICE_ID}" ]; then
  echo "Looking up Render service '${NAME}'..."
  SERVICES=$(render GET "${API}/services?name=${NAME}&limit=100")
  SERVICE_ID=$(jq -r --arg n "${NAME}" \
    '[.[] | (.service // .) | select(.name == $n)][0].id // empty' <<<"${SERVICES}")
fi

if [ -z "${SERVICE_ID}" ]; then
  echo "Service not found, creating '${NAME}'..."
  OWNER_ID="${RENDER_OWNER_ID:-}"
  if [ -z "${OWNER_ID}" ]; then
    OWNERS=$(render GET "${API}/owners?limit=20")
    OWNER_ID=$(jq -r '.[0].owner.id // .[0].id // empty' <<<"${OWNERS}")
    OWNER_NAME=$(jq -r '.[0].owner.name // .[0].name // empty' <<<"${OWNERS}")
  fi
  if [ -z "${OWNER_ID}" ]; then
    echo "::error::Could not determine Render workspace/owner id."
    exit 1
  fi
  echo "Using Render workspace ${OWNER_NAME:-$OWNER_ID} (${OWNER_ID})."

  PAYLOAD=$(jq -n \
    --arg name "${NAME}" \
    --arg owner "${OWNER_ID}" \
    --arg repo "${REPO}" \
    --arg branch "${BRANCH}" \
    --argjson envs "${ENV_JSON}" \
    '{
      type: "web_service",
      name: $name,
      ownerId: $owner,
      repo: $repo,
      branch: $branch,
      autoDeployTrigger: "off",
      rootDir: "server",
      envVars: $envs,
      serviceDetails: {
        runtime: "python",
        plan: "free",
        region: "frankfurt",
        healthCheckPath: "/health",
        envSpecificDetails: {
          buildCommand: "pip install --upgrade pip && pip install -r requirements.txt",
          startCommand: "gunicorn main:app --bind 0.0.0.0:$PORT --workers 2 --timeout 120"
        }
      }
    }')

  if ! CREATED=$(render POST "${API}/services" "${PAYLOAD}"); then
    echo "::error::Could not create the Render service."
    echo "::error::If the error mentions the repo, install Render's GitHub App on ${REPO} (or make the repo public)."
    exit 1
  fi
  SERVICE_ID=$(jq -r '.service.id // .id // empty' <<<"${CREATED}")
  SERVICE_URL=$(jq -r '.service.serviceDetails.url // .serviceDetails.url // empty' <<<"${CREATED}")
  if [ -z "${SERVICE_ID}" ]; then
    echo "::error::Render did not return a service id."
    echo "${CREATED}"
    exit 1
  fi
  echo "Created service ${SERVICE_ID}."
else
  echo "Service ${SERVICE_ID} already exists, syncing environment variables..."
  render PUT "${API}/services/${SERVICE_ID}/env-vars" "${ENV_JSON}" >/dev/null

  DETAILS=$(render GET "${API}/services/${SERVICE_ID}")
  SERVICE_URL=$(jq -r '.serviceDetails.url // .service.serviceDetails.url // empty' <<<"${DETAILS}")
  render PATCH "${API}/services/${SERVICE_ID}" \
    '{"autoDeployTrigger":"off","serviceDetails":{"healthCheckPath":"/health"}}' >/dev/null \
    || echo "::warning::Could not update the Render health check path to /health."
fi

SERVICE_URL="${SERVICE_URL:-https://${NAME}.onrender.com}"

echo "Triggering deploy for ${SERVICE_ID} at ${SERVICE_URL}..."
DEPLOY_BODY=$(jq -n --arg sha "${GITHUB_SHA:-}" \
  '{clearCache: "do_not_clear"} + (if $sha == "" then {} else {commitId: $sha} end)')
if ! DEPLOY=$(render POST "${API}/services/${SERVICE_ID}/deploys" "${DEPLOY_BODY}" 2>&1); then
  echo "::warning::Pinned-commit deploy failed, retrying with the latest commit on ${BRANCH}..."
  echo "${DEPLOY}"
  DEPLOY=$(render POST "${API}/services/${SERVICE_ID}/deploys" '{"clearCache":"do_not_clear"}')
fi
DEPLOY_ID=$(jq -r '.id // empty' <<<"${DEPLOY}" 2>/dev/null || true)

if [ -z "${DEPLOY_ID}" ] && [ "${WAIT}" = "true" ]; then
  echo "Render queued the deploy without returning an id; locating it..."
  deadline=$((SECONDS + 90))
  while [ -z "${DEPLOY_ID}" ] && [ "${SECONDS}" -lt "${deadline}" ]; do
    LIST=$(render GET "${API}/services/${SERVICE_ID}/deploys?limit=10")
    if [ -n "${GITHUB_SHA:-}" ]; then
      DEPLOY_ID=$(jq -r --arg sha "${GITHUB_SHA}" \
        '[.[] | .deploy | select(.commit.id == $sha)][0].id // empty' <<<"${LIST}")
    fi
    if [ -z "${DEPLOY_ID}" ]; then
      DEPLOY_ID=$(jq -r \
        '[.[] | .deploy | select(.status == "queued" or .status == "created" or .status == "build_in_progress" or .status == "update_in_progress")][0].id // empty' <<<"${LIST}")
    fi
    [ -n "${DEPLOY_ID}" ] || sleep 3
  done
fi

if [ -z "${DEPLOY_ID}" ]; then
  echo "::error::Render did not return a deploy id and no active deploy was found."
  exit 1
fi

if [ "${WAIT}" = "true" ]; then
  echo "Waiting for deploy ${DEPLOY_ID}..."
  deadline=$((SECONDS + TIMEOUT_SECONDS))
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    STATUS=$(render GET "${API}/services/${SERVICE_ID}/deploys/${DEPLOY_ID}" | jq -r '.status // empty')
    echo "  status: ${STATUS:-unknown}"
    case "${STATUS}" in
      live)
        break
        ;;
      build_failed|update_failed|canceled|deactivated)
        echo "::error::Render deploy ${DEPLOY_ID} finished with status '${STATUS}'"
        exit 1
        ;;
    esac
    sleep 15
  done
  if [ "${STATUS:-}" != "live" ]; then
    echo "::warning::Timed out waiting for Render deploy ${DEPLOY_ID}; it may still finish."
  fi
fi

echo "Backend is available at ${SERVICE_URL}"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "url=${SERVICE_URL}" >> "${GITHUB_OUTPUT}"
fi

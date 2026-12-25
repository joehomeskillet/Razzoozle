#!/bin/bash
set -euo pipefail

# End-to-end smoke test for an already built image. Run with Node.js 22+.
# The expected SHA defaults to this checkout for direct invocations.
if [[ ${1:-} == --help ]]; then
  echo "Usage: $0 <image:tag> [--quick]"
  echo "--quick skips restart and the snapshot check."
  exit 0
fi
if [[ $# -lt 1 || $# -gt 2 || ( $# -eq 2 && $2 != --quick ) ]]; then
  echo "Usage: $0 <image:tag> [--quick]" >&2
  exit 2
fi

die() {
  echo "ERROR: $*" >&2
  exit 1
}

for tool in docker jq curl node timeout; do
  command -v "$tool" >/dev/null || die "required tool not found: $tool"
done
node -e 'if (typeof WebSocket !== "function") process.exit(1)' || die "Node.js 22+ with WebSocket support is required"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
EXPECTED_SHA=${RAZZOOZLE_EXPECTED_SHA:-$(git -C "$REPO_ROOT" rev-parse HEAD)}
[[ $EXPECTED_SHA =~ ^[a-f0-9]{40}([a-f0-9]{24})?$ ]] || die "expected a full Git commit SHA"
IMAGE_ID=$(docker image inspect --format '{{.Id}}' "$1")
[[ $IMAGE_ID =~ ^sha256:[a-f0-9]{64}$ ]] || die "invalid candidate image ID: $IMAGE_ID"
[[ $IMAGE_ID == "${RAZZOOZLE_EXPECTED_IMAGE_ID:-$IMAGE_ID}" ]] || die "tag $1 does not resolve to the built image"
IMAGE_SHA=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$IMAGE_ID")
[[ $IMAGE_SHA == "$EXPECTED_SHA" ]] || die "image revision '$IMAGE_SHA' does not match '$EXPECTED_SHA'"
bash "$SCRIPT_DIR/verify-image.sh" "$IMAGE_ID"

mkdir -p "$REPO_ROOT/artifacts"
TEST_DIR=$(mktemp -d "${TMPDIR:-/tmp}/razzoozle-smoke-XXXXXXXX")
TEST_PROJECT=${TEST_DIR##*/}
TEST_PROJECT=${TEST_PROJECT,,}
LOG_ARTIFACT="$REPO_ROOT/artifacts/$TEST_PROJECT.log"

export RAZZOOZLE_IMAGE="$1"
export RAZZOOZLE_SECRETS_DIR="$TEST_DIR"
export RAZZOOZLE_MIGRATE_ENV_FILE="$TEST_DIR/migrate.env"
export BOOTSTRAP_ADMIN_USER=container-smoke
compose=(docker compose -p "$TEST_PROJECT" --env-file "$RAZZOOZLE_MIGRATE_ENV_FILE" -f "$REPO_ROOT/docker-compose.yaml")

cleanup() {
  local status=$?
  if [[ -f "$RAZZOOZLE_MIGRATE_ENV_FILE" ]]; then
    "${compose[@]}" logs --no-color >"$LOG_ARTIFACT" 2>&1 || status=1
    echo "[logs] $LOG_ARTIFACT"
    "${compose[@]}" down -v -t 30 || status=1
  fi
  rm -rf -- "$TEST_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# These disposable values are shared by the app and the fresh database.
DB_PASSWORD=smoke-db-only
ADMIN_PASSWORD=smoke-admin-only
DB_URL="postgresql://razzoozle:$DB_PASSWORD@db:5432/razzoozle"
printf '%s\n' "$DB_PASSWORD" >"$TEST_DIR/postgres_password"
printf '%s\n' "$DB_URL" >"$TEST_DIR/database_url"
printf '%s\n' 'smoke-key-for-the-disposable-database' >"$TEST_DIR/ai_key_encryption_key"
printf '%s\n' "$ADMIN_PASSWORD" >"$TEST_DIR/bootstrap_admin_password"
chmod 0644 "$TEST_DIR"/{postgres_password,database_url,ai_key_encryption_key,bootstrap_admin_password}
printf 'DATABASE_URL=%s\n' "$DB_URL" >"$RAZZOOZLE_MIGRATE_ENV_FILE"

echo "[start] $TEST_PROJECT using $IMAGE_ID (Postgres must be available locally)"
timeout 120s "${compose[@]}" up -d --no-build --pull never
verify_container() {
  local service=$1 container actual_image
  container=$("${compose[@]}" ps -aq "$service")
  [[ -n $container ]] || die "$service container is missing"
  actual_image=$(docker container inspect --format '{{.Image}}' "$container")
  [[ $actual_image == "$IMAGE_ID" ]] || die "$service uses $actual_image, expected $IMAGE_ID"
  printf '%s\n' "$container"
}
APP_CONTAINER=$(verify_container app)
MIGRATE_CONTAINER=$(verify_container migrate)
[[ $(docker container inspect --format '{{.State.Status}}:{{.State.ExitCode}}' "$MIGRATE_CONTAINER") == exited:0 ]] ||
  die "migration did not exit successfully"
echo "[verify] app and migrate used $IMAGE_ID"

wait_ready() {
  local endpoint ready
  endpoint=$("${compose[@]}" port app 3020)
  [[ $endpoint =~ ^127\.0\.0\.1:[0-9]+$ ]] || die "unexpected app endpoint: $endpoint"
  BASE_URL="http://$endpoint"
  ready=$(curl --noproxy '*' --silent --show-error --fail --max-time 3 --retry 30 \
    --retry-connrefused --retry-delay 1 --retry-max-time 60 "$BASE_URL/readyz") ||
    die "/readyz did not return success at $BASE_URL"
  jq -e --arg sha "$EXPECTED_SHA" '.status == "ready" and .db == "connected" and .build_sha == $sha' \
    <<<"$ready" >/dev/null || die "/readyz did not confirm a connected DB and revision $EXPECTED_SHA"
  echo "[ready] $BASE_URL (DB connected, SHA $EXPECTED_SHA)"
}

wait_ready

SMOKE_ADMIN_PASSWORD="$ADMIN_PASSWORD" timeout 65s node --input-type=module - "$BASE_URL" <<'NODE'
import assert from 'node:assert/strict'
import { on } from 'node:events'

const base = new URL(process.argv[2])
async function request(path, options) {
  const response = await fetch(new URL(path, base), {
    ...options, signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  assert.ok(response.ok, `${path} returned HTTP ${response.status}`)
  return response
}

const index = await request('/')
assert.match(index.headers.get('content-type') ?? '', /^text\/html\b/i)
const html = await index.text()
const entry = html.match(/<script\b[^>]*\bsrc=["'](\/assets\/[^"']+\.js)["']/i)?.[1]
const style = html.match(/<link\b[^>]*\bhref=["'](\/assets\/[^"']+\.css)["']/i)?.[1]
for (const [path, type] of [[entry, /javascript|ecmascript/i], [style, /^text\/css\b/i]]) {
  assert.ok(path, 'Missing SPA entry asset in index.html')
  const asset = await request(path)
  assert.match(asset.headers.get('content-type') ?? '', type, path)
  assert.ok((await asset.arrayBuffer()).byteLength > 0, `${path} is empty`)
}
assert.ok((await (await request('/manifest.webmanifest')).json()).start_url, 'Missing PWA start_url')
assert.match((await request('/sw.js')).headers.get('content-type') ?? '', /javascript|ecmascript/i)
console.log('[verify] SPA JavaScript, CSS and PWA files')

const login = await request('/api/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    username: process.env.BOOTSTRAP_ADMIN_USER,
    password: process.env.SMOKE_ADMIN_PASSWORD,
  }),
})
const { token } = await login.json()
assert.ok(token, 'Missing login session')

const sockets = []
const deadline = AbortSignal.timeout(45000)
const socketUrl = new URL('/socket.io/?EIO=4&transport=websocket', base)
socketUrl.protocol = 'ws:'

// shortcut: only text packets on the default Socket.IO namespace, use the
// existing socket.io-client if the smoke needs binary packets or reconnection.
async function connect(auth) {
  const socket = new WebSocket(socketUrl)
  sockets.push(socket)
  const messages = on(socket, 'message', { signal: deadline, close: ['close'] })
  socket.addEventListener('message', ({ data }) => {
    if (data === '2') socket.send('3')
  })

  async function receive(match, description) {
    try {
      while (true) {
        const { done, value } = await messages.next()
        if (done) throw new Error('WebSocket closed')
        const result = match(value[0].data)
        if (result !== undefined) return result
      }
    } catch (error) {
      throw new Error(`Waiting for ${description} failed: ${error.message}`)
    }
  }

  await receive((data) => data.startsWith('0') || undefined, 'Engine.IO open')
  socket.send('40' + JSON.stringify(auth))
  await receive((data) => data.startsWith('40') || undefined, 'Socket.IO connect')
  return {
    emit: (name, payload) => socket.send('42' + JSON.stringify([name, payload])),
    event: (name, predicate = () => true) => receive((data) => {
      if (!data.startsWith('42')) return
      const [event, payload] = JSON.parse(data.slice(2))
      if (event === name && predicate(payload)) return payload ?? true
    }, name),
  }
}

try {
  const host = await connect({ clientId: 'container-smoke-host', sessionToken: token })
  host.emit('quizz:save', {
    subject: 'Container smoke',
    questions: [{ question: '2 + 2?', answers: ['3', '4'], solutions: 1, cooldown: 5, time: 20 }],
  })
  const { id } = await host.event('quizz:saveSuccess')
  assert.ok(id, 'Missing saved quiz ID')
  host.emit('game:create', id)
  const { gameId, inviteCode } = await host.event('manager:gameCreated')
  assert.ok(gameId && inviteCode, 'Missing game ID or invite code')

  const player = await connect({ clientId: 'container-smoke-player' })
  player.emit('player:join', inviteCode)
  await player.event('game:successRoom')
  player.emit('player:login', { gameId, data: { username: 'Smoke Player' } })
  const { playerToken } = await player.event('game:successJoin')
  assert.ok(playerToken, 'Missing player token')

  host.emit('manager:startGame', { gameId })
  await player.event('game:status', (status) => status.name === 'SELECT_ANSWER')
  player.emit('player:selectedAnswer', { gameId, data: { answerKey: 1, playerToken, questionIndex: 0 } })
  await player.event('game:status', (status) => status.name === 'WAIT' && status.data.text === 'game:waitingForAnswers')
  console.log('[verify] WebSocket game join and accepted answer')
} finally {
  for (const socket of sockets) socket.close()
}
NODE

"${compose[@]}" stop -t 30 app
[[ $(docker container inspect --format '{{.State.Status}}:{{.State.ExitCode}}' "$APP_CONTAINER") == exited:0 ]] ||
  die "app did not exit cleanly"
echo "[verify] graceful shutdown"

if [[ ${2:-} != --quick ]]; then
  "${compose[@]}" start app
  wait_ready
  rm -f "$TEST_DIR/registry-rust.json"
  docker cp "$APP_CONTAINER:/config/state/registry-rust.json" "$TEST_DIR/registry-rust.json"
  [[ -s "$TEST_DIR/registry-rust.json" ]] || die "snapshot missing or empty after restart"
  echo "[verify] snapshot available after restart"
fi

echo "Container smoke passed for $IMAGE_ID"

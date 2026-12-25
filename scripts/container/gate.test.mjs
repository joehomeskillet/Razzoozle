import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const imageId = 'sha256:' + '1'.repeat(64)
const revision = 'a'.repeat(40)

function mockTools(t) {
  const bin = mkdtempSync(join(tmpdir(), 'razzoozle-docker-test-'))
  t.after(() => rmSync(bin, { recursive: true, force: true }))
  const inspect = [{
    Architecture: 'amd64',
    Os: 'linux',
    Config: {
      User: '10001:999',
      Cmd: ['razzoozle-server'],
      Labels: {
        'org.opencontainers.image.title': 'razzoozle-server',
        'org.opencontainers.image.source': 'https://example.invalid/source',
        'org.opencontainers.image.revision': revision,
      },
      Healthcheck: { Test: ['CMD', 'razzoozle-server', 'healthcheck'] },
    },
  }]
  const trace = join(bin, 'trace')
  writeFileSync(join(bin, 'docker'), `#!/bin/bash
set -eu
case "$1/$2" in
  image/inspect)
    case "\${4:-}" in
      '{{.Id}}') echo "$FAKE_ID" ;;
      *org.opencontainers.image.revision*) echo "$FAKE_SHA" ;;
      *) echo "$FAKE_INSPECT" ;;
    esac ;;
  container/inspect)
    if [[ $4 == '{{.Image}}' ]]; then
      if [[ $5 == migrate && \${FAKE_WRONG_MIGRATE:-} == yes ]]; then
        echo sha256:other
      else
        echo "$FAKE_ID"
      fi
    else
      echo exited:0
    fi ;;
  compose/-p)
    echo "$3 \${*:8}" >> "$FAKE_TRACE"
    case "$8" in
      up) [[ \${*:9} == '-d --no-build --pull never' ]] ;;
      ps) echo "\${10}" ;;
      port) echo '127.0.0.1:43127' ;;
      stop|start) ;;
      exec)
        echo 'exec: "test": executable file not found in $PATH' >&2
        exit 127 ;;
      logs) echo 'fixture logs' ;;
      down) [[ \${*:9} == '-v -t 30' ]] ;;
      *) exit 2 ;;
    esac ;;
  cp/*)
    echo "cp $2 $3" >> "$FAKE_TRACE"
    if [[ \${FAKE_FAIL_CP:-} == yes ]]; then
      exit 1
    fi
    printf '{"games":[]}\n' > "$3" ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 })
  writeFileSync(join(bin, 'curl'), `#!/bin/bash
[[ \${!#} == http://127.0.0.1:43127/readyz ]] || exit 2
printf '{"status":"ready","db":"%s","build_sha":"%s"}\\n' "$FAKE_DB" "\${FAKE_READY_SHA:-$FAKE_SHA}"
`, { mode: 0o755 })
  writeFileSync(join(bin, 'missing-asset.mjs'), `
globalThis.fetch = async (url) => {
  if (url.pathname !== '/') return new Response('', { status: 404 })
  return new Response('<script src="/assets/index-test.js"></script><link href="/assets/index-test.css">', {
    headers: { 'content-type': 'text/html' },
  })
}
`)
  writeFileSync(join(bin, 'happy-smoke.mjs'), `
const indexHtml = ['<scr', 'ipt src="/assets/index-test.js"></scr', 'ipt><link href="/assets/index-test.css">'].join('')
globalThis.fetch = async (url) => {
  switch (url.pathname) {
    case '/':
      return new Response(indexHtml, {
        headers: { 'content-type': 'text/html' },
      })
    case '/assets/index-test.js':
      return new Response('console.log("ok")', { headers: { 'content-type': 'application/javascript' } })
    case '/assets/index-test.css':
      return new Response('body{}', { headers: { 'content-type': 'text/css' } })
    case '/manifest.webmanifest':
      return new Response(JSON.stringify({ start_url: '/' }), { headers: { 'content-type': 'application/manifest+json' } })
    case '/sw.js':
      return new Response('self.addEventListener("fetch", () => {})', { headers: { 'content-type': 'application/javascript' } })
    case '/api/login':
      return new Response(JSON.stringify({ token: 'smoke-token' }), { headers: { 'content-type': 'application/json' } })
    default:
      return new Response('', { status: 404 })
  }
}

class FakeWebSocket extends EventTarget {
  static #sockets = new Set()
  #emitMessage(data) {
    queueMicrotask(() => {
      const event = new Event('message')
      event.data = data
      this.dispatchEvent(event)
    })
  }
  constructor() {
    super()
    FakeWebSocket.#sockets.add(this)
    this.#emitMessage('0{"sid":"s1","upgrades":[],"pingInterval":10000,"pingTimeout":8000}')
  }
  send(packet) {
    if (packet.startsWith('40')) {
      this.#emitMessage('40{"sid":"s1"}')
      return
    }
    if (!packet.startsWith('42')) return
    const [event] = JSON.parse(packet.slice(2))
    const replies = {
      'quizz:save': ['quizz:saveSuccess', { id: 'q1' }],
      'game:create': ['manager:gameCreated', { gameId: 'g1', inviteCode: '123456' }],
      'player:join': ['game:successRoom', {}],
      'player:login': ['game:successJoin', { playerToken: 'pt1' }],
      'manager:startGame': ['game:status', { name: 'SELECT_ANSWER', data: {} }],
      'player:selectedAnswer': ['game:status', { name: 'WAIT', data: { text: 'game:waitingForAnswers' } }],
    }
    if (replies[event]) {
      const payload = '42' + JSON.stringify(replies[event])
      for (const socket of FakeWebSocket.#sockets) socket.#emitMessage(payload)
    }
  }
  close() {
    FakeWebSocket.#sockets.delete(this)
    this.dispatchEvent(new Event('close'))
  }
}
globalThis.WebSocket = FakeWebSocket
`)
  const run = (script, extraEnv = {}) => spawnSync('bash', [script, 'candidate:test'], {
    encoding: 'utf8',
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: bin,
      FAKE_INSPECT: JSON.stringify(inspect), FAKE_ID: imageId, FAKE_SHA: revision, FAKE_TRACE: trace,
      RAZZOOZLE_EXPECTED_IMAGE_ID: imageId, RAZZOOZLE_EXPECTED_SHA: revision,
      ...extraEnv,
    },
  })
  return { bin, inspect, run, trace }
}

test('image verification reads the runtime healthcheck from Config', (t) => {
  const { inspect, run } = mockTools(t)
  const verify = () => run('scripts/container/verify-image.sh')

  const valid = verify()
  assert.equal(valid.status, 0, valid.stdout + valid.stderr)

  inspect[0].Config.Healthcheck.Test = ['NONE']
  const disabled = verify()
  assert.equal(disabled.status, 1, disabled.stdout + disabled.stderr)
  assert.match(disabled.stdout, /Healthcheck instruction .* FAIL/)
})

test('smoke rejects a foreign migration image, invalid readiness and missing SPA assets', (t) => {
  const { bin, run, trace } = mockTools(t)
  const smoke = (env) => run('scripts/container/smoke.sh', env)
  const foreign = smoke({ FAKE_WRONG_MIGRATE: 'yes' })
  assert.equal(foreign.status, 1, foreign.stdout + foreign.stderr)
  assert.match(foreign.stderr, /migrate uses sha256:other/)

  const noDb = smoke({ FAKE_DB: 'none' })
  assert.equal(noDb.status, 1, noDb.stdout + noDb.stderr)
  assert.match(noDb.stderr, /did not confirm a connected DB/)

  const wrongSha = smoke({ FAKE_DB: 'connected', FAKE_READY_SHA: 'other-revision' })
  assert.equal(wrongSha.status, 1, wrongSha.stdout + wrongSha.stderr)
  assert.match(wrongSha.stderr, /did not confirm a connected DB and revision/)

  const missingAsset = smoke({ FAKE_DB: 'connected', NODE_OPTIONS: '--import=' + join(bin, 'missing-asset.mjs') })
  assert.equal(missingAsset.status, 1, missingAsset.stdout + missingAsset.stderr)
  assert.match(missingAsset.stderr, /\/assets\/index-test.js returned HTTP 404/)

  const lines = readFileSync(trace, 'utf8').trim().split('\n')
  const projects = lines.filter((line) => line.includes(' up ')).map((line) => line.split(' ')[0])
  assert.equal(new Set(projects).size, 4)
  for (const project of projects) {
    const log = join('artifacts', `${project}.log`)
    t.after(() => rmSync(log, { force: true }))
    assert.deepEqual(lines.filter((line) => line.startsWith(`${project} `)).slice(-2), [
      `${project} logs --no-color`, `${project} down -v -t 30`,
    ])
    assert.equal(readFileSync(log, 'utf8'), 'fixture logs\n')
  }
})

test('image verification rejects shell-form HEALTHCHECK, Cmd and Entrypoint', (t) => {
  const { inspect, run } = mockTools(t)
  const verify = () => run('scripts/container/verify-image.sh')

  inspect[0].Config.Healthcheck.Test = ['CMD-SHELL', 'razzoozle-server healthcheck']
  const shellHealth = verify()
  assert.equal(shellHealth.status, 1, shellHealth.stdout + shellHealth.stderr)
  assert.match(shellHealth.stdout, /Healthcheck instruction .* FAIL/)

  inspect[0].Config.Healthcheck.Test = ['CMD', '/usr/local/bin/razzoozle-server', 'healthcheck']
  inspect[0].Config.Cmd = ['/bin/sh', '-c', 'razzoozle-server']
  const shellCmd = verify()
  assert.equal(shellCmd.status, 1, shellCmd.stdout + shellCmd.stderr)
  assert.match(shellCmd.stdout, /exec form .* FAIL/)

  inspect[0].Config.Cmd = null
  inspect[0].Config.Entrypoint = ['/bin/sh', '-c', 'razzoozle-server']
  const shellEntrypoint = verify()
  assert.equal(shellEntrypoint.status, 1, shellEntrypoint.stdout + shellEntrypoint.stderr)
  assert.match(shellEntrypoint.stdout, /exec form .* FAIL/)
})

test('smoke verifies snapshot persistence without executing a shell or test binary in app', (t) => {
  const { bin, run, trace } = mockTools(t)
  const result = run('scripts/container/smoke.sh', {
    FAKE_DB: 'connected',
    NODE_OPTIONS: '--import=' + join(bin, 'happy-smoke.mjs'),
  })

  const lines = readFileSync(trace, 'utf8').trim().split('\n')
  const project = lines.find((line) => line.includes(' up '))?.split(' ')[0]
  if (project) t.after(() => rmSync(join('artifacts', `${project}.log`), { force: true }))

  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /snapshot available after restart/)
  assert.ok(lines.some((line) => line.startsWith('cp app:/config/state/registry-rust.json ')), lines.join('\n'))
  assert.ok(!lines.some((line) => line.includes(' exec ')), lines.join('\n'))
})

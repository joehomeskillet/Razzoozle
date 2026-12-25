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
      logs) echo 'fixture logs' ;;
      down) [[ \${*:9} == '-v -t 30' ]] ;;
      *) exit 2 ;;
    esac ;;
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

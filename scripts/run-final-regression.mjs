import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'

const manifest = JSON.parse(readFileSync('tests/final-release-test-manifest.json', 'utf8'))
const testNames = readdirSync('tests')
// Standalone MJS contracts can be explicitly required by this gate; other MJS
// integration/diagnostic suites retain their dedicated execution boundaries.
const requiredStandaloneTests = ['ops-maintenance-pglite.test.mjs','rc19-existing-owner-backup-verifier.test.mjs','rc19-w4-browser-evidence.test.mjs','rc19-w4-standalone-incident-contract.test.mjs','rc19-w4-historical-forward-plan.test.mjs','rc19-w4-scheduler-expiry-notification.test.mjs','rc19-w4-historical-migration-delta.test.mjs','rc19-w4-incremental-migration-inventory.test.mjs','rc19-sg-forward-local.test.mjs','rc19-shift-segment-update-rpc.test.mjs']
for (const name of requiredStandaloneTests) {
  assert.ok(testNames.includes(name), `Required standalone regression missing: ${name}`)
}
const inventory = testNames.filter(name => /\.test\.(ts|tsx)$/.test(name) || requiredStandaloneTests.includes(name))
  .sort().map(name => `tests/${name}`)
assert.deepEqual([...manifest.node_test_files].sort(), inventory, 'Release manifest must include every TS/TSX test and required standalone MJS contract')
const persistedE2e = 'tests/rc19-c511-persisted-e2e.test.ts'
const isolatedRuntimeEnv = [
  'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY',
  'C511_BASE_URL', 'C511_ANON_KEY', 'C511_SERVICE_ROLE_KEY', 'C511_TEST_PASSWORD', 'C511_DATABASE',
  'C511_LOCAL_JWT_SECRET',
  'C511_AUTH_USERS_BEFORE', 'C511_STORAGE_OBJECTS_BEFORE',
  'C511_EVIDENCE_DIR', 'C511_POSTGRES_VERSION', 'C511_AUTH_PORT', 'C511_REST_PORT', 'C511_MIGRATION_SHA256', 'C512_MIGRATION_SHA256',
  'C515_SECONDS_MIGRATION_SHA256', 'C515_APPROVAL_MIGRATION_SHA256',
  'C515_OT_CANCELLATION_MIGRATION_SHA256', 'C515_LIVE_CANCELLATION_MIGRATION_SHA256',
  'C511_SOURCE_SHA', 'FEATURE_SELF_ATTENDANCE_PHOTO', 'FILE_STORAGE_ENABLED', 'FEATURE_SELF_ATTENDANCE_REVIEW',
]
const runtimeReady = isolatedRuntimeEnv.every(key => Boolean(process.env[key]))
const selectedInventory = process.argv.includes('--exclude-postgres17')
  ? inventory.filter(file => !file.toLowerCase().includes('postgres17') && (runtimeReady || file !== persistedE2e))
  : inventory
const concurrencyArg = process.argv.find(argument => /^--test-concurrency=\d+$/.test(argument))
const testConcurrency = Number(concurrencyArg?.split('=')[1] ?? 4)
if (!Number.isInteger(testConcurrency) || testConcurrency < 1 || testConcurrency > 16) {
  throw new Error('Canonical test concurrency must be between 1 and 16')
}
assert.ok(selectedInventory.length > 0, 'Release regression must include test files')
if (selectedInventory.length !== inventory.length) {
  console.log(`PostgreSQL 17 integration files are delegated to dedicated disposable database gates (${inventory.length - selectedInventory.length}).`)
}
const optionalStagingChecks = new Set([
  'Account Request Phase 2 staging runtime contract',
  'existing Auth identity provisions one linked member Staff row without FK failure',
  'real staging API enforces Member privacy and preserves privileged reads/revision history',
])
const hasSkippedTests = output => {
  const skipped = [...output.matchAll(/^ok \d+ - (.*?) # SKIP(.*)$/gm)]
  const count = Number(output.match(/^# skipped (\d+)$/m)?.[1] || 0)
  return skipped.length !== count || skipped.some(([, name, reason]) =>
    !optionalStagingChecks.has(name) || !/staging/i.test(reason))
}
assert.equal(hasSkippedTests('# skipped 0'), false)
assert.equal(hasSkippedTests('# skipped 3'), true)
assert.equal(hasSkippedTests('ok 1 - Account Request Phase 2 staging runtime contract # SKIP opt-in staging\n# skipped 1'), false)
assert.equal(hasSkippedTests('ok 1 - unknown # SKIP staging\n# skipped 1'), true)
assert.equal(hasSkippedTests('# pass 3'), false)

const stripReactServerCondition = value => (value || '')
  .replace(/(?:^|\s)--conditions(?:=|\s+)react-server(?=\s|$)/g, ' ')
  .replace(/\s+/g, ' ').trim()
const addReactServerCondition = value => [stripReactServerCondition(value), '--conditions=react-server'].filter(Boolean).join(' ')
const freshRuntimeKeys = env => {
  const secret = env.C511_LOCAL_JWT_SECRET
  if (!secret) throw new Error('C511_LOCAL_JWT_SECRET_REQUIRED_FOR_FRESH_RUNTIME_KEYS')
  const issuedAt = Math.floor(Date.now() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const header = encode({ alg: 'HS256', typ: 'JWT' })
  const sign = role => {
    const body = encode({ iss: 'supabase', aud: 'authenticated', iat: issuedAt, exp: issuedAt + 3600, role })
    const unsigned = `${header}.${body}`
    const signature = createHmac('sha256', secret).update(unsigned).digest('base64url')
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    assert.equal(claims.role, role)
    assert.equal(claims.iat, issuedAt)
    assert.equal(claims.exp, issuedAt + 3600)
    return `${unsigned}.${signature}`
  }
  return {
    ...env,
    C511_ANON_KEY: sign('anon'),
    C511_SERVICE_ROLE_KEY: sign('service_role'),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: sign('anon'),
    SUPABASE_SECRET_KEY: sign('service_role'),
  }
}

const parseSummary = output => {
  const read = key => Number(output.match(new RegExp(`^# ${key} (\\d+)$`, 'm'))?.[1])
  const summary = { tests: read('tests'), pass: read('pass'), fail: read('fail'), skipped: read('skipped') }
  return Object.values(summary).every(Number.isFinite) ? summary : null
}
assert.equal(stripReactServerCondition('--conditions=react-server'), '')
assert.equal(stripReactServerCondition('--trace-warnings --conditions=react-server'), '--trace-warnings')
assert.equal(addReactServerCondition('--trace-warnings'), '--trace-warnings --conditions=react-server')
assert.deepEqual(parseSummary('# tests 4\n# pass 3\n# fail 0\n# skipped 1'), { tests: 4, pass: 3, fail: 0, skipped: 1 })

const run = (label, files, env) => new Promise(resolve => {
  console.log(`\n=== ${label} ===`)
  const child = spawn(process.execPath, ['--import', './tests/typescript-alias-loader.mjs',
    '--test', `--test-concurrency=${testConcurrency}`, '--test-reporter=tap', ...files], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk; process.stdout.write(chunk) })
  child.on('error', error => {
    console.error(`${label} process error: ${error.message}`)
    resolve({ code: 1, output })
  })
  child.on('close', code => resolve({ code: code ?? 1, output }))
})

const baseEnv = { ...process.env, NODE_OPTIONS: stripReactServerCondition(process.env.NODE_OPTIONS) }
let runs
if (runtimeReady && selectedInventory.includes(persistedE2e)) {
  const regularEnv = { ...baseEnv }
  for (const key of isolatedRuntimeEnv) delete regularEnv[key]
  runs = [
    ['canonical regression (runtime isolated)', selectedInventory.filter(file => file !== persistedE2e), regularEnv],
    ['C5.11 persisted E2E (isolated runtime + react-server)', [persistedE2e], () => freshRuntimeKeys({
      ...process.env, NODE_OPTIONS: addReactServerCondition(process.env.NODE_OPTIONS),
    })],
  ]
} else {
  runs = [['canonical regression', selectedInventory, baseEnv]]
  if (selectedInventory.includes(persistedE2e)) {
    console.log('C5.11 runtime is not configured; its required persisted test remains in the canonical run and will fail if unavailable.')
  }
}

const results = []
for (const [label, files, envOrFactory] of runs) {
  const env = typeof envOrFactory === 'function' ? envOrFactory() : envOrFactory
  results.push({ label, ...await run(label, files, env) })
}

const summaries = results.map(result => ({ ...result, summary: parseSummary(result.output) }))
const combined = summaries.reduce((total, result) => {
  if (!result.summary) return total
  for (const key of Object.keys(total)) total[key] += result.summary[key]
  return total
}, { tests: 0, pass: 0, fail: 0, skipped: 0 })
const invalidSkip = summaries.some(result => !result.summary || hasSkippedTests(result.output) ||
  (result.label.startsWith('C5.11 persisted E2E') && result.summary.skipped !== 0))
const failedChild = summaries.some(result => result.code !== 0 || !result.summary)
console.log(`\n=== CANONICAL AGGREGATE ===\n# tests ${combined.tests}\n# pass ${combined.pass}\n# fail ${combined.fail}\n# skipped ${combined.skipped}`)
if (failedChild || invalidSkip || combined.fail !== 0) {
  console.error('Release regression BLOCKED: a child failed, a required test failed/skipped, or TAP summary was incomplete.')
  process.exitCode = 1
} else {
  if (combined.skipped) console.log('Only explicitly named opt-in staging tests skipped.')
  if (runtimeReady && selectedInventory.includes(persistedE2e)) console.log('Persisted C5.11 E2E ran separately and passed.')
  else console.log('Persisted C5.11 runtime proof was not separately executed in this invocation; dedicated runtime evidence remains required.')
  process.exitCode = 0
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assessKaoRepair, DEPENDENCIES } from '../scripts/rc19-w4-kao-repair-guard.mjs'
import { collectKaoRepairSnapshot, connectKaoReadOnlyRuntime } from '../scripts/rc19-w4-kao-repair-postgres.mjs'

const fixtureKeys = [
  'RC19_W4_KAO_APPROVED_ADMIN_BUSINESS_ID', 'RC19_W4_KAO_FIXTURE_SHIFT_ID',
  'RC19_W4_KAO_FIXTURE_BATCH_ID', 'RC19_W4_KAO_FIXTURE_ROW_NUMBER',
  'RC19_W4_KAO_EXTERNAL_CODE', 'RC19_W4_KAO_SOURCE_SHA256',
  'RC19_W4_KAO_EXPECTED_VERSION',
]

test('RC19 W4 07.04: independently read the marked KAO repair fixture from PG17', async t => {
  const missing = fixtureKeys.filter(name => !process.env[name]?.trim())
  if (missing.length) {
    t.skip(`KAO_SYNTHETIC_FIXTURE_NOT_PROVISIONED:${missing.join(',')}`)
    return
  }
  const runtime = await connectKaoReadOnlyRuntime()
  try {
    const target = {
      shift_id: process.env.RC19_W4_KAO_FIXTURE_SHIFT_ID,
      batch_id: process.env.RC19_W4_KAO_FIXTURE_BATCH_ID,
      row_number: Number(process.env.RC19_W4_KAO_FIXTURE_ROW_NUMBER),
      external_code: process.env.RC19_W4_KAO_EXTERNAL_CODE,
    }
    const snapshot = await collectKaoRepairSnapshot({
      client: runtime.client,
      marker: runtime.marker,
      actorId: process.env.RC19_W4_KAO_APPROVED_ADMIN_BUSINESS_ID,
      target,
      sourceSha256: process.env.RC19_W4_KAO_SOURCE_SHA256,
    })
    const approved = {
      source_sha256: process.env.RC19_W4_KAO_SOURCE_SHA256,
      actor_id: process.env.RC19_W4_KAO_APPROVED_ADMIN_BUSINESS_ID,
      brand_id: snapshot.shift.brand_id,
      platform_id: snapshot.shift.platform_id,
      expected_version: Number(process.env.RC19_W4_KAO_EXPECTED_VERSION),
    }
    const result = assessKaoRepair(snapshot, approved, 'repair', target)
    assert.equal(result.status, 'BLOCKED', 'KAO_REPAIR_MUST_WAIT_FOR_COMPLETE_DEPENDENCY_GRAPH')
    assert.ok(result.errors.includes('DEPENDENCY_INVENTORY_UNVERIFIED'))
    assert.equal(result.production_authorized, false)
    assert.deepEqual(Object.keys(snapshot.dependencies).sort(), [...DEPENDENCIES].sort())
    assert.equal(snapshot.marker, runtime.marker)
    process.stdout.write(`${JSON.stringify({ case: '07.04.snapshot', status: 'BLOCKED', reason: snapshot.dependency_inventory_blocker, scope: snapshot.dependency_inventory_scope, database: snapshot.database, marker: snapshot.marker, fixture: target, actor_id: snapshot.actor.id, source_sha256: snapshot.source_sha256, dependencies: snapshot.dependencies })}\n`)
  } finally {
    await runtime.client.end()
  }
})

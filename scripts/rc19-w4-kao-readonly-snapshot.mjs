import assert from 'node:assert/strict'
import { collectKaoRepairSnapshot, connectKaoReadOnlyRuntime } from './rc19-w4-kao-repair-postgres.mjs'

const required = name => {
  const value = process.env[name]?.trim()
  assert.ok(value, `KAO_REQUIRED_ENV_${name}`)
  return value
}

const runtime = await connectKaoReadOnlyRuntime()
try {
  const snapshot = await collectKaoRepairSnapshot({
    client: runtime.client,
    marker: runtime.marker,
    actorId: required('RC19_W4_KAO_APPROVED_ADMIN_BUSINESS_ID'),
    target: {
      shift_id: required('RC19_W4_KAO_FIXTURE_SHIFT_ID'),
      batch_id: required('RC19_W4_KAO_FIXTURE_BATCH_ID'),
      row_number: Number(required('RC19_W4_KAO_FIXTURE_ROW_NUMBER')),
      external_code: required('RC19_W4_KAO_EXTERNAL_CODE'),
    },
    sourceSha256: required('RC19_W4_KAO_SOURCE_SHA256'),
  })
  process.stdout.write(`${JSON.stringify(snapshot)}\n`)
} finally {
  await runtime.client.end()
}

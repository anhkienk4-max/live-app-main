import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createV40DemoDataSource } from '../../lib/v40-frontend/demo-adapters/v40DemoDataSource.ts'
import { runV40DataSourceContractSuite } from './contract-suite.ts'

test('V40 DemoDataSource satisfies all V40DataSource contract invariants across roles & modules', async () => {
  await runV40DataSourceContractSuite(() => createV40DemoDataSource({ enablePersistence: false }))
})

test('31-module contract registry and action registry match live V40DataSource methods', () => {
  const ds = createV40DemoDataSource({ enablePersistence: false })
  const contractsDir = path.join(process.cwd(), 'docs', 'v40-frontend', 'contracts')
  const registry = JSON.parse(fs.readFileSync(path.join(contractsDir, 'contract-registry.json'), 'utf8'))
  const actionReg = JSON.parse(fs.readFileSync(path.join(contractsDir, 'action-registry.json'), 'utf8'))

  assert.equal(registry.contracts.length, 31)
  const expectedIds = Array.from({ length: 31 }, (_, i) => `V40-MOD-${String(i).padStart(2, '0')}`)
  assert.deepEqual(
    registry.contracts.map((c: { contractId: string }) => c.contractId),
    expectedIds,
  )

  const actionIdSet = new Set(actionReg.actions.map((a: { actionId: string }) => a.actionId))
  for (const contract of registry.contracts) {
    assert.ok(contract.schemaHash && contract.schemaHash.length === 64)
    for (const methodPath of contract.dataSourceMethods) {
      if (methodPath.startsWith('storage.')) {
        const key = methodPath.slice('storage.'.length)
        assert.equal(typeof (ds.storage as unknown as Record<string, unknown>)[key], 'function', `Missing storage method ${methodPath}`)
      } else {
        assert.equal(typeof (ds as unknown as Record<string, unknown>)[methodPath], 'function', `Missing V40DataSource method ${methodPath}`)
      }
    }
    for (const actId of contract.actionIds) {
      assert.ok(actionIdSet.has(actId), `Contract ${contract.contractId} references unknown actionId ${actId}`)
    }
  }
})

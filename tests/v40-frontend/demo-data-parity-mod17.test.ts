import assert from 'node:assert/strict'
import test from 'node:test'
import { createV40DemoDataSource } from '../../lib/v40-frontend/demo-adapters/v40DemoDataSource.ts'
import {
  createSeedHtmlSkuMeta,
  createSeedSkus,
  V40_BRAND_NAMES,
} from '../../lib/v40-frontend/fixtures/v40SeedFixtures.ts'

test('MOD-17 canonical 72-SKU dataset matches HTML V40 seed()', () => {
  const skus = createSeedSkus()
  const meta = createSeedHtmlSkuMeta()

  assert.equal(skus.length, 72)
  assert.equal(meta.length, 72)
  assert.equal(new Set(skus.map(s => s.id)).size, 72)
  assert.equal(skus.filter(s => s.status === 'active').length, 64)
  assert.equal(skus.filter(s => s.status === 'draft').length, 8)
  assert.equal(meta.filter(m => m.hasImage).length, 64)
  assert.equal(meta.filter(m => Boolean(m.tiktokCode)).length, 64)
  assert.equal(meta.filter(m => m.approved).length, 64)
  assert.equal(skus.filter(s => s.priceVnd === 0).length, 8)

  assert.equal(skus[0].id, 'Female AI_SKU-1')
  assert.equal(skus[0].sku, 'SKU-1')
  assert.equal(skus[0].name, 'Sữa rửa mặt dịu nhẹ')
  assert.equal(skus[0].priceVnd, 129000)
  assert.equal(skus[71].id, 'Curel_SKU-9')
  assert.equal(skus[71].status, 'draft')
  assert.equal(skus[71].priceVnd, 249000)

  for (const brand of V40_BRAND_NAMES) {
    assert.equal(skus.filter(s => s.brandName === brand).length, 9, `Expected 9 SKUs for ${brand}`)
  }
})

test('MOD-17 role visibility, brand linkedSkusCount, stale localStorage purge, and resetDemo', async () => {
  const storageMap = new Map<string, string>([
    ['ada_v40_demo_v2', JSON.stringify({ version: 2, skus: [{ id: 'SKU-001' }] })],
  ])
  const prevWindow = globalThis.window
  ;(globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v)
      },
      removeItem: (k: string) => {
        storageMap.delete(k)
      },
    },
  }

  try {
    const ds = createV40DemoDataSource({ enablePersistence: true })
    assert.equal(storageMap.has('ada_v40_demo_v2'), false, 'Legacy v2 key must be purged so 3-SKU snapshot cannot shadow v3')

    const adminSkus = await ds.listProductSkus()
    assert.equal(adminSkus.ok, true)
    if (adminSkus.ok) assert.equal(adminSkus.data.length, 72)

    const brandsRes = await ds.listBrands()
    assert.equal(brandsRes.ok, true)
    if (brandsRes.ok) {
      assert.equal(brandsRes.data.length, 8)
      assert.ok(brandsRes.data.every(b => b.linkedSkusCount === 9))
    }

    await ds.demoControls.switchRole('Leader')
    const leaderSkus = await ds.listProductSkus()
    assert.equal(leaderSkus.ok, true)
    if (leaderSkus.ok) assert.equal(leaderSkus.data.length, 36)

    await ds.demoControls.switchRole('Member')
    const memberSkus = await ds.listProductSkus()
    assert.equal(memberSkus.ok, true)
    if (memberSkus.ok) {
      assert.equal(memberSkus.data.length, 32)
      assert.ok(memberSkus.data.every(s => s.status === 'active'))
    }

    await ds.demoControls.switchRole('Admin')
    const added = await ds.upsertProductSku({
      sku: 'TEST-73',
      name: 'Temp Added SKU',
      brandName: 'ADA',
      priceVnd: 199000,
      stockCount: 10,
      status: 'active',
      variantsCount: 1,
    })
    assert.equal(added.ok, true)
    const afterAdd = await ds.listProductSkus()
    assert.equal(afterAdd.ok && afterAdd.data.length, 73)

    await ds.demoControls.resetDemo()
    const afterReset = await ds.listProductSkus()
    assert.equal(afterReset.ok, true)
    if (afterReset.ok) assert.equal(afterReset.data.length, 72)
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window
    } else {
      ;(globalThis as unknown as { window: unknown }).window = prevWindow
    }
  }
})

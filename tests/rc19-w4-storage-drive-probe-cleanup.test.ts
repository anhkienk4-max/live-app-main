import assert from 'node:assert/strict'
import test from 'node:test'
import type { FileProviderMetadata } from '@/lib/files/fileProvider'
import { cleanupExpectedDriveProbeFile, isExpectedDriveProbeFile } from '@/lib/server/operationalStorageDriveProbeHandler'

const fileId = 'synthetic-probe-file-1'
const probeName = 'rc19-synthetic-probe-test-run.txt'
const folderId = '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P'
const size = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n').byteLength
const expected: FileProviderMetadata = {
  id: fileId, name: probeName, kind: 'file', mime_type: 'text/plain',
  size_bytes: size, parent_ids: [folderId], trashed: false,
}

for (const [name, change] of [
  ['wrong id', { id: 'unrelated-id' }],
  ['wrong name', { name: 'unrelated.txt' }],
  ['folder', { kind: 'folder' }],
  ['wrong MIME', { mime_type: 'image/png' }],
  ['wrong size', { size_bytes: 1 }],
  ['wrong parent', { parent_ids: ['unrelated-folder'] }],
  ['multiple parents', { parent_ids: [folderId, 'unrelated-folder'] }],
  ['missing parent', { parent_ids: undefined }],
] as Array<[string, Partial<FileProviderMetadata>]>) {
  test('G11 cleanup refuses ' + name + ' without trashing anything', async () => {
    let deletes = 0
    const metadata = { ...expected, ...change }
    assert.equal(isExpectedDriveProbeFile(metadata, fileId, probeName), false)
    const result = await cleanupExpectedDriveProbeFile({
      getMetadata: async () => metadata,
      delete: async () => { deletes += 1 },
    }, fileId, probeName)
    assert.equal(result, 'pending_reconciliation')
    assert.equal(deletes, 0)
  })
}

test('G11 cleanup verifies exact synthetic file before and after trashing', async () => {
  let deletes = 0
  const storage = {
    getMetadata: async () => ({ ...expected, trashed: deletes === 1 }),
    delete: async () => { deletes += 1 },
  }
  assert.equal(await cleanupExpectedDriveProbeFile(storage, fileId, probeName), 'trashed')
  assert.equal(deletes, 1)
  assert.equal(await cleanupExpectedDriveProbeFile(storage, fileId, probeName), 'trashed')
  assert.equal(deletes, 1, 'retry must not repeat an already verified trash operation')
})

test('G11 cleanup never claims success for unverified trash response', async () => {
  let deletes = 0
  assert.equal(await cleanupExpectedDriveProbeFile({
    getMetadata: async () => ({ ...expected, ...(deletes ? { id: 'unrelated-id', trashed: true } : {}) }),
    delete: async () => { deletes += 1 },
  }, fileId, probeName), 'pending_reconciliation')
  assert.equal(deletes, 1)
})

test('G11 cleanup fails closed for missing trash state', async () => {
  let deletes = 0
  assert.equal(await cleanupExpectedDriveProbeFile({
    getMetadata: async () => ({ ...expected, trashed: undefined }),
    delete: async () => { deletes += 1 },
  }, fileId, probeName), 'pending_reconciliation')
  assert.equal(deletes, 0)
})

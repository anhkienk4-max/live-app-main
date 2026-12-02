import { createHash } from 'node:crypto'

type Row = Record<string, unknown>
type CloudProvider = 'google_drive' | 'onedrive'
type Reference = { provider: CloudProvider; external_file_id: string }
type ReadbackStorage = {
  getMetadata(reference: Reference): Promise<{
    id: string; kind?: string; trashed?: boolean; parent_ids?: string[]; mime_type?: string; size_bytes?: number
  }>
  read(reference: Reference): Promise<Uint8Array>
}

export async function verifyReportArtifactReadback(
  storage: ReadbackStorage, row: Row, provider: CloudProvider,
  parentId: string, checksum: string, sizeBytes: number, mimeType: string,
): Promise<Uint8Array> {
  const fail = () => new Error('REPORT_ARTIFACT_PROVIDER_READBACK_FAILED')
  if (row.provider !== provider || row.external_parent_id !== parentId
    || typeof row.external_file_id !== 'string' || !row.external_file_id.trim()
    || row.checksum_sha256 !== checksum || row.size_bytes !== sizeBytes || row.mime_type !== mimeType) throw fail()
  if (!parentId.trim() || !/^[a-f0-9]{64}$/u.test(checksum) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || !mimeType.trim()) throw fail()
  const reference: Reference = { provider, external_file_id: row.external_file_id }
  const metadata = await storage.getMetadata(reference)
  if (metadata.id !== reference.external_file_id || metadata.kind !== 'file'
    || metadata.trashed === true || (provider === 'google_drive' && metadata.trashed !== false)
    || metadata.parent_ids?.length !== 1 || metadata.parent_ids[0] !== parentId
    || metadata.mime_type !== mimeType || metadata.size_bytes !== sizeBytes) throw fail()
  const bytes = await storage.read(reference)
  if (bytes.byteLength !== sizeBytes || createHash('sha256').update(bytes).digest('hex') !== checksum) throw fail()
  return bytes
}

// The winning receipt may point at the file just uploaded (lost response) or at
// a different upload (unique-key race). Never delete the winning reference.
export async function reconcileConcurrentReportArtifact(input: {
  winner: Row; uploaded: Reference;
  cleanup: () => Promise<void>;
  verify: (winner: Row) => Promise<void>;
  hasDeletion: (id: string) => Promise<boolean>;
}): Promise<Row> {
  const { winner, uploaded } = input
  const sameReference = winner.provider === uploaded.provider && winner.external_file_id === uploaded.external_file_id
  if (!sameReference) {
    try { await input.cleanup() }
    catch { throw new Error('REPORT_ARTIFACT_UPLOAD_CLEANUP_FAILED') }
  }
  if (winner.provider !== uploaded.provider) throw new Error('REPORT_ARTIFACT_PROVIDER_CONFLICT')
  if (typeof winner.id !== 'string' || await input.hasDeletion(winner.id)) throw new Error('REPORT_ARTIFACT_DELETE_IN_PROGRESS')
  await input.verify(winner)
  if (await input.hasDeletion(winner.id)) throw new Error('REPORT_ARTIFACT_DELETE_IN_PROGRESS')
  return winner
}

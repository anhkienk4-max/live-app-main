import 'server-only'

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { FileProviderMetadata } from '@/lib/files/fileProvider'

import { fileStorageService, createFileStorageService } from '@/lib/services/fileStorageService'
import { createSupabaseAdminClient } from '@/lib/server/supabaseAdmin'
import { verifyAttendanceDriveWriteAcl } from '@/lib/server/attendanceDriveAcl'
import {
  authorizationErrorResponse,
  isAuthorizationError,
  requireRole,
  type ServerUserResolver,
} from '@/lib/server/authGuards'
import { hasExactOrigin, readJsonBody, RequestBodyError } from '@/lib/server/apiSecurity'

const UAT_FOLDER_ID = '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P'
const EXPECTED_PARENT_ID = '177g-GBHRY06rHx9ID8rpQOqR-uve9-kj'
const PROBE_BYTES = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')

type ProbeStorage = Pick<ReturnType<typeof createFileStorageService>, 'upload' | 'read' | 'getMetadata' | 'delete'>
/** Only a uniquely named synthetic file in the exact approved UAT folder may be trashed. */
export function isExpectedDriveProbeFile(metadata: FileProviderMetadata, fileId: string, probeName: string): boolean {
  return metadata.id === fileId && metadata.kind === 'file'
    && metadata.name === probeName && metadata.mime_type === 'text/plain'
    && metadata.size_bytes === PROBE_BYTES.byteLength
    && metadata.parent_ids?.length === 1 && metadata.parent_ids[0] === UAT_FOLDER_ID
}

export async function cleanupExpectedDriveProbeFile(
  storage: Pick<ProbeStorage, 'getMetadata' | 'delete'>,
  fileId: string,
  probeName: string,
): Promise<'trashed' | 'pending_reconciliation'> {
  const reference = { provider: 'google_drive' as const, external_file_id: fileId }
  const before = await storage.getMetadata(reference)
  if (!isExpectedDriveProbeFile(before, fileId, probeName)) return 'pending_reconciliation'
  if (before.trashed === true) return 'trashed'
  if (before.trashed !== false) return 'pending_reconciliation'
  await storage.delete(reference)
  const after = await storage.getMetadata(reference)
  return isExpectedDriveProbeFile(after, fileId, probeName) && after.trashed === true
    ? 'trashed' : 'pending_reconciliation'
}

const unavailable = () => Response.json({ ok: false, error: { code: 'STORAGE_PROBE_DISABLED' } }, {
  status: 404,
  headers: { 'Cache-Control': 'no-store' },
})

/** A production probe must expire on the immutable deployment itself.
 * Removing Vercel project env values only affects future deployments. */
export function isOperationalStorageDriveProbeEnabled(
  env: Record<string, string | undefined>,
  now = Date.now(),
): boolean {
  if (env.RC19_STORAGE_DRIVE_PROBE_ENABLED !== 'true') return false
  if (env.VERCEL_ENV !== 'production' && env.NODE_ENV !== 'production') return true
  const startRaw = env.RC19_STORAGE_DRIVE_PROBE_WINDOW_START
  const endRaw = env.RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT
  if (!startRaw || !endRaw || !Number.isFinite(now)) return false
  const start = Date.parse(startRaw)
  const end = Date.parse(endRaw)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false
  if (new Date(start).toISOString() !== startRaw || new Date(end).toISOString() !== endRaw) return false
  return end > start && end - start <= 60 * 60 * 1000 && now >= start && now < end
}

function safeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  return /^[A-Z][A-Z0-9_]{1,100}$/u.test(message) ? message : 'STORAGE_PROBE_FAILED'
}

export function createOperationalStorageDriveProbeHandler(dependencies: {
  env?: Record<string, string | undefined>
  resolveUser?: ServerUserResolver
  createClient?: () => SupabaseClient
  storage?: ProbeStorage
  verifyPrivateFolderAcl?: (folderId: string) => Promise<void>
} = {}) {
  const env = dependencies.env ?? process.env
  const clientFactory = dependencies.createClient ?? createSupabaseAdminClient
  const storage = dependencies.storage ?? fileStorageService
  const verifyPrivateFolderAcl = dependencies.verifyPrivateFolderAcl ?? (async (folderId: string) => {
    await verifyAttendanceDriveWriteAcl(folderId, env)
  })

  return async function POST(request: Request) {
    if (!hasExactOrigin(request)) {
      return Response.json({ ok: false, error: { code: 'STORAGE_PROBE_ORIGIN_INVALID' } }, {
        status: 403, headers: { 'Cache-Control': 'no-store' },
      })
    }
    try {
      const actor = await requireRole(request, 'admin', dependencies.resolveUser)
      if (!isOperationalStorageDriveProbeEnabled(env)) return unavailable()

      const body = await readJsonBody(request, 4096)
      if (!body || typeof body !== 'object' || Array.isArray(body) || !('mode' in body)
        || (body.mode !== 'metadata' && body.mode !== 'upload_readback')) {
        return Response.json({ ok: false, error: { code: 'STORAGE_PROBE_REQUEST_INVALID' } }, { status: 400 })
      }

      const client = clientFactory()
      const limited = await client.rpc('claim_operational_storage_drive_probe_rate_limit', {
        p_actor_auth_user_id: actor.id,
        p_limit: 3,
        p_window_seconds: 600,
      })
      if (limited.error) throw new Error('STORAGE_PROBE_RATE_LIMIT_UNAVAILABLE')
      if (limited.data !== true) {
        return Response.json({ ok: false, error: { code: 'STORAGE_PROBE_RATE_LIMITED' } }, {
          status: 429, headers: { 'Cache-Control': 'no-store' },
        })
      }

      const run = await client.from('operational_storage_drive_probe_runs').insert({
        actor_auth_user_id: actor.id,
        actor_business_user_id: actor.businessUserId ?? null,
        actor_role: 'admin',
        mode: body.mode,
        status: 'started',
        folder_id: UAT_FOLDER_ID,
        expected_parent_id: EXPECTED_PARENT_ID,
      }).select('id').single()
      if (run.error || !run.data) throw new Error('STORAGE_PROBE_AUDIT_WRITE_FAILED')

      const runId = String((run.data as { id: string }).id)
      const probeName = `rc19-synthetic-probe-${runId}.txt`
      let providerFileId: string | null = null
      let providerParentId: string | null = null
      let checksum: string | null = null
      let canAddChildren: boolean | null = null
      let readbackVerified = false
      let folderAclVerified = false
      let cleanupStatus: 'not_applicable' | 'trashed' | 'pending_reconciliation' = 'not_applicable'
      let errorCode: string | null = null

      try {
        const folder = await storage.getMetadata(UAT_FOLDER_ID, 'google_drive')
        canAddChildren = folder.capabilities?.canAddChildren ?? null
        if (folder.id !== UAT_FOLDER_ID || folder.kind !== 'folder' || folder.trashed !== false
          || folder.parent_ids?.length !== 1 || folder.parent_ids[0] !== EXPECTED_PARENT_ID || canAddChildren !== true) {
          throw new Error('STORAGE_PROBE_FOLDER_VALIDATION_FAILED')
        }

        // The provider runtime must verify the actual UAT folder's ACL. Owner
        // connector metadata or writable capability alone is not proof of privacy.
        await verifyPrivateFolderAcl(UAT_FOLDER_ID)
        folderAclVerified = true

        if (body.mode === 'upload_readback') {
          checksum = createHash('sha256').update(PROBE_BYTES).digest('hex')
          const uploaded = await storage.upload({
            name: probeName,
            mime_type: 'text/plain',
            size_bytes: PROBE_BYTES.byteLength,
            checksum_sha256: checksum,
            content: PROBE_BYTES,
            entity_type: 'attachment',
            entity_id: runId,
            created_by: actor.businessUserId ?? actor.id,
            logical_path: 'RC19_UAT_PROBE',
            external_parent_id: UAT_FOLDER_ID,
            destination: { provider: 'google_drive', external_folder_id: UAT_FOLDER_ID },
          })
          cleanupStatus = 'pending_reconciliation'
          // A foreign provider ID is not a Google Drive file reference. Never
          // persist or use it for Drive metadata lookup or failure cleanup.
          if (uploaded.asset.provider !== 'google_drive') {
            throw new Error('STORAGE_PROBE_UPLOAD_PROVIDER_MISMATCH')
          }
          providerFileId = uploaded.asset.external_file_id
          providerParentId = uploaded.asset.external_parent_id ?? null
          if (!providerFileId || providerParentId !== UAT_FOLDER_ID) {
            throw new Error('STORAGE_PROBE_UPLOAD_PARENT_MISMATCH')
          }

          const reference = { provider: 'google_drive' as const, external_file_id: providerFileId }
          const metadata = await storage.getMetadata(reference)
          if (!isExpectedDriveProbeFile(metadata, providerFileId, probeName) || metadata.trashed !== false) {
            throw new Error('STORAGE_PROBE_READBACK_MISMATCH')
          }
          const bytes = await storage.read(reference)
          readbackVerified = bytes.byteLength === PROBE_BYTES.byteLength
            && createHash('sha256').update(bytes).digest('hex') === checksum
          if (!readbackVerified) throw new Error('STORAGE_PROBE_READBACK_MISMATCH')

          cleanupStatus = await cleanupExpectedDriveProbeFile(storage, providerFileId, probeName)
          if (cleanupStatus !== 'trashed') throw new Error('STORAGE_PROBE_CLEANUP_UNVERIFIED')
        }
      } catch (error) {
        errorCode = safeErrorCode(error)
        if (providerFileId && cleanupStatus !== 'trashed') {
          try {
            cleanupStatus = await cleanupExpectedDriveProbeFile(storage, providerFileId, probeName)
          } catch {
            cleanupStatus = 'pending_reconciliation'
          }
        }
      }

      const passed = errorCode === null
      const auditFields = {
        status: passed ? 'passed' : 'failed',
        provider_file_id: providerFileId,
        provider_parent_id: providerParentId,
        checksum_sha256: checksum,
        folder_can_add_children: canAddChildren,
        readback_verified: readbackVerified,
        cleanup_status: cleanupStatus,
        error_code: errorCode,
      }
      const completedAt = new Date().toISOString()
      // PostgREST may return success for an update affecting zero rows.
      // Require one returned receipt for this started run, with matching evidence.
      const saved = await client.from('operational_storage_drive_probe_runs')
        .update({ ...auditFields, completed_at: completedAt })
        .eq('id', runId).eq('status', 'started')
        .select('id,' + Object.keys(auditFields).join(',') + ',completed_at').single()
      const receipt = saved.data as Record<string, unknown> | null
      if (saved.error || !receipt || receipt.id !== runId
        || Object.entries(auditFields).some(([key, value]) => receipt[key] !== value)
        || typeof receipt.completed_at !== 'string'
        || Date.parse(receipt.completed_at) !== Date.parse(completedAt)) {
        throw new Error('STORAGE_PROBE_AUDIT_WRITE_FAILED')
      }

      return Response.json({
        ok: passed,
        run_id: runId,
        folder_id: UAT_FOLDER_ID,
        expected_parent_id: EXPECTED_PARENT_ID,
        provider_file_id: providerFileId,
        provider_parent_id: providerParentId,
        checksum_sha256: checksum,
        readback_verified: readbackVerified,
        folder_acl_verified: folderAclVerified,
        cleanup_status: cleanupStatus,
        ...(errorCode ? { error: { code: errorCode } } : {}),
      }, { status: passed ? 200 : 502, headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
      if (isAuthorizationError(error)) return authorizationErrorResponse(error)
      if (error instanceof RequestBodyError) {
        return Response.json({ ok: false, error: { code: error.code } }, { status: error.status })
      }
      return Response.json({ ok: false, error: { code: safeErrorCode(error) } }, {
        status: 503, headers: { 'Cache-Control': 'no-store' },
      })
    }
  }
}

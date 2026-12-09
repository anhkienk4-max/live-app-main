#!/usr/bin/env node
/**
 * Retired direct-provider G11 verifier.
 * Historical rehearsal evidence remains in Git history. This entrypoint must
 * not upload to the configured Drive root or bypass application authorization,
 * fixed UAT-folder identity, rate limiting, audit, ACL and verified cleanup.
 */
console.error(JSON.stringify({
  status: 'BLOCKED',
  code: 'G11_LEGACY_DIRECT_ROOT_PROBE_RETIRED',
  required_path: '/api/internal/storage-drive-probe',
  required_method: 'POST',
  required_mode: 'upload_readback',
  prerequisite: 'Explicitly authorized Admin session on the reviewed application with RC19_STORAGE_DRIVE_PROBE_ENABLED=true and a valid current RC19_STORAGE_DRIVE_PROBE_WINDOW_START / RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT window (max 60 minutes); use only the fixed UAT folder. Verify runtime ACL, bytes, checksum, audit and cleanup; independently verify relogin and report/attendance scope. No direct provider root upload.',
}, null, 2))
process.exitCode = 2

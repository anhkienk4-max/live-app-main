import assert from 'node:assert/strict'
import test from 'node:test'

import { createFileProviderRegistry } from '@/lib/server/fileProviderRegistry'
import { createFileProviderDiagnosticsGetHandler } from '@/lib/server/fileProviderDiagnosticsRouteHandler'

const configuredEnv = {
  NODE_ENV: 'production',
  FILE_STORAGE_ENABLED: 'true',
  FILE_PROVIDER: 'google_drive',
  GOOGLE_DRIVE_AUTH_MODE: 'oauth_refresh_token',
  GOOGLE_DRIVE_ROOT_FOLDER_ID: 'google-root-secret',
  GOOGLE_DRIVE_CLIENT_ID: 'google-client-secret',
  GOOGLE_DRIVE_CLIENT_SECRET: 'google-client-secret-value',
  GOOGLE_DRIVE_REFRESH_TOKEN: 'google-refresh-secret',
  ONEDRIVE_CLIENT_ID: 'microsoft-client-secret',
  ONEDRIVE_CLIENT_SECRET: 'microsoft-client-secret-value',
  ONEDRIVE_REFRESH_TOKEN: 'microsoft-refresh-secret',
  ONEDRIVE_TENANT_ID: 'tenant-secret',
}

const admin = { id: 'admin-auth', systemPermission: 'admin' as const, businessUserId: 'business-admin' }
const adminRow = {
  id: admin.businessUserId, auth_user_id: admin.id, system_permission: 'admin',
  status: 'active', account_status: 'active', archived_at: null, deleted_at: null,
}
const leader = { id: 'leader-auth', systemPermission: 'leader' as const, businessUserId: 'business-2' }
const member = { id: 'member-auth', systemPermission: 'member' as const, businessUserId: 'business-3' }

function request() {
  return new Request('https://preview.example.test/api/internal/file-provider-diagnostics')
}

function handlerFor(
  env: Record<string, string | undefined> = configuredEnv,
  resolveUser: Parameters<typeof createFileProviderDiagnosticsGetHandler>[0]['resolveUser'] = async () => admin,
  googleDriveHealthCheck: Parameters<typeof createFileProviderDiagnosticsGetHandler>[0]['googleDriveHealthCheck'] = async () => ({ root_readable: true, root_can_add_children: true }),
) {
  return createFileProviderDiagnosticsGetHandler({ env, resolveUser, googleDriveHealthCheck,
    readServerBusinessUser: async id => id === admin.businessUserId ? adminRow : null,
  })
}

test('diagnostics require authentication and admin permission', async () => {
  const unauthenticated = await handlerFor(configuredEnv, async () => null)(request())
  assert.equal(unauthenticated.status, 401)
  assert.deepEqual(await unauthenticated.json(), {
    supabase_url_present: false,
    supabase_anon_key_present: false,
    auth_cookie_present: false,
    authenticated_user_resolved: false,
    business_user_mapped: false,
  })

  for (const actor of [leader, member]) {
    const unauthorized = await handlerFor(configuredEnv, async () => actor)(request())
    assert.equal(unauthorized.status, 403)
    assert.deepEqual(await unauthorized.json(), {
      supabase_url_present: false,
      supabase_anon_key_present: false,
      auth_cookie_present: false,
      authenticated_user_resolved: true,
      business_user_mapped: true,
    })
  }
  assert.equal((await handlerFor()(request())).status, 200)
})

test('diagnostics expose only safe provider presence booleans and no-store responses', async () => {
  const response = await handlerFor()(request())
  const body = await response.json() as Record<string, unknown>
  const serialized = JSON.stringify(body)

  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  for (const secret of [
    configuredEnv.GOOGLE_DRIVE_ROOT_FOLDER_ID,
    configuredEnv.GOOGLE_DRIVE_CLIENT_ID,
    configuredEnv.GOOGLE_DRIVE_CLIENT_SECRET,
    configuredEnv.GOOGLE_DRIVE_REFRESH_TOKEN,
    configuredEnv.ONEDRIVE_CLIENT_ID,
    configuredEnv.ONEDRIVE_CLIENT_SECRET,
    configuredEnv.ONEDRIVE_REFRESH_TOKEN,
    configuredEnv.ONEDRIVE_TENANT_ID,
  ]) {
    assert.equal(serialized.includes(secret), false)
  }
  assert.deepEqual(body.google_drive, {
    auth_mode: 'oauth_refresh_token',
    root_folder_id_present: true,
    client_id_present: true,
    client_secret_present: true,
    refresh_token_present: true,
    service_account_email_present: false,
    private_key_present: false,
    configured: true,
    root_readable: true,
    root_can_add_children: true,
  })
  assert.deepEqual(body.onedrive, {
    client_id_present: true,
    client_secret_present: true,
    refresh_token_present: true,
    tenant_id_present: true,
    configured: true,
  })
  assert.deepEqual(body.supabase, {
    public_project_ref: null,
    server_project_ref: null,
    targets_match: false,
    production_uat_ready: false,
    staging_preview_ready: false,
    production_target_detected: false,
    anon_key_present: false,
    server_secret_present: false,
    validation_error: 'ENV_SUPABASE_CONFIG_REQUIRED',
    deployment_commit_sha: null,
    server_binding_readback: 'not_run',
  })
})

test('admin diagnostics prove a staging Preview target without exposing URLs or credentials', async () => {
  const env = {
    ...configuredEnv,
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'preview',
    VERCEL_TARGET_ENV: 'preview',
    NEXT_PUBLIC_SUPABASE_URL: 'https://amagnzebmmuqiptmrjmc.supabase.co',
    SUPABASE_URL: 'https://amagnzebmmuqiptmrjmc.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'staging-anon-secret',
    SUPABASE_SECRET_KEY: 'staging-service-secret',
  }
  const body = await (await handlerFor(env)(request())).json() as { supabase: Record<string, unknown> }
  const serialized = JSON.stringify(body)

  assert.deepEqual(body.supabase, {
    public_project_ref: 'amagnzebmmuqiptmrjmc',
    server_project_ref: 'amagnzebmmuqiptmrjmc',
    targets_match: true,
    production_uat_ready: false,
    staging_preview_ready: true,
    production_target_detected: false,
    anon_key_present: true,
    server_secret_present: true,
    validation_error: null,
    deployment_commit_sha: null,
    server_binding_readback: 'verified',
  })
  for (const secret of [env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, env.SUPABASE_SECRET_KEY]) {
    assert.equal(serialized.includes(secret), false)
  }
})

test('admin diagnostics attest only the matching Production target and sanitized deployed SHA', async () => {
  const env = {
    ...configuredEnv,
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'production',
    VERCEL_TARGET_ENV: 'production',
    VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40),
    NEXT_PUBLIC_SUPABASE_URL: 'https://eabriaizfbxilgtmtrca.supabase.co',
    SUPABASE_URL: 'https://eabriaizfbxilgtmtrca.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'production-anon-secret',
    SUPABASE_SECRET_KEY: 'production-server-secret',
  }
  const body = await (await handlerFor(env)(request())).json() as { supabase: Record<string, unknown> }
  const serialized = JSON.stringify(body)

  assert.deepEqual(body.supabase, {
    public_project_ref: 'eabriaizfbxilgtmtrca',
    server_project_ref: 'eabriaizfbxilgtmtrca',
    targets_match: true,
    production_uat_ready: true,
    staging_preview_ready: false,
    production_target_detected: true,
    anon_key_present: true,
    server_secret_present: true,
    validation_error: null,
    deployment_commit_sha: 'a'.repeat(40),
    server_binding_readback: 'verified',
  })
  assert.equal(serialized.includes(env.NEXT_PUBLIC_SUPABASE_URL), false)
  assert.equal(serialized.includes(env.NEXT_PUBLIC_SUPABASE_ANON_KEY), false)
  assert.equal(serialized.includes(env.SUPABASE_SECRET_KEY), false)
})

test('admin diagnostics fail closed when Preview server target is Production', async () => {
  const env = {
    ...configuredEnv,
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'preview',
    VERCEL_TARGET_ENV: 'preview',
    NEXT_PUBLIC_SUPABASE_URL: 'https://amagnzebmmuqiptmrjmc.supabase.co',
    SUPABASE_URL: 'https://egdjnpmoasarrttvhgds.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'staging-anon-secret',
    SUPABASE_SECRET_KEY: 'production-secret',
  }
  const body = await (await handlerFor(env)(request())).json() as { supabase: Record<string, unknown> }

  assert.equal(body.supabase.targets_match, false)
  assert.equal(body.supabase.staging_preview_ready, false)
  assert.equal(body.supabase.production_target_detected, true)
  assert.equal(body.supabase.validation_error, 'ENV_PRODUCTION_TARGET_FORBIDDEN')
})

test('admin diagnostics preserve invalid whitespace server overrides instead of reporting a matching target', async () => {
  const env = {
    ...configuredEnv,
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'preview',
    VERCEL_TARGET_ENV: 'preview',
    NEXT_PUBLIC_SUPABASE_URL: 'https://amagnzebmmuqiptmrjmc.supabase.co',
    SUPABASE_URL: '   ',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'staging-anon-secret',
    SUPABASE_SECRET_KEY: 'staging-service-secret',
  }
  const body = await (await handlerFor(env)(request())).json() as { supabase: Record<string, unknown> }

  assert.equal(body.supabase.server_project_ref, null)
  assert.equal(body.supabase.targets_match, false)
  assert.equal(body.supabase.staging_preview_ready, false)
  assert.equal(body.supabase.validation_error, 'ENV_SUPABASE_URL_INVALID')
})

test('auth diagnostics expose only booleans and never cookie or Supabase values', async () => {
  const env = {
    ...configuredEnv,
    NEXT_PUBLIC_SUPABASE_URL: 'https://staging-secret.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-secret',
  }
  const cookie = 'sb-secret-auth-token=refresh-token-secret'
  const response = await handlerFor(env, async () => null)(new Request(request(), {
    headers: { cookie },
  }))
  const body = await response.json() as Record<string, unknown>
  const serialized = JSON.stringify(body)

  assert.equal(response.status, 401)
  assert.deepEqual(body, {
    supabase_url_present: true,
    supabase_anon_key_present: true,
    auth_cookie_present: true,
    authenticated_user_resolved: false,
    business_user_mapped: false,
  })
  assert.equal(serialized.includes(env.NEXT_PUBLIC_SUPABASE_URL), false)
  assert.equal(serialized.includes(env.NEXT_PUBLIC_SUPABASE_ANON_KEY), false)
  assert.equal(serialized.includes(cookie), false)
  assert.equal(serialized.includes('refresh-token-secret'), false)
})

test('missing Google input reports its boolean as false and configured as false', async () => {
  const env = { ...configuredEnv, GOOGLE_DRIVE_REFRESH_TOKEN: undefined }
  const body = await (await handlerFor(env)(request())).json() as { google_drive: Record<string, unknown> }
  assert.equal(body.google_drive.refresh_token_present, false)
  assert.equal(body.google_drive.configured, false)
  assert.equal(body.google_drive.root_readable, null)
  assert.equal(body.google_drive.root_can_add_children, null)
})

test('diagnostics report root readability and child capability without exposing health-check errors', async () => {
  const denied = await handlerFor(configuredEnv, async () => admin, async () => ({
    root_readable: true,
    root_can_add_children: false,
  }))(request())
  const deniedBody = await denied.json() as { google_drive: Record<string, unknown> }
  assert.equal(deniedBody.google_drive.root_readable, true)
  assert.equal(deniedBody.google_drive.root_can_add_children, false)

  const failed = await handlerFor(configuredEnv, async () => admin, async () => {
    throw new Error('refresh_token=private-value')
  })(request())
  const failedBody = await failed.json() as { google_drive: Record<string, unknown> }
  const serialized = JSON.stringify(failedBody)
  assert.equal(failedBody.google_drive.root_readable, null)
  assert.equal(failedBody.google_drive.root_can_add_children, null)
  assert.equal(failedBody.google_drive.root_capability_error, 'GOOGLE_DRIVE_ROOT_CHECK_FAILED')
  assert.equal(serialized.includes('private-value'), false)
})

test('registry diagnostics match the existing provider registry availability', async () => {
  const body = await (await handlerFor()(request())).json() as {
    registry: { default_provider: string; google_drive_available: boolean; onedrive_available: boolean }
  }
  const registry = createFileProviderRegistry({ env: configuredEnv })
  const availability = registry.getAvailability()
  assert.equal(body.registry.default_provider, registry.defaultProviderName)
  assert.equal(body.registry.google_drive_available, availability.google_drive)
  assert.equal(body.registry.onedrive_available, availability.onedrive)
})

test('configured Production is not ready without exact server database readback', async () => {
  const env = {
    ...configuredEnv, VERCEL: '1', VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'production',
    NEXT_PUBLIC_SUPABASE_URL: 'https://eabriaizfbxilgtmtrca.supabase.co',
    SUPABASE_URL: 'https://eabriaizfbxilgtmtrca.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-fixture', SUPABASE_SECRET_KEY: 'secret-fixture',
  }
  for (const row of [null, { ...adminRow, auth_user_id: 'foreign-auth' },
    { ...adminRow, id: 'foreign-business' }, { ...adminRow, system_permission: 'leader' },
    { ...adminRow, status: 'inactive' }, { ...adminRow, account_status: 'disabled' },
    { ...adminRow, archived_at: '2026-11-01' }, { ...adminRow, deleted_at: '2026-11-01' }]) {
    const response = await createFileProviderDiagnosticsGetHandler({
      env, resolveUser: async () => admin,
      googleDriveHealthCheck: async () => ({}),
      readServerBusinessUser: async id => { assert.equal(id, admin.businessUserId); return row },
    })(request())
    const body = await response.json()
    assert.equal(body.supabase.targets_match, true)
    assert.equal(body.supabase.production_uat_ready, false)
    assert.equal(body.supabase.server_binding_readback, 'mismatch')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(JSON.stringify(body).includes(admin.businessUserId), false)
    assert.equal(JSON.stringify(body).includes(admin.id), false)
  }
  const response = await createFileProviderDiagnosticsGetHandler({
    env, resolveUser: async () => admin,
    googleDriveHealthCheck: async () => ({}),
    readServerBusinessUser: async () => { throw new Error('private-provider-secret') },
  })(request())
  const body = await response.json()
  assert.equal(body.supabase.production_uat_ready, false)
  assert.equal(body.supabase.server_binding_readback, 'unavailable')
  assert.equal(JSON.stringify(body).includes('private-provider-secret'), false)
})

test('server binding probe does not run for denied actors or invalid configuration', async () => {
  let reads = 0
  const readServerBusinessUser = async () => { reads++; return adminRow }
  const unauthorized = await createFileProviderDiagnosticsGetHandler({
    env: configuredEnv, resolveUser: async () => member, readServerBusinessUser,
  })(request())
  assert.equal(unauthorized.status, 403)
  const unconfigured = await createFileProviderDiagnosticsGetHandler({
    env: configuredEnv, resolveUser: async () => admin, readServerBusinessUser,
    googleDriveHealthCheck: async () => ({}),
  })(request())
  const body = await unconfigured.json()
  assert.equal(body.supabase.server_binding_readback, 'not_run')
  assert.equal(reads, 0)
})

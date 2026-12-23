import 'server-only'

import {
  isAuthorizationError,
  requireRole,
  resolveServerUser,
  type ServerUserResolutionDiagnostics,
  type ServerUserResolver,
} from '@/lib/server/authGuards'
import {
  createFileProviderRegistry,
  isFileProviderConfigured,
} from '@/lib/server/fileProviderRegistry'
import {
  FileProviderError,
  isFileStorageEnabled,
} from '@/lib/server/fileProviderResolver'
import { resolveGoogleDriveAuthMode } from '@/lib/server/googleDriveAuth'
import { createSupabaseAdminClient } from '@/lib/server/supabaseAdmin'
import { verifySupabaseBinding, type ServerBindingReadback, type ServerBindingReader, type ServerBindingRow } from '@/lib/server/supabaseBindingReadback'
import {
  PRODUCTION_SUPABASE_REF,
  isProductionSupabaseRef,
  STAGING_SUPABASE_REF,
  SupabaseEnvironmentError,
  resolveSupabaseTarget,
  validateSupabaseEnvironment,
  type SupabaseEnvironment,
} from '@/lib/supabase/environmentIdentity'

type Environment = Record<string, string | undefined>

function present(env: Environment, name: string) {
  return Boolean(env[name]?.trim())
}

function safeErrorCode(error: unknown, fallback: string) {
  const code = error instanceof FileProviderError ? error.code : fallback
  return /^[A-Z][A-Z0-9_]*$/.test(code) ? code : fallback
}

function authDiagnostics(
  request: Request,
  env: Environment,
  resolution: ServerUserResolutionDiagnostics,
) {
  return {
    supabase_url_present: present(env, 'NEXT_PUBLIC_SUPABASE_URL'),
    supabase_anon_key_present: present(env, 'NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    auth_cookie_present: Boolean(request.headers.get('cookie')?.trim()),
    authenticated_user_resolved: resolution.authenticatedUserResolved,
    business_user_mapped: resolution.businessUserMapped,
  }
}

function supabaseDiagnostics(env: Environment) {
  const publicUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serverUrl = env.SUPABASE_URL || publicUrl
  let publicProjectRef: string | null = null
  let serverProjectRef: string | null = null
  let validationError: string | null = null

  try {
    if (publicUrl) publicProjectRef = resolveSupabaseTarget(publicUrl).projectRef
    if (serverUrl) serverProjectRef = resolveSupabaseTarget(serverUrl).projectRef
    validateSupabaseEnvironment(env as SupabaseEnvironment, 'runtime')
  } catch (error) {
    validationError = error instanceof SupabaseEnvironmentError ? error.code : 'ENV_SUPABASE_CONFIG_INVALID'
  }

  const targetsMatch = Boolean(publicProjectRef && serverProjectRef && publicProjectRef === serverProjectRef)
  return {
    public_project_ref: publicProjectRef,
    server_project_ref: serverProjectRef,
    targets_match: targetsMatch,
    production_uat_ready: env.VERCEL_ENV === 'production'
      && publicProjectRef === PRODUCTION_SUPABASE_REF
      && serverProjectRef === PRODUCTION_SUPABASE_REF
      && !validationError,
    staging_preview_ready: env.VERCEL_ENV === 'preview'
      && publicProjectRef === STAGING_SUPABASE_REF
      && serverProjectRef === STAGING_SUPABASE_REF
      && !validationError,
    production_target_detected: isProductionSupabaseRef(publicProjectRef) || isProductionSupabaseRef(serverProjectRef),
    anon_key_present: present(env, 'NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    server_secret_present: present(env, 'SUPABASE_SECRET_KEY'),
    validation_error: validationError,
    deployment_commit_sha: /^[a-f0-9]{40}$/i.test(env.VERCEL_GIT_COMMIT_SHA?.trim() ?? '')
      ? env.VERCEL_GIT_COMMIT_SHA!.trim().toLowerCase()
      : null,
  }
}

async function readServerBusinessUser(businessUserId: string): Promise<ServerBindingRow | null> {
  const { data, error } = await createSupabaseAdminClient().from('business_users')
    .select('id,auth_user_id,system_permission,status,account_status,archived_at,deleted_at')
    .eq('id', businessUserId).maybeSingle()
  if (error) throw new Error('SERVER_BINDING_READBACK_FAILED')
  return data as ServerBindingRow | null
}

async function providerDiagnostics(
  env: Environment,
  supabase: ReturnType<typeof supabaseDiagnostics> & { server_binding_readback: ServerBindingReadback },
  googleDriveHealthCheck?: (env: Environment) => Promise<{ root_readable?: boolean | null; root_can_add_children?: boolean | null }>,
) {
  const googleDriveAuth = (() => {
    try {
      return { auth_mode: resolveGoogleDriveAuthMode(env) }
    } catch (error) {
      return {
        auth_mode: 'configuration_error',
        configuration_error: safeErrorCode(error, 'GOOGLE_DRIVE_AUTH_FAILED'),
      }
    }
  })()

  const googleDrive = {
    ...googleDriveAuth,
    root_folder_id_present: present(env, 'GOOGLE_DRIVE_ROOT_FOLDER_ID'),
    client_id_present: present(env, 'GOOGLE_DRIVE_CLIENT_ID'),
    client_secret_present: present(env, 'GOOGLE_DRIVE_CLIENT_SECRET'),
    refresh_token_present: present(env, 'GOOGLE_DRIVE_REFRESH_TOKEN'),
    service_account_email_present: present(env, 'GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL'),
    private_key_present: present(env, 'GOOGLE_DRIVE_PRIVATE_KEY'),
    configured: isFileProviderConfigured('google_drive', env),
    root_readable: null as boolean | null,
    root_can_add_children: null as boolean | null,
  }
  const onedrive = {
    client_id_present: present(env, 'ONEDRIVE_CLIENT_ID'),
    client_secret_present: present(env, 'ONEDRIVE_CLIENT_SECRET'),
    refresh_token_present: present(env, 'ONEDRIVE_REFRESH_TOKEN'),
    tenant_id_present: present(env, 'ONEDRIVE_TENANT_ID'),
    configured: isFileProviderConfigured('onedrive', env),
  }

  try {
    const registry = createFileProviderRegistry({ env })
    const availability = registry.getAvailability()
    if (googleDrive.configured) {
      try {
        const root = googleDriveHealthCheck
          ? await googleDriveHealthCheck(env)
          : await registry.getProvider('google_drive').healthCheck()
        googleDrive.root_readable = root.root_readable ?? null
        googleDrive.root_can_add_children = root.root_can_add_children ?? null
      } catch (error) {
        Object.assign(googleDrive, { root_capability_error: safeErrorCode(error, 'GOOGLE_DRIVE_ROOT_CHECK_FAILED') })
      }
    }
    return {
      supabase,
      file_storage_enabled: isFileStorageEnabled(env),
      file_provider: registry.defaultProviderName,
      google_drive: googleDrive,
      onedrive,
      registry: {
        default_provider: registry.defaultProviderName,
        google_drive_available: availability.google_drive,
        onedrive_available: availability.onedrive,
      },
    }
  } catch (error) {
    const providerError = safeErrorCode(error, 'FILE_PROVIDER_CONFIGURATION_ERROR')
    return {
      supabase,
      file_storage_enabled: isFileStorageEnabled(env),
      file_provider: providerError,
      google_drive: googleDrive,
      onedrive,
      registry: {
        default_provider: providerError,
        google_drive_available: googleDrive.configured,
        onedrive_available: onedrive.configured,
      },
    }
  }
}

export function createFileProviderDiagnosticsGetHandler(options: {
  env?: Environment
  resolveUser?: ServerUserResolver
  readServerBusinessUser?: ServerBindingReader
  googleDriveHealthCheck?: (env: Environment) => Promise<{ root_readable?: boolean | null; root_can_add_children?: boolean | null }>
} = {}) {
  return async function GET(request: Request) {
    const env = options.env ?? process.env
    const resolution: ServerUserResolutionDiagnostics = {
      authenticatedUserResolved: false,
      businessUserMapped: false,
    }
    const resolveUser: ServerUserResolver = options.resolveUser
      ? async resolverRequest => {
          const user = await options.resolveUser!(resolverRequest)
          resolution.authenticatedUserResolved = Boolean(user)
          resolution.businessUserMapped = Boolean(user?.businessUserId)
          return user
        }
      : resolverRequest => resolveServerUser(resolverRequest, resolution)
    try {
      const actor = await requireRole(request, 'admin', resolveUser)
      const configured = supabaseDiagnostics(env)
      const readback = await verifySupabaseBinding(
        configured.production_uat_ready || configured.staging_preview_ready,
        actor,
        options.readServerBusinessUser ?? readServerBusinessUser,
      )
      const supabase = {
        ...configured,
        production_uat_ready: configured.production_uat_ready && readback === 'verified',
        staging_preview_ready: configured.staging_preview_ready && readback === 'verified',
        server_binding_readback: readback,
      }
      return Response.json(await providerDiagnostics(env, supabase, options.googleDriveHealthCheck), {
        headers: { 'Cache-Control': 'no-store' },
      })
    } catch (error) {
      if (isAuthorizationError(error)) {
        return Response.json(authDiagnostics(request, env, resolution), {
          status: error.status,
          headers: { 'Cache-Control': 'no-store' },
        })
      }
      return Response.json({
        ok: false,
        error: { code: 'FILE_PROVIDER_DIAGNOSTICS_UNAVAILABLE' },
      }, {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      })
    }
  }
}

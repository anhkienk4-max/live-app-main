import { isProductionSupabaseRef, resolveSupabaseTarget, SupabaseEnvironmentError } from '@/lib/supabase/environmentIdentity'

export type AuthMode = 'mock' | 'supabase'

export interface AuthModeEnvironment {
  nodeEnv?: string
  useMockData?: string
}

export interface SupabasePublicEnvironment {
  url?: string
  anonKey?: string
}

export interface SupabasePublicConfig {
  url: string
  anonKey: string
}

export function resolveAuthMode(environment: AuthModeEnvironment): AuthMode {
  return environment.nodeEnv === 'development'
    && environment.useMockData === 'true'
    ? 'mock'
    : 'supabase'
}

export function getAuthMode(): AuthMode {
  return resolveAuthMode({
    nodeEnv: process.env.NODE_ENV,
    useMockData: process.env.NEXT_PUBLIC_USE_MOCK_DATA,
  })
}

export interface V40DemoPreviewEnvironment {
  nodeEnv?: string
  vercelEnv?: string
  v40DemoPreview?: string
  localDemoPreview?: string
  serverVerifiedAttr?: boolean
}

export function resolveV40DemoPreviewMode(environment: V40DemoPreviewEnvironment): boolean {
  if (environment.v40DemoPreview !== 'true') return false
  if (environment.vercelEnv === 'production') return false
  if (environment.serverVerifiedAttr === false) return false
  if (environment.vercelEnv === 'preview') return true
  if (environment.vercelEnv) return false
  if (environment.serverVerifiedAttr === true) return true
  return (
    environment.nodeEnv === 'development' ||
    environment.nodeEnv === 'test' ||
    environment.localDemoPreview === 'true'
  )
}

export function isV40DemoPreviewMode(): boolean {
  const browserVerified =
    typeof document !== 'undefined'
      ? document.documentElement?.dataset?.v40Demo === '1'
      : undefined
  return resolveV40DemoPreviewMode({
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    v40DemoPreview: process.env.NEXT_PUBLIC_V40_DEMO_PREVIEW,
    localDemoPreview: process.env.V40_LOCAL_DEMO_PREVIEW,
    serverVerifiedAttr: browserVerified,
  })
}

export function resolveSupabasePublicConfig(
  environment: SupabasePublicEnvironment,
): SupabasePublicConfig | null {
  const url = environment.url?.trim()
  const anonKey = environment.anonKey?.trim()
  return url && anonKey ? { url, anonKey } : null
}

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  return resolveSupabasePublicConfig({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  })
}

export function requireSupabasePublicConfig(): SupabasePublicConfig {
  const config = getSupabasePublicConfig()
  if (!config) {
    throw new Error('Supabase authentication is not configured.')
  }
  const target = resolveSupabaseTarget(config.url)
  if (process.env.NODE_ENV === 'development' && isProductionSupabaseRef(target.projectRef)) {
    throw new SupabaseEnvironmentError('ENV_PRODUCTION_TARGET_FORBIDDEN')
  }
  return { ...config, url: target.url }
}

export function safeLocalRedirect(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/.test(value)) return '/'
  try {
    const parsed = new URL(value, 'https://redirect.invalid')
    if (parsed.origin !== 'https://redirect.invalid') return '/'
    return parsed.pathname + parsed.search + parsed.hash
  } catch { return '/' }
}

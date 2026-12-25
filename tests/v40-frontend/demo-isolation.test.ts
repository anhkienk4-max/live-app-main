import assert from 'node:assert/strict'
import test from 'node:test'
import { NextRequest, NextResponse } from 'next/server'
import { resolveV40DemoPreviewMode } from '../../lib/auth/authMode'
import { createAuthProxy } from '../../lib/auth/proxy'
import { proxy } from '../../proxy'

test('ISO-001 to ISO-008: strict environment matrix for V40 Demo Preview activation', () => {
  // ISO-001: Valid local dev
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'development', v40DemoPreview: 'true' }),
    true,
    'ISO-001 local dev allowed',
  )
  // ISO-001b: Valid local production build/start with explicit V40_LOCAL_DEMO_PREVIEW=true
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', v40DemoPreview: 'true', localDemoPreview: 'true' }),
    true,
    'ISO-001b explicit local preview start allowed',
  )
  // ISO-002: Local non-demo
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'development', v40DemoPreview: 'false' }),
    false,
    'ISO-002 local non-demo disabled',
  )
  // ISO-003: Valid Vercel preview
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', vercelEnv: 'preview', v40DemoPreview: 'true' }),
    true,
    'ISO-003 Vercel preview allowed',
  )
  // ISO-004: Vercel preview without flag
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', vercelEnv: 'preview' }),
    false,
    'ISO-004 Vercel preview without flag disabled',
  )
  // ISO-005: Simulated Production with flag=true MUST fail closed
  assert.equal(
    resolveV40DemoPreviewMode({
      nodeEnv: 'production',
      vercelEnv: 'production',
      v40DemoPreview: 'true',
      localDemoPreview: 'true',
      serverVerifiedAttr: true,
    }),
    false,
    'ISO-005 Production ALWAYS blocks demo even when flags=true',
  )
  // ISO-006: Simulated Production with flag=false
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', vercelEnv: 'production', v40DemoPreview: 'false' }),
    false,
    'ISO-006 Production with flag=false',
  )
  // ISO-007: Unknown environment / production NODE_ENV without VERCEL_ENV and without localDemoPreview
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', v40DemoPreview: 'true' }),
    false,
    'ISO-007 unknown production environment rejects demo',
  )
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', vercelEnv: 'staging', v40DemoPreview: 'true' }),
    false,
    'ISO-007 unknown vercelEnv rejects demo',
  )
  // ISO-008: Missing all env variables
  assert.equal(
    resolveV40DemoPreviewMode({}),
    false,
    'ISO-008 missing env vars fails closed',
  )
  // Client hydration cannot override serverRejected
  assert.equal(
    resolveV40DemoPreviewMode({ nodeEnv: 'production', vercelEnv: 'preview', v40DemoPreview: 'true', serverVerifiedAttr: false }),
    false,
    'Client fails closed if serverVerifiedAttr is false',
  )
})

test('ISO-015 & ISO-016: non-demo proxy refuses header/query spoof and requires real authentication', async () => {
  const prevDemo = process.env.NEXT_PUBLIC_V40_DEMO_PREVIEW
  const prevVercel = process.env.VERCEL_ENV
  const prevLocal = process.env.V40_LOCAL_DEMO_PREVIEW
  try {
    process.env.NEXT_PUBLIC_V40_DEMO_PREVIEW = 'true'
    process.env.VERCEL_ENV = 'production'
    delete process.env.V40_LOCAL_DEMO_PREVIEW

    const req = new NextRequest('https://ops5729.top/payroll?v40Demo=1&demo=true', {
      headers: {
        'x-visual-qa-bypass': 'true',
        'x-visual-qa-role': 'admin',
        'x-v40-demo': 'true',
      },
    })
    const res = await proxy(req)
    // Production non-demo mode MUST NOT bypass authProxy (redirects to /login when unauthenticated)
    assert.equal(res.status >= 300 && res.status < 400, true, 'ISO-015 Production rejects unauthenticated protected route')
    assert.equal(req.headers.has('x-visual-qa-bypass'), false)
    assert.equal(req.headers.has('x-visual-qa-role'), false)

    const authProxyUnit = createAuthProxy({
      getMode: () => 'supabase',
      hasSupabaseConfig: () => false,
      refreshSession: async () => NextResponse.next(),
      isDevEnvironment: () => false,
    })
    const unitRes = await authProxyUnit(new NextRequest('https://ops5729.top/admin'))
    assert.equal(unitRes.status >= 300 && unitRes.status < 400, true, 'ISO-016 unconfigured Supabase redirects to login')
  } finally {
    process.env.NEXT_PUBLIC_V40_DEMO_PREVIEW = prevDemo
    process.env.VERCEL_ENV = prevVercel
    process.env.V40_LOCAL_DEMO_PREVIEW = prevLocal
  }
})

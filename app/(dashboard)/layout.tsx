import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { headers } from 'next/headers'
import { ProductionAppShell } from '@/components/layout/ProductionAppShell'
import { V40AppShell } from '@/components/v40/shell/V40AppShell'
import { RoleLensProvider } from '@/components/providers/RoleLensProvider'
import { MaintenancePopup } from '@/components/features/maintenance/MaintenanceNotices'
import { LiveTabPublisherProvider } from '@/components/features/live/LiveTabPublisherContext'

import { getAuthMode, getSupabasePublicConfig, isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { AuthIdentityProvider } from '@/lib/auth/AuthIdentityProvider'
import {
  createAuthIdentity,
  mapAuthIdentityToBusinessUser,
  type AuthIdentity,
} from '@/lib/auth/authIdentity'
import { getVerifiedUser } from '@/lib/auth/session'
import { createSupabaseMasterDataRepository } from '@/lib/services/supabaseMasterDataService'
import { createClient } from '@/lib/supabase/server'
import type { User } from '@/lib/types/database.types'
import { resolveOperationalStorageRoutingMode } from '@/lib/server/operationalStorageRoutingMode'
import { isRemoteMediaDeferred } from '@/lib/server/mediaViewerKey'

type DashboardHeaderUser = {
  email?: string
  user_metadata?: {
    full_name?: string
    avatar_url?: string
  }
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const headersList = await headers()
  // Strict Security Boundary: Visual QA header bypass is ONLY allowed in local development
  // when not deployed (no VERCEL_ENV) AND explicitly running in development mode.
  // It is unconditionally disabled on all deployed environments (Preview, Staging, Production).
  const isLocalDev = process.env.NODE_ENV === 'development' && !process.env.VERCEL_ENV
  const isVisualQaBypass = isLocalDev && headersList.get('x-visual-qa-bypass') === 'true'
  const qaRole = isVisualQaBypass ? (headersList.get('x-visual-qa-role') || 'admin') : null
  const v40DemoPreview = isV40DemoPreviewMode()
  const mockMode = getAuthMode() === 'mock' || isVisualQaBypass || v40DemoPreview
  const operationalStorageRoutingMode = resolveOperationalStorageRoutingMode()
  let identity: AuthIdentity | null = null
  let businessUser: User | null = null

  if (isVisualQaBypass && qaRole) {
    businessUser = {
      id: `qa-${qaRole}`,
      email: `${qaRole}@livestream.com`,
      full_name: `${qaRole.charAt(0).toUpperCase() + qaRole.slice(1)} QA User`,
      role: (qaRole === 'member' ? 'staff' : qaRole) as 'admin' | 'leader' | 'staff',
      operational_roles: ['host', 'support'],
      status: 'active',
      avatar_url: '',
      join_date: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }
  }

  let user: DashboardHeaderUser | null = mockMode ? {
    email: `@livestream.com`,
    user_metadata: {
      full_name: ` QA User`,
      avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=`,
    },
  } : null

  if (!mockMode) {
    await connection()

    if (!getSupabasePublicConfig()) {
      redirect('/login?reason=auth_unavailable')
    }

    const authenticatedSession = await (async () => {
      try {
        const supabase = await createClient()
        const verifiedUser = await getVerifiedUser(() => supabase.auth.getUser())
        return verifiedUser ? { supabase, verifiedUser } : null
      } catch {
        return null
      }
    })()

    if (!authenticatedSession) {
      redirect('/login?reason=session_expired')
    }

    identity = createAuthIdentity(authenticatedSession.verifiedUser)
    if (identity) {
      try {
        const persistedBusinessUser = await createSupabaseMasterDataRepository(
          authenticatedSession.supabase,
        ).businessUsers.getByAuthIdentity(identity)
        businessUser = persistedBusinessUser
          ? mapAuthIdentityToBusinessUser(identity, [persistedBusinessUser])
          : null
      } catch {
        businessUser = null
      }
    }
    if (!identity || !businessUser) {
      redirect('/login?reason=identity_unavailable')
    }

    user = {
      email: identity.email,
      user_metadata: {
        full_name: identity.display_name || businessUser.full_name,
        avatar_url: identity.avatar_url || businessUser.avatar_url,
      },
    }
  }

  return (
    <AuthIdentityProvider
      mode={mockMode ? 'mock' : 'supabase'}
      identity={identity}
      businessUser={businessUser}
    >
      {v40DemoPreview ? (
        <V40AppShell>{children}</V40AppShell>
      ) : (
        <div
          data-operational-storage-routing-mode={operationalStorageRoutingMode}
          className="contents"
        >
          <ProductionAppShell user={user || undefined}>
            <RoleLensProvider>
              <LiveTabPublisherProvider remoteMediaDeferred={isRemoteMediaDeferred()}>{children}</LiveTabPublisherProvider>
            </RoleLensProvider>
            {!mockMode && businessUser && <MaintenancePopup key={businessUser.id} />}
          </ProductionAppShell>
        </div>
      )}
    </AuthIdentityProvider>
  )
}

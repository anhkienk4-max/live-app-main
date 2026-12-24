'use client'

import * as React from 'react'
import { V40ProfilePage } from '@/components/v40/profile/V40ProfilePage'

function ProfileLoadingShell() {
  return (
    <div className="account-page av5-page animate-pulse" data-testid="profile-loading-shell">
      <div className="av5-profile-hero" style={{ minHeight: 140 }} />
      <div className="av5-kpis">
        <div className="av5-stat" style={{ minHeight: 84 }} />
        <div className="av5-stat" style={{ minHeight: 84 }} />
        <div className="av5-stat" style={{ minHeight: 84 }} />
        <div className="av5-stat" style={{ minHeight: 84 }} />
      </div>
    </div>
  )
}

export default function ProfilePage() {
  return (
    <React.Suspense fallback={<ProfileLoadingShell />}>
      <V40ProfilePage loadingFallback={<ProfileLoadingShell />} />
    </React.Suspense>
  )
}

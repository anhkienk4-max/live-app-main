'use client'

import * as React from 'react'
import { V40IconAlertTriangle, V40IconRefresh } from '@/components/v40/V40Icons'
import { V40ProfileView } from '@/components/v40/profile/V40ProfileView'
import { useProfileData } from '@/lib/profile/useProfileData'
import '@/components/v40/profile/v40-profile.css'

export function V40ProfilePage({ loadingFallback }: { loadingFallback?: React.ReactNode }) {
  const ctrl = useProfileData()
  const vi = ctrl.language === 'vi'

  if (ctrl.userLoading) {
    return <>{loadingFallback ?? (
      <div className="account-page av5-page animate-pulse" data-testid="profile-loading-shell">
        <div className="av5-profile-hero" style={{ minHeight: 140 }} />
        <div className="av5-kpis">
          <div className="av5-stat" style={{ minHeight: 84 }} />
          <div className="av5-stat" style={{ minHeight: 84 }} />
          <div className="av5-stat" style={{ minHeight: 84 }} />
          <div className="av5-stat" style={{ minHeight: 84 }} />
        </div>
      </div>
    )}</>
  }

  if (!ctrl.currentUser) {
    return (
      <div className="account-page av5-page" data-testid="profile-error-shell">
        <div className="panel av5-card" style={{ padding: 20 }}>
          <div className="notice warning" role="alert">
            <V40IconAlertTriangle />
            <span>
              {vi ? 'Không tìm thấy hồ sơ người dùng đang đăng nhập.' : 'No signed-in business profile found.'}
            </span>
          </div>
          <div className="v40-card-foot">
            <button type="button" className="btn primary" onClick={() => void ctrl.reloadUser()}>
              <V40IconRefresh /> {vi ? 'Tải lại' : 'Retry'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return <V40ProfileView ctrl={ctrl} />
}

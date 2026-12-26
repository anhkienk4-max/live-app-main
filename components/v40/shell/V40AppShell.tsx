'use client'

import { usePathname } from 'next/navigation'
import * as React from 'react'
import type { V40Role } from '@/lib/v40-frontend/contracts'
import { useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import { V40CommandPalette } from './V40CommandPalette'
import { V40MobileNav } from './V40MobileNav'
import { V40Sidebar } from './V40Sidebar'
import { V40Topbar } from './V40Topbar'

const EXACT_MAIN_FRAME_SCREENS = new Set<string>([
  'home',
  'calendar',
  'profile',
  'staffing',
  'resources',
  'analytics',
  'notifications',
  'shifts',
  'swaps',
  'live',
  'reports',
  'storage',
  'brand-catalog',
  'workforce',
  'data-quality',
  'staff',
  'payroll',
  'my-payslip',
  'admin',
  'brands',
  'platforms',
  'campaigns',
  'audit',
  'rules',
  'maintenance',
  'settings',
])

const ZACTIVE_SCREENS = new Set([
  'resources',
  'analytics',
  'storage',
  'brand-catalog',
  'workforce',
  'data-quality',
  'staff',
  'payroll',
  'my-payslip',
  'admin',
  'brands',
  'platforms',
  'campaigns',
  'audit',
  'rules',
  'maintenance',
])

export function V40AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/'
  const screen = pathname.split('/').filter(Boolean)[0] || 'home'
  const {
    isDemoMode,
    role,
    density,
    railCollapsed,
    demoSignedOut,
    switchRole,
    resetDemo,
    signInDemo,
    t,
  } = useV40Shell()
  const { toasts } = useV40Toast()

  const [popover, setPopover] = React.useState<'' | 'notifications' | 'account'>('')
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false)
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [demoModalOpen, setDemoModalOpen] = React.useState(false)

  React.useEffect(() => {
    const body = document.body
    body.dataset.density = density === 'compact' ? 'small' : density === 'comfortable' ? 'large' : 'normal'
    body.dataset.screen = screen
    body.classList.toggle('zactive', ZACTIVE_SCREENS.has(screen))
    body.classList.toggle('nav-collapsed', railCollapsed)
    body.classList.toggle('nav-open', mobileNavOpen)
    return () => {
      body.classList.remove('nav-collapsed', 'nav-open', 'zactive')
    }
  }, [density, mobileNavOpen, railCollapsed, screen])

  React.useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    const handleOpenSearch = () => setSearchOpen(true)
    window.addEventListener('keydown', handleKey)
    window.addEventListener('v40:open-search', handleOpenSearch)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('v40:open-search', handleOpenSearch)
    }
  }, [])

  return (
    <>
      <V40Sidebar
        onToggleAccountPopover={() => setPopover(p => (p === 'account' ? '' : 'account'))}
        onNavigateCloseMobile={() => setMobileNavOpen(false)}
      />

      <div
        className="shell"
        data-testid="production-app-shell"
        data-v40-shell="exact"
        data-route-readiness="ready"
        data-screen={screen}
        data-density={density}
      >
        <V40Topbar
          popover={popover}
          onSetPopover={setPopover}
          onToggleMobileNav={() => setMobileNavOpen(v => !v)}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenDemoModal={() => setDemoModalOpen(true)}
        />

        <main id="main" data-testid="production-main-content">
          {demoSignedOut ? (
            <section className="panel" style={{ marginTop: 24, padding: 24 }}>
              <h2>{t('Đã đăng xuất khỏi bản mẫu V40', 'Signed out of V40 Demo')}</h2>
              <p className="hint" style={{ marginTop: 8 }}>
                {t(
                  'Dữ liệu mẫu đã lưu trong trình duyệt vẫn được giữ nguyên. Nhấn Đăng nhập mẫu hoặc Đặt lại dữ liệu để tiếp tục.',
                  'Your browser demo state is preserved. Sign in or reset demo data to continue.',
                )}
              </p>
              <div className="row wrap inline" style={{ marginTop: 16 }}>
                <button type="button" className="btn primary" onClick={signInDemo}>
                  {t('Đăng nhập mẫu', 'Sign in demo')}
                </button>
                <button type="button" className="btn" onClick={() => void resetDemo()}>
                  <V40HtmlIcon name="refresh" />
                  {t('Đặt lại dữ liệu mẫu', 'Reset demo data')}
                </button>
              </div>
            </section>
          ) : EXACT_MAIN_FRAME_SCREENS.has(screen) ? (
            children
          ) : (
            <div id="content">{children}</div>
          )}
        </main>

        <V40MobileNav onOpenMenuDrawer={() => setMobileNavOpen(v => !v)} />
      </div>

      <V40CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />

      {isDemoMode && demoModalOpen ? (
        <dialog
          id="dialog"
          open
          className="zpop z"
          aria-labelledby="v40-about-demo-title"
          onCancel={e => {
            e.preventDefault()
            setDemoModalOpen(false)
          }}
          onClick={e => {
            if (e.target === e.currentTarget) setDemoModalOpen(false)
          }}
        >
          <div className="zph">
            <div className="zl">
              <h2 id="v40-about-demo-title">{t('ADA OPS V40 · Môi trường Dữ liệu mẫu', 'ADA OPS V40 · Demo Environment')}</h2>
              <span style={{ flex: 1 }} />
              <button type="button" className="zb" aria-label={t('Đóng', 'Close')} onClick={() => setDemoModalOpen(false)}>
                <V40HtmlIcon name="close" />
              </button>
            </div>
          </div>
          <div className="zpb">
            <div className="zn">
              {t(
                'Môi trường nghiệm thu giao diện 1:1 từ ADA_OPS_Enterprise_V40.html. Dữ liệu dùng local store cô lập, không kết nối Supabase Production hay Staging.',
                '1:1 frontend verification environment from ADA_OPS_Enterprise_V40.html using isolated local demo store with zero Production/Staging DB calls.',
              )}
            </div>
            <div className="stack">
              <b>{t('Chuyển vai trò mẫu', 'Switch demo role')}</b>
              <div className="row wrap inline">
                {(['Admin', 'Leader', 'Member'] as V40Role[]).map(r => (
                  <button
                    key={r}
                    type="button"
                    className={`btn${role === r ? ' primary' : ''}`}
                    onClick={() => {
                      void switchRole(r)
                      setDemoModalOpen(false)
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div className="row wrap inline">
              <button
                type="button"
                className="btn danger-button"
                onClick={() => {
                  void resetDemo()
                  setDemoModalOpen(false)
                }}
              >
                <V40HtmlIcon name="refresh" />
                {t('Đặt lại dữ liệu mẫu', 'Reset demo data')}
              </button>
            </div>
          </div>
        </dialog>
      ) : (
        <dialog id="dialog" aria-labelledby="dialog-title" />
      )}

      <div className={toasts.length > 0 ? 'toast on' : 'toast'} id="toast" role="status" aria-live="polite">
        {toasts.length > 0 ? toasts[toasts.length - 1]?.text : null}
      </div>
    </>
  )
}

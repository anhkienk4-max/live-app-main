import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import DashboardLoading from '../app/(dashboard)/loading.tsx'
import RootLoading from '../app/loading.tsx'
import { ContentSkeleton } from '../components/ui/content-skeleton.tsx'
import { buildDashboardViewModel, initialDashboardFilters } from '../lib/dashboard/dashboardMetrics.ts'

test('dashboard route fallback leaves the single global ADA transition visible', () => {
  const markup = renderToStaticMarkup(createElement(DashboardLoading))
  assert.match(markup, /data-route-loading="true"/)
  assert.match(markup, /aria-hidden="true"/)
  assert.doesNotMatch(markup, /ada-loading-screen|content-skeleton|role="status"/)
  assert.equal(renderToStaticMarkup(createElement(RootLoading)), '')
})

test('full-screen ADA loader renders one large centered logo without panels or copy', async () => {
  const { AdaLoadingScreen } = await import('../components/branding/AdaLoadingScreen.tsx')
  const markup = renderToStaticMarkup(createElement(AdaLoadingScreen, { overlay: true }))
  assert.equal((markup.match(/data-testid="ada-brand-lockup"/g) ?? []).length, 1)
  assert.match(markup, /ada-loading-screen__logo/)
  const css = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8')
  const brand = readFileSync(fileURLToPath(new URL('../components/branding/AdaBrand.tsx', import.meta.url)), 'utf8')
  assert.match(css, /\.ada-loading-screen__logo \.ada-brand__symbol \{ width: 144px; height: 144px;/)
  assert.match(css, /animation: ada-loading-symbol-glow 1\.8s ease-in-out infinite/)
  assert.match(brand, /<path d="M4 37\.2 .*? fill="#fff"/)
  assert.doesNotMatch(css, /ada-loading-symbol-spin|rotate\(360deg\)/)
  assert.doesNotMatch(markup, /content-skeleton|skeleton|ĐANG TẢI|LOADING|ada-loading-screen__halo|ada-loading-screen__progress/)
})

test('route transition uses an opaque white screen and animates only the centered ADA lockup', () => {
  const css = readFileSync(fileURLToPath(new URL('../app/globals.css', import.meta.url)), 'utf8')
  const transition = css.match(/\.ada-navigation-transition\s*\{([^}]*)\}/)?.[1] ?? ''
  assert.match(transition, /position:\s*fixed/)
  assert.match(transition, /inset:\s*0/)
  assert.match(transition, /background:\s*#fff/)
  assert.match(css, /\.ada-loading-screen__logo\s*\{[^}]*animation:\s*ada-loading-float/)
  assert.match(css, /@keyframes ada-loading-symbol-glow/)
  assert.match(css, /prefers-reduced-motion:\s*reduce/)
})

test('V40 dashboard view model builds Admin, Leader, and Member views with zero legacy fallbacks', () => {
  const baseData = {
    shifts: [],
    reports: [],
    latestReports: [],
    brands: [],
    latestBrands: [],
    platforms: [],
    campaigns: [],
    users: [],
    registrations: [],
    swapRequests: [],
    activity: [],
    studioSummary: null,
  }
  const filters = initialDashboardFilters()
  const adminVm = buildDashboardViewModel({
    data: baseData,
    currentUser: { id: 'u1', email: 'admin@ada.vn', full_name: 'Admin', role: 'admin', system_permission: 'admin', status: 'active' } as never,
    filters,
    now: Date.now(),
    language: 'vi',
  })
  assert.equal(adminVm.role, 'admin')
  assert.equal(adminVm.title, 'Tổng quan vận hành')
  assert.equal(adminVm.kpis.length, 6)

  const leaderVm = buildDashboardViewModel({
    data: baseData,
    currentUser: { id: 'u2', email: 'leader@ada.vn', full_name: 'Leader', role: 'leader', system_permission: 'leader', status: 'active' } as never,
    filters,
    now: Date.now(),
    language: 'vi',
  })
  assert.equal(leaderVm.role, 'leader')
  assert.match(leaderVm.scopeLabel, /Nhóm phụ trách/)
  assert.equal(leaderVm.kpis.length, 6)

  const memberVm = buildDashboardViewModel({
    data: baseData,
    currentUser: { id: 'u3', email: 'member@ada.vn', full_name: 'Member', role: 'staff', system_permission: 'member', status: 'active' } as never,
    filters,
    now: Date.now(),
    language: 'en',
  })
  assert.equal(memberVm.role, 'member')
  assert.equal(memberVm.title, 'My Workspace')
  assert.equal(memberVm.kpis.length, 6)

  const viewSrc = readFileSync(new URL('../components/v40/dashboard/V40DashboardView.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(viewSrc, /OpsMobileHome|AdminDashboardView|LeaderDashboardView|MemberDashboardView/)
})

test('ContentSkeleton renders stat cards and list rows without text flash', () => {
  const markup = renderToStaticMarkup(createElement(ContentSkeleton))
  assert.match(markup, /data-testid="content-skeleton"/)
  // No plain "Loading..." text.
  assert.doesNotMatch(markup, /Loading/)
})

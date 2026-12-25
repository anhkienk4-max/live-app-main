'use client'

import * as React from 'react'
import {
  isV40DemoDataSource,
  type V40AsyncResult,
  type V40Capabilities,
  type V40DataSource,
  type V40Density,
  type V40Error,
  type V40ErrorCode,
  type V40Language,
  type V40Role,
  type V40ScreenId,
  type V40SessionAccount,
} from '../contracts'
import { buildCapabilitiesForRole, createSeedAccounts } from '../fixtures/v40SeedFixtures'
import { tV40, translateV40Text } from '../i18n'
import { getDefaultV40DataSource, type V40ShellContextValue } from './v40StoreRuntime'

const V40DataSourceContext = React.createContext<V40ShellContextValue | null>(null)

export interface V40ToastMessage {
  id: string
  text: string
  tone?: 'default' | 'success' | 'warning' | 'error'
}

const V40ToastContext = React.createContext<{
  toasts: V40ToastMessage[]
  showToast: (text: string, tone?: V40ToastMessage['tone']) => void
  dismissToast: (id: string) => void
}>({
  toasts: [],
  showToast: () => {},
  dismissToast: () => {},
})

const SEED_ACCOUNTS = createSeedAccounts()

export function V40DataSourceProvider({
  dataSource: dataSourceProp,
  enabled,
  children,
}: {
  dataSource?: V40DataSource
  enabled?: boolean
  children: React.ReactNode
}) {
  const isActive = enabled ?? Boolean(dataSourceProp)
  const dataSource = React.useMemo(
    () => (isActive ? (dataSourceProp ?? getDefaultV40DataSource()) : null),
    [dataSourceProp, isActive],
  )
  const [session, setSession] = React.useState<V40SessionAccount>(() => SEED_ACCOUNTS.Admin)
  const [language, setLanguageState] = React.useState<V40Language>('vi')
  const [density, setDensityState] = React.useState<V40Density>('standard')
  const [railCollapsed, setRailCollapsed] = React.useState(false)
  const [revision, setRevision] = React.useState(1)
  const [unreadCount, setUnreadCount] = React.useState(0)
  const [demoSignedOut, setDemoSignedOut] = React.useState(false)
  const [toasts, setToasts] = React.useState<V40ToastMessage[]>([])

  const syncFromStore = React.useCallback(async () => {
    if (!dataSource) return
    const [sessRes, setRes, summaryRes] = await Promise.all([
      dataSource.getSession(),
      dataSource.getSettings(),
      dataSource.getDashboardSummary(),
    ])
    if (sessRes.ok) {
      setSession(sessRes.data)
      if (sessRes.meta) setRevision(sessRes.meta.revision)
    }
    if (setRes.ok) {
      setLanguageState(setRes.data.language)
      setDensityState(setRes.data.density)
    }
    if (summaryRes.ok) {
      setUnreadCount(summaryRes.data.unreadNotificationsCount)
    }
  }, [dataSource])

  React.useEffect(() => {
    if (!isActive || !dataSource) return
    const timer = window.setTimeout(() => {
      void syncFromStore()
    }, 0)
    const unsub = dataSource.subscribe(() => {
      void syncFromStore()
    })
    return () => {
      window.clearTimeout(timer)
      unsub()
    }
  }, [dataSource, isActive, syncFromStore])

  const showToast = React.useCallback((text: string, tone: V40ToastMessage['tone'] = 'default') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts(prev => [...prev, { id, text, tone }])
    window.setTimeout(() => {
      setToasts(prev => prev.filter(item => item.id !== id))
    }, 3400)
  }, [])

  const dismissToast = React.useCallback((id: string) => {
    setToasts(prev => prev.filter(item => item.id !== id))
  }, [])

  const switchRole = React.useCallback(
    async (role: V40Role) => {
      if (!dataSource || !isV40DemoDataSource(dataSource)) {
        showToast(tV40(language, 'Đổi vai trò chỉ khả dụng trong môi trường Demo.', 'Role switching is demo-only.'), 'warning')
        return
      }
      const res = await dataSource.demoControls.switchRole(role)
      if (res.ok) {
        setSession(res.data)
        setDemoSignedOut(false)
        showToast(tV40(language, `Đã chuyển sang vai trò ${role}.`, `Switched to ${role} role.`), 'success')
      }
    },
    [dataSource, language, showToast],
  )

  const setLanguage = React.useCallback(
    async (lang: V40Language) => {
      if (!dataSource) return
      await dataSource.setUiPreferences({ language: lang })
      setLanguageState(lang)
      if (typeof document !== 'undefined') {
        document.documentElement.lang = lang
      }
    },
    [dataSource],
  )

  const setDensity = React.useCallback(
    async (nextDensity: V40Density) => {
      if (!dataSource) return
      await dataSource.setUiPreferences({ density: nextDensity })
      setDensityState(nextDensity)
    },
    [dataSource],
  )

  const resetDemo = React.useCallback(async () => {
    if (!dataSource || !isV40DemoDataSource(dataSource)) {
      showToast(tV40(language, 'Đặt lại dữ liệu chỉ khả dụng trong môi trường Demo.', 'Demo reset is demo-only.'), 'warning')
      return
    }
    const res = await dataSource.demoControls.resetDemo()
    if (res.ok) {
      setDemoSignedOut(false)
      showToast(tV40(language, 'Đã khôi phục dữ liệu mẫu V40.', 'V40 demo data restored.'), 'success')
    }
  }, [dataSource, language, showToast])

  const value = React.useMemo<V40ShellContextValue | null>(
    () =>
      dataSource
        ? {
            dataSource,
            isDemoMode: isV40DemoDataSource(dataSource),
            session,
            role: session.role,
            language,
            density,
            railCollapsed,
            revision,
            unreadCount,
            demoSignedOut,
            capabilitiesFor: (screen: V40ScreenId): V40Capabilities =>
              dataSource ? dataSource.resolveScreenCapabilities(screen) : buildCapabilitiesForRole(session.role),
            switchRole,
            setLanguage,
            setDensity,
            toggleRailCollapsed: () => setRailCollapsed(v => !v),
            signOutDemo: () => setDemoSignedOut(true),
            signInDemo: () => setDemoSignedOut(false),
            resetDemo,
            t: (vi: string, en: string) => tV40(language, vi, en),
            tx: (viText: string) => translateV40Text(viText, language),
          }
        : null,
    [dataSource, demoSignedOut, density, language, railCollapsed, resetDemo, revision, session, setDensity, setLanguage, switchRole, unreadCount],
  )

  if (!isActive || !value) {
    return <>{children}</>
  }

  return (
    <V40DataSourceContext.Provider value={value}>
      <V40ToastContext.Provider value={{ toasts, showToast, dismissToast }}>
        {children}
      </V40ToastContext.Provider>
    </V40DataSourceContext.Provider>
  )
}

export function useV40Shell(): V40ShellContextValue {
  const ctx = React.useContext(V40DataSourceContext)
  if (!ctx) {
    throw new Error('useV40Shell must be used inside V40DataSourceProvider')
  }
  return ctx
}

export function useV40DataSource(): V40DataSource {
  return useV40Shell().dataSource
}

export function useV40Capabilities(screen: V40ScreenId): V40Capabilities {
  return useV40Shell().capabilitiesFor(screen)
}

export function useV40Toast() {
  return React.useContext(V40ToastContext)
}

export function useV40Query<T>(
  queryFn: (ds: V40DataSource) => Promise<V40AsyncResult<T>>,
  deps: React.DependencyList,
): {
  data: T | null
  loading: boolean
  error: string | null
  retry: () => void
} {
  const { dataSource, revision } = useV40Shell()
  const [manualTick, setManualTick] = React.useState(0)
  const requestKey = `${revision}:${manualTick}:${JSON.stringify(deps)}`
  const [state, setState] = React.useState<{
    settledKey: string
    data: T | null
    error: string | null
  }>({ settledKey: '', data: null, error: null })

  React.useEffect(() => {
    let cancelled = false
    void queryFn(dataSource).then(res => {
      if (cancelled) return
      if (res.ok) {
        setState({ settledKey: requestKey, data: res.data, error: null })
      } else {
        setState(prev => ({ settledKey: requestKey, data: prev.data, error: res.error.message }))
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataSource, requestKey])

  return {
    data: state.data,
    loading: state.settledKey !== requestKey,
    error: state.error,
    retry: () => setManualTick(v => v + 1),
  }
}

export function useV40Mutation<TInput, TOutput>(
  mutateFn: (ds: V40DataSource, input: TInput) => Promise<V40AsyncResult<TOutput>>,
): {
  pending: boolean
  error: string | null
  errorCode: V40ErrorCode | null
  lastError: V40Error | null
  isStaleConflict: boolean
  execute: (input: TInput) => Promise<V40AsyncResult<TOutput>>
  clearError: () => void
} {
  const dataSource = useV40DataSource()
  const [pending, setPending] = React.useState(false)
  const [lastError, setLastError] = React.useState<V40Error | null>(null)
  const lockRef = React.useRef(false)

  const execute = React.useCallback(
    async (input: TInput): Promise<V40AsyncResult<TOutput>> => {
      if (lockRef.current) {
        return {
          ok: false,
          error: {
            code: 'DUPLICATE_SUBMISSION',
            message: 'Thao tác đang xử lý, vui lòng không bấm hai lần.',
            retryable: true,
          },
        }
      }
      lockRef.current = true
      setPending(true)
      setLastError(null)
      try {
        const res = await mutateFn(dataSource, input)
        if (!res.ok) setLastError(res.error)
        return res
      } finally {
        lockRef.current = false
        setPending(false)
      }
    },
    [dataSource, mutateFn],
  )

  return {
    pending,
    error: lastError?.message ?? null,
    errorCode: lastError?.code ?? null,
    lastError,
    isStaleConflict: lastError?.code === 'STALE_DATA' || lastError?.code === 'CONCURRENT_CHANGE',
    execute,
    clearError: () => setLastError(null),
  }
}

'use client'

import * as React from 'react'

export type ShellDensity = 'standard' | 'compact' | 'comfortable'

type ShellPreferencesContextValue = {
  density: ShellDensity
  setDensity: (next: ShellDensity) => void
  railCollapsed: boolean
  setRailCollapsed: (next: boolean) => void
  toggleRailCollapsed: () => void
}

const ShellPreferencesContext = React.createContext<ShellPreferencesContextValue>({
  density: 'standard',
  setDensity: () => {},
  railCollapsed: false,
  setRailCollapsed: () => {},
  toggleRailCollapsed: () => {},
})

export function ShellPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [density, setDensityState] = React.useState<ShellDensity>('standard')
  const [railCollapsed, setRailCollapsedState] = React.useState(false)

  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const savedDensity = window.localStorage.getItem('ops.ui.density')
        if (savedDensity === 'compact' || savedDensity === 'standard' || savedDensity === 'comfortable') {
          setDensityState(savedDensity)
        }
        const savedCollapsed = window.localStorage.getItem('ops.ui.railCollapsed')
        if (savedCollapsed === 'true') {
          setRailCollapsedState(true)
        }
      } catch {
        /* Layout preferences are optional */
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [])

  const setDensity = React.useCallback((next: ShellDensity) => {
    setDensityState(next)
    try { window.localStorage.setItem('ops.ui.density', next) } catch { /* ignore */ }
  }, [])

  const setRailCollapsed = React.useCallback((next: boolean) => {
    setRailCollapsedState(next)
    try { window.localStorage.setItem('ops.ui.railCollapsed', String(next)) } catch { /* ignore */ }
  }, [])

  const toggleRailCollapsed = React.useCallback(() => {
    setRailCollapsed(!railCollapsed)
  }, [railCollapsed, setRailCollapsed])

  const value = React.useMemo(
    () => ({ density, setDensity, railCollapsed, setRailCollapsed, toggleRailCollapsed }),
    [density, setDensity, railCollapsed, setRailCollapsed, toggleRailCollapsed]
  )

  return <ShellPreferencesContext.Provider value={value}>{children}</ShellPreferencesContext.Provider>
}

export function useShellPreferences() {
  return React.useContext(ShellPreferencesContext)
}

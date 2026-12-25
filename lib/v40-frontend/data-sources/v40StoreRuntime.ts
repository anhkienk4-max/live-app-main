import type {
  V40Capabilities,
  V40DataSource,
  V40Density,
  V40Language,
  V40Role,
  V40ScreenId,
  V40SessionAccount,
} from '../contracts'
import { createV40DemoDataSource } from '../demo-adapters/v40DemoDataSource'
import { tV40, translateV40Text } from '../i18n'

export interface V40ShellContextValue {
  dataSource: V40DataSource
  isDemoMode: boolean
  session: V40SessionAccount
  role: V40Role
  language: V40Language
  density: V40Density
  railCollapsed: boolean
  revision: number
  unreadCount: number
  demoSignedOut: boolean
  capabilitiesFor: (screen: V40ScreenId) => V40Capabilities
  switchRole: (role: V40Role) => Promise<void>
  setLanguage: (lang: V40Language) => Promise<void>
  setDensity: (density: V40Density) => Promise<void>
  toggleRailCollapsed: () => void
  signOutDemo: () => void
  signInDemo: () => void
  resetDemo: () => Promise<void>
  t: (vi: string, en: string) => string
  tx: (viText: string) => string
}

let singletonDemoSource: V40DataSource | null = null

export function getDefaultV40DataSource(): V40DataSource {
  if (!singletonDemoSource) {
    singletonDemoSource = createV40DemoDataSource()
  }
  return singletonDemoSource
}

export { tV40, translateV40Text }

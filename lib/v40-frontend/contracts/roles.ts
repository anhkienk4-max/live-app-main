export type V40HtmlRoleKey = 'host' | 'assist' | 'tech'

export type V40OperationalRole = 'host' | 'support' | 'technical'

export interface V40OperationalRoleMapping {
  htmlRole: V40HtmlRoleKey
  frontendRole: V40OperationalRole
  backendOperationalRole: V40OperationalRole
  requirementField: 'reqHost' | 'reqAssist' | 'reqTech'
  assignmentKey: V40HtmlRoleKey
  shortCode: 'H' | 'T' | 'K'
  displayLabelVi: 'Host' | 'Hỗ trợ' | 'Kỹ thuật'
  displayLabelEn: 'Host' | 'Assistant' | 'Technical'
}

export const V40_OPERATIONAL_ROLE_MAPPINGS: Readonly<
  Record<V40OperationalRole, V40OperationalRoleMapping>
> = {
  host: {
    htmlRole: 'host',
    frontendRole: 'host',
    backendOperationalRole: 'host',
    requirementField: 'reqHost',
    assignmentKey: 'host',
    shortCode: 'H',
    displayLabelVi: 'Host',
    displayLabelEn: 'Host',
  },
  support: {
    htmlRole: 'assist',
    frontendRole: 'support',
    backendOperationalRole: 'support',
    requirementField: 'reqAssist',
    assignmentKey: 'assist',
    shortCode: 'T',
    displayLabelVi: 'Hỗ trợ',
    displayLabelEn: 'Assistant',
  },
  technical: {
    htmlRole: 'tech',
    frontendRole: 'technical',
    backendOperationalRole: 'technical',
    requirementField: 'reqTech',
    assignmentKey: 'tech',
    shortCode: 'K',
    displayLabelVi: 'Kỹ thuật',
    displayLabelEn: 'Technical',
  },
}

const HTML_TO_OPERATIONAL: Readonly<Record<V40HtmlRoleKey, V40OperationalRole>> = {
  host: 'host',
  assist: 'support',
  tech: 'technical',
}

export function htmlRoleToOperationalRole(key: V40HtmlRoleKey): V40OperationalRole {
  return HTML_TO_OPERATIONAL[key]
}

export function operationalRoleToHtmlRole(role: V40OperationalRole): V40HtmlRoleKey {
  return V40_OPERATIONAL_ROLE_MAPPINGS[role].htmlRole
}

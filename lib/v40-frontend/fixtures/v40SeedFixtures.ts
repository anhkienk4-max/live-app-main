import type {
  V40AppSettings,
  V40AttendanceRecord,
  V40AuditLogEntry,
  V40Brand,
  V40Campaign,
  V40Capabilities,
  V40DataQualityCheck,
  V40EndOfShiftReport,
  V40ImportBatch,
  V40LiveSessionEvent,
  V40MaintenanceItem,
  V40NotificationItem,
  V40OperationalRule,
  V40PayrollLine,
  V40PayrollPeriod,
  V40Platform,
  V40ProductSku,
  V40Role,
  V40SessionAccount,
  V40Shift,
  V40ShiftRegistration,
  V40ShiftSegment,
  V40ShiftStatus,
  V40StaffMember,
  V40StorageFile,
  V40StorageHistoryEntry,
  V40StorageResourceEntry,
  V40StorageRoutingRule,
  V40StudioBooking,
  V40StudioRoom,
  V40SwapRequest,
  V40TaskItem,
  V40WorkforceIncident,
} from '../contracts'

export const V40_DEMO_DAY = '2026-12-19'
export const V40_AS_OF_MINUTES = 15 * 60 + 24

export const V40_BRAND_COLORS: Readonly<Record<string, readonly [string, string]>> = {
  'Female AI': ['#812253', '#f9e6f0'],
  'Male AI': ['#254885', '#e6effe'],
  'ASM AI': ['#423687', '#ede8fa'],
  KAO: ['#065b4c', '#daeee8'],
  ADA: ['#1d4ed8', '#e5efff'],
  Mars: ['#713523', '#f7e7dd'],
  Pepsico: ['#124b85', '#e4f0ff'],
  Curel: ['#843246', '#fae8ef'],
}

export const V40_BRAND_NAMES = [
  'Female AI',
  'Male AI',
  'ASM AI',
  'KAO',
  'ADA',
  'Mars',
  'Pepsico',
  'Curel',
] as const

export const V40_PLATFORM_NAMES = ['Shopee Live', 'TikTok Shop'] as const

export const V40_LEADER_SCOPED_BRANDS = ['ADA', 'KAO', 'ASM AI', 'Female AI'] as const

const STAFF_POOL = ['Kiều Mẫu', 'An Mẫu', 'Minh Mẫu', 'Hà Mẫu', 'Phúc Mẫu', 'Nhân sự Mẫu'] as const

export const V40_STAFF_ID_BY_NAME: Readonly<Record<string, string>> = {
  'Kiên Mẫu': 'acc-admin-01',
  'Điều phối Mẫu': 'acc-leader-01',
  'Nhân sự Mẫu': 'acc-member-01',
  'Kiều Mẫu': 'STF-4',
  'An Mẫu': 'STF-5',
  'Phúc Mẫu': 'STF-6',
  'Minh Mẫu': 'STF-7',
  'Hà Mẫu': 'STF-8',
}

function mapNamesToStaffIds(names: readonly string[]): string[] {
  return [...new Set(names.map(n => V40_STAFF_ID_BY_NAME[n] ?? `STF-EXT-${n.replace(/\s+/g, '_')}`))]
}

function dateObj(d: string): Date {
  return new Date(`${d}T12:00:00Z`)
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addV40Days(d: string, offset: number): string {
  const next = dateObj(d)
  next.setUTCDate(next.getUTCDate() + offset)
  return isoDate(next)
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function twoDigits(n: number): string {
  return String(n).padStart(2, '0')
}

export function computeV40ShiftStatus(
  date: string,
  startMinute: number,
  endMinute: number,
  override?: V40ShiftStatus | null,
): V40ShiftStatus {
  if (override) return override
  const liveDate = date === V40_DEMO_DAY
  const elapsed =
    date < V40_DEMO_DAY
      ? (dateObj(V40_DEMO_DAY).valueOf() - dateObj(date).valueOf()) / 60000 + V40_AS_OF_MINUTES
      : V40_AS_OF_MINUTES
  if (date > V40_DEMO_DAY) return 'planned'
  if (elapsed >= endMinute) return 'done'
  if ((liveDate || date < V40_DEMO_DAY) && elapsed >= startMinute) return 'live'
  return 'planned'
}

export function buildCapabilitiesForRole(role: V40Role): V40Capabilities {
  if (role === 'Admin') {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canApprove: true,
      canReject: true,
      canAssign: true,
      canImport: true,
      canExport: true,
      canDownload: true,
      canManage: true,
      scopeNote: 'Toàn hệ thống',
    }
  }
  if (role === 'Leader') {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canApprove: true,
      canReject: true,
      canAssign: true,
      canImport: true,
      canExport: true,
      canDownload: true,
      canManage: true,
      scopeNote: 'Phạm vi nhóm',
    }
  }
  return {
    canView: true,
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canApprove: false,
    canReject: false,
    canAssign: false,
    canImport: false,
    canExport: false,
    canDownload: true,
    canManage: false,
    scopeNote: 'Lịch và phân công của tôi',
  }
}

export function createSeedAccounts(): Record<V40Role, V40SessionAccount> {
  return {
    Admin: {
      id: 'acc-admin-01',
      role: 'Admin',
      fullName: 'Kiên Mẫu',
      displayName: 'Kiên Mẫu',
      email: 'admin@ada.example',
      phone: '',
      avatarInitials: 'KM',
      avatarUrl: null,
      title: 'Quản trị vận hành',
      department: 'Quản trị vận hành',
      operationalRoles: ['host', 'technical'],
      scopedBrands: [...V40_BRAND_NAMES],
      timezone: 'Asia/Ho_Chi_Minh',
      joinDate: '2026-09-01',
      status: 'active',
      capabilities: buildCapabilitiesForRole('Admin'),
    },
    Leader: {
      id: 'acc-leader-01',
      role: 'Leader',
      fullName: 'Điều phối Mẫu',
      displayName: 'Điều phối Mẫu',
      email: 'leader@ada.example',
      phone: '0901000202',
      avatarInitials: 'ĐM',
      avatarUrl: null,
      title: 'Điều phối Livestream',
      department: 'Điều phối Livestream',
      operationalRoles: ['host', 'support'],
      scopedBrands: [...V40_LEADER_SCOPED_BRANDS],
      timezone: 'Asia/Ho_Chi_Minh',
      joinDate: '2026-09-15',
      status: 'active',
      capabilities: buildCapabilitiesForRole('Leader'),
    },
    Member: {
      id: 'acc-member-01',
      role: 'Member',
      fullName: 'Nhân sự Mẫu',
      displayName: 'Nhân sự Mẫu',
      email: 'member@ada.example',
      phone: '0901000303',
      avatarInitials: 'NM',
      avatarUrl: null,
      title: 'Vận hành Livestream',
      department: 'Vận hành Livestream',
      operationalRoles: ['host', 'support'],
      scopedBrands: ['ADA', 'Female AI', 'KAO'],
      timezone: 'Asia/Ho_Chi_Minh',
      joinDate: '2026-10-01',
      status: 'active',
      capabilities: buildCapabilitiesForRole('Member'),
    },
  }
}

interface MakeShiftSeedOpts {
  platform?: string
  short?: 'host' | 'assist' | ''
  mine?: boolean
  override?: V40ShiftStatus | null
  notes?: string
  registration?: boolean
  name?: string
  studio?: string
  streamAccount?: string
  hostPlan?: string[]
  source?: V40Shift['source']
}

function makeShiftRecord(
  id: string,
  date: string,
  brandName: string,
  startMinute: number,
  endMinute: number,
  opts: MakeShiftSeedOpts = {},
): V40Shift {
  const idx = Math.max(V40_BRAND_NAMES.indexOf(brandName as (typeof V40_BRAND_NAMES)[number]), 0)
  const middle = Math.min(startMinute + 120, endMinute)
  const reqHost = 1
  const reqAssist = 1
  const reqTech = brandName === 'ADA' || brandName === 'ASM AI' ? 1 : 0
  const hostCap = opts.short === 'host' ? 0 : 1
  const assistCap = opts.short === 'assist' ? 0 : 1
  const campaignName = idx % 3 === 0 ? 'Year End Sale' : idx % 3 === 1 ? 'Always On' : 'Payday'
  const platformName = opts.platform ?? V40_PLATFORM_NAMES[idx % 2]
  const splitTwo = middle < endMinute && endMinute - startMinute >= 180

  const makeSegment = (segIdx: number, sMin: number, eMin: number, hReq: number, aReq: number): V40ShiftSegment => {
    const hosts: string[] = []
    const assists: string[] = []
    const techs: string[] = []
    for (let j = 0; j < hReq; j++) {
      if (opts.mine && segIdx === (splitTwo ? 1 : 0) && j === 0) {
        hosts.push('Nhân sự Mẫu')
      } else if (opts.hostPlan?.[segIdx]) {
        hosts.push(opts.hostPlan[segIdx])
      } else {
        hosts.push(STAFF_POOL[(idx + segIdx + j) % STAFF_POOL.length])
      }
    }
    for (let j = 0; j < aReq; j++) {
      assists.push(STAFF_POOL[(idx + segIdx + j + 1) % STAFF_POOL.length])
    }
    for (let j = 0; j < reqTech; j++) {
      techs.push(STAFF_POOL[(idx + segIdx + j + 2) % STAFF_POOL.length])
    }
    return {
      id: `${id}|seg-${segIdx}`,
      startMinute: sMin,
      endMinute: eMin,
      required: { host: reqHost, assist: reqAssist, tech: reqTech },
      assigned: { host: hosts, assist: assists, tech: techs },
      assignedStaffIds: {
        host: mapNamesToStaffIds(hosts),
        assist: mapNamesToStaffIds(assists),
        tech: mapNamesToStaffIds(techs),
      },
    }
  }

  const segments: V40ShiftSegment[] = splitTwo
    ? [
        makeSegment(0, startMinute, middle, hostCap, 1),
        makeSegment(1, middle, endMinute, 1, assistCap),
      ]
    : [makeSegment(0, startMinute, endMinute, hostCap, assistCap)]

  const statusOverride = opts.override ?? null
  const status = computeV40ShiftStatus(date, startMinute, endMinute, statusOverride)

  return {
    id,
    code: id,
    date,
    startMinute,
    endMinute,
    brandName,
    platformName,
    campaignId: `CMP-${idx + 1}`,
    campaignName,
    studio: opts.studio ?? (idx % 3 === 2 ? 'Studio 02' : 'Studio 01'),
    title: opts.name || `${brandName} · ${platformName}`,
    source: opts.source ?? (idx % 2 ? 'Tạo thủ công' : 'Import Excel'),
    executionSource: brandName === 'Pepsico' ? 'external_agency' : 'internal',
    agencyName: brandName === 'Pepsico' ? 'Agency Mẫu' : null,
    streamAccountName: opts.streamAccount ?? `${brandName} Official`,
    externalCode: `EXT-${id.slice(-6)}`,
    status,
    statusOverride,
    registrationOpen: opts.registration ?? hostCap + assistCap < 2,
    isMine: Boolean(opts.mine),
    hasOwnAssignment: Boolean(opts.mine),
    missingRole: opts.short === 'host' ? 'host' : opts.short === 'assist' ? 'support' : null,
    notes: opts.notes ?? '',
    batchId: (opts.source ?? (idx % 2 ? 'Tạo thủ công' : 'Import Excel')) === 'Import Excel' ? 'IMP-019' : null,
    version: 1,
    archived: false,
    req: { host: reqHost, assist: reqAssist, tech: reqTech },
    assigned: {
      host: [...new Set(segments.flatMap(seg => seg.assigned.host))],
      assist: [...new Set(segments.flatMap(seg => seg.assigned.assist))],
      tech: [...new Set(segments.flatMap(seg => seg.assigned.tech))],
    },
    assignedStaffIds: {
      host: [...new Set(segments.flatMap(seg => seg.assignedStaffIds?.host ?? []))],
      assist: [...new Set(segments.flatMap(seg => seg.assignedStaffIds?.assist ?? []))],
      tech: [...new Set(segments.flatMap(seg => seg.assignedStaffIds?.tech ?? []))],
    },
    plannedNames: {
      host: opts.hostPlan ?? (reqHost > 0 ? ['Kiều Mẫu'] : []),
      assist: reqAssist > 0 ? ['An Mẫu'] : [],
      tech: reqTech > 0 ? ['Phúc Mẫu'] : [],
    },
    segments,
    supplementalFields: {},
  }
}

export function createSeedShifts(): V40Shift[] {
  const layouts: ReadonlyArray<readonly [number, string, string]> = [
    [0, '07:00', '11:00'],
    [1, '08:00', '12:00'],
    [4, '09:00', '13:00'],
    [2, '09:30', '13:30'],
    [3, '13:00', '17:00'],
    [0, '13:00', '17:00'],
    [2, '14:30', '18:30'],
    [5, '17:00', '21:00'],
    [4, '18:30', '22:30'],
    [6, '19:00', '23:00'],
    [1, '22:00', '01:00'],
  ]

  const shifts: V40Shift[] = []
  for (let offset = -11; offset <= 12; offset++) {
    const day = addV40Days(V40_DEMO_DAY, offset)
    const options = layouts.filter(
      (_, i) => offset === 0 || ((offset + 30 + i * 3) % 9 !== 3 && (offset + 30 + i) % 8 !== 2),
    )
    options.forEach(([brandIdx, startStr, endStr], idx) => {
      const start = parseMinutes(startStr)
      const endRaw = parseMinutes(endStr)
      const end = endRaw <= start ? endRaw + 1440 : endRaw
      const original = layouts.findIndex(x => x[0] === brandIdx && x[1] === startStr)
      const shortage = (offset === 0 && [6, 8, 10].includes(original)) || (offset > 0 && (idx + offset) % 5 === 0)
      const explicit: V40ShiftStatus | null =
        offset === 0 && original === 4 ? 'planned' : offset === 0 && original === 6 ? 'live' : null
      const mine =
        (offset === 0 && [1, 5, 10].includes(original)) ||
        (offset === 1 && [1, 7].includes(original)) ||
        (offset === 3 && original === 4)
      shifts.push(
        makeShiftRecord(`CA-${day.replaceAll('-', '')}-${twoDigits(original + 1)}`, day, V40_BRAND_NAMES[brandIdx], start, end, {
          short: shortage ? (idx % 2 ? 'host' : 'assist') : '',
          mine,
          override: explicit,
          notes: offset === 0 && original === 5 ? 'Kiểm tra âm thanh và KV trước giờ live.' : '',
        }),
      )
    })
  }

  // Exact special fixtures from HTML lines 3521-3529 and line 9502
  shifts.push(makeShiftRecord('CA-20261219-12', V40_DEMO_DAY, 'Mars', 14 * 60 + 15, 15 * 60 + 5, { platform: 'Shopee Live' }))

  const regEx = makeShiftRecord('CA-20261220-12', addV40Days(V40_DEMO_DAY, 1), 'ADA', 12 * 60, 16 * 60, {
    platform: 'TikTok Shop',
    registration: true,
    name: 'ADA · Khung đăng ký',
  })
  regEx.segments.forEach(p => {
    p.assigned = { host: [], assist: [], tech: [] }
  })
  regEx.assigned = { host: [], assist: [], tech: [] }
  shifts.push(regEx)

  const cohostEx = makeShiftRecord('CA-20261221-13', addV40Days(V40_DEMO_DAY, 2), 'ADA', 13 * 60, 17 * 60, {
    platform: 'TikTok Shop',
    registration: true,
    streamAccount: 'ADA Livestream · TikTok Shop',
    name: 'ADA · Co-host, 1 Trợ toàn ca',
    hostPlan: ['Kiều Mẫu', 'An Mẫu'],
  })
  cohostEx.segments.forEach(p => {
    p.assigned.assist = []
    p.assigned.tech = []
  })
  cohostEx.assigned.assist = []
  cohostEx.assigned.tech = []
  shifts.push(cohostEx)

  const sample15 = makeShiftRecord('CA-20261224-15', '2026-12-24', 'KAO', 780, 1020, {
    platform: 'TikTok Shop',
    studio: 'Studio mẫu',
    name: 'KAO · Ca mẫu 4 khung',
    source: 'Tạo thủ công',
    mine: true,
  })
  sample15.req = { host: 1, assist: 0, tech: 0 }
  sample15.segments = [0, 1, 2, 3].map(i => ({
    id: `CA-20261224-15|seg-${i}`,
    startMinute: 780 + i * 60,
    endMinute: 840 + i * 60,
    required: { host: 1, assist: 0, tech: 0 },
    assigned: { host: ['Nhân sự Mẫu'], assist: [], tech: [] },
    assignedStaffIds: { host: ['acc-member-01'], assist: [], tech: [] },
  }))
  sample15.assigned = { host: ['Nhân sự Mẫu'], assist: [], tech: [] }
  sample15.assignedStaffIds = { host: ['acc-member-01'], assist: [], tech: [] }
  shifts.push(sample15)

  return shifts
}

export function createSeedBrands(shifts: V40Shift[], skus?: readonly V40ProductSku[]): V40Brand[] {
  return V40_BRAND_NAMES.map((name, i) => {
    const [colorHex, bgHex] = V40_BRAND_COLORS[name] ?? ['#334965', '#ebf1f8']
    const shortCode = name.includes(' ')
      ? name
          .split(/\s+/)
          .slice(0, 2)
          .map(w => w.charAt(0).toUpperCase())
          .join('')
      : name.slice(0, 2).toUpperCase()
    return {
      id: `BRD-${i + 1}`,
      code: name.toUpperCase().replace(/\s+/g, '_'),
      name,
      shortCode,
      colorHex,
      bgHex,
      status: 'active',
      ownerName: i % 2 === 0 ? 'Kiên Mẫu' : 'Điều phối Mẫu',
      logoUrl: null,
      linkedShiftsCount: shifts.filter(s => s.brandName === name).length,
      linkedCampaignsCount: 1,
      linkedSkusCount: skus ? skus.filter(k => k.brandName === name).length : HTML_SKU_NAMES.length,
    }
  })
}

export function createSeedPlatforms(shifts: V40Shift[]): V40Platform[] {
  return [
    {
      id: 'PLT-1',
      code: 'SHOPEE_LIVE',
      name: 'Shopee Live',
      badgeChar: 'S',
      isShopee: true,
      status: 'active',
      linkedShiftsCount: shifts.filter(s => s.platformName === 'Shopee Live').length,
    },
    {
      id: 'PLT-2',
      code: 'TIKTOK_SHOP',
      name: 'TikTok Shop',
      badgeChar: '♪',
      isShopee: false,
      status: 'active',
      linkedShiftsCount: shifts.filter(s => s.platformName === 'TikTok Shop').length,
    },
  ]
}

export function createSeedCampaigns(): V40Campaign[] {
  return [
    {
      id: 'CMP-1',
      code: 'YES_2026',
      name: 'Year End Sale',
      brandId: 'BRD-1',
      brandName: 'Female AI',
      platformId: 'PLT-1',
      platformName: 'Shopee Live',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'active',
      budgetVnd: 120000000,
      targetGmvVnd: 950000000,
    },
    {
      id: 'CMP-2',
      code: 'ALWAYS_ON',
      name: 'Always On',
      brandId: 'BRD-2',
      brandName: 'Male AI',
      platformId: 'PLT-2',
      platformName: 'TikTok Shop',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'active',
      budgetVnd: 85000000,
      targetGmvVnd: 620000000,
    },
    {
      id: 'CMP-3',
      code: 'PAYDAY_12',
      name: 'Payday',
      brandId: 'BRD-5',
      brandName: 'ADA',
      platformId: 'PLT-2',
      platformName: 'TikTok Shop',
      startDate: '2026-12-15',
      endDate: '2026-12-28',
      status: 'active',
      budgetVnd: 95000000,
      targetGmvVnd: 780000000,
    },
  ]
}

export function createSeedStaff(): V40StaffMember[] {
  return [
    {
      id: 'acc-admin-01',
      fullName: 'Kiên Mẫu',
      email: 'admin@ada.example',
      phone: '0901000101',
      role: 'Admin',
      operationalRoles: ['host', 'technical'],
      scopedBrands: [...V40_BRAND_NAMES],
      status: 'active',
      joinDate: '2026-09-01',
      lastActiveAt: '2026-12-19T15:24:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'acc-leader-01',
      fullName: 'Điều phối Mẫu',
      email: 'leader@ada.example',
      phone: '0901000202',
      role: 'Leader',
      operationalRoles: ['host', 'support'],
      scopedBrands: [...V40_LEADER_SCOPED_BRANDS],
      status: 'active',
      joinDate: '2026-09-15',
      lastActiveAt: '2026-12-19T15:20:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'acc-member-01',
      fullName: 'Nhân sự Mẫu',
      email: 'member@ada.example',
      phone: '0901000303',
      role: 'Member',
      operationalRoles: ['host', 'support'],
      scopedBrands: ['ADA', 'Female AI', 'KAO'],
      status: 'active',
      joinDate: '2026-10-01',
      lastActiveAt: '2026-12-19T15:10:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'STF-4',
      fullName: 'Kiều Mẫu',
      email: 'kieu@ada.example',
      phone: '0901000404',
      role: 'Member',
      operationalRoles: ['host'],
      scopedBrands: ['ADA', 'KAO', 'Female AI'],
      status: 'active',
      joinDate: '2026-09-20',
      lastActiveAt: '2026-12-19T14:30:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'STF-5',
      fullName: 'An Mẫu',
      email: 'an@ada.example',
      phone: '0901000505',
      role: 'Member',
      operationalRoles: ['host', 'support'],
      scopedBrands: ['ASM AI', 'Male AI', 'ADA'],
      status: 'active',
      joinDate: '2026-10-05',
      lastActiveAt: '2026-12-19T13:55:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'STF-6',
      fullName: 'Phúc Mẫu',
      email: 'phuc@ada.example',
      phone: '0901000606',
      role: 'Member',
      operationalRoles: ['technical'],
      scopedBrands: ['ADA', 'ASM AI'],
      status: 'active',
      joinDate: '2026-10-12',
      lastActiveAt: '2026-12-19T12:15:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'STF-7',
      fullName: 'Minh Mẫu',
      email: 'minh@ada.example',
      phone: '0901000707',
      role: 'Member',
      operationalRoles: ['host', 'support'],
      scopedBrands: ['Mars', 'Pepsico', 'Curel'],
      status: 'active',
      joinDate: '2026-10-14',
      lastActiveAt: '2026-12-19T11:40:00+07:00',
      avatarUrl: null,
    },
    {
      id: 'STF-8',
      fullName: 'Hà Mẫu',
      email: 'ha@ada.example',
      phone: '0901000808',
      role: 'Member',
      operationalRoles: ['support', 'technical'],
      scopedBrands: ['Female AI', 'Male AI', 'KAO'],
      status: 'active',
      joinDate: '2026-10-18',
      lastActiveAt: '2026-12-19T10:50:00+07:00',
      avatarUrl: null,
    },
  ]
}

export function createSeedRegistrations(shifts: V40Shift[]): V40ShiftRegistration[] {
  const openShifts = shifts.filter(s => s.registrationOpen).slice(0, 6)
  return openShifts.map((s, idx) => ({
    id: `REG-${String(idx + 1).padStart(3, '0')}`,
    shiftId: s.id,
    segmentId: s.segments[0]?.id ?? null,
    role: idx % 2 === 0 ? 'host' : 'support',
    roleLabel: idx % 2 === 0 ? 'Host' : 'Hỗ trợ',
    applicantId: idx % 2 === 0 ? 'STF-4' : 'STF-5',
    applicantName: idx % 2 === 0 ? 'Kiều Mẫu' : 'An Mẫu',
    status: idx < 3 ? 'pending' : idx === 3 ? 'approved' : 'rejected',
    source: 'self_register',
    createdAtIso: '2026-12-19T11:15:00+07:00',
    reviewedBy: idx >= 3 ? 'Điều phối Mẫu' : null,
    reviewedAtIso: idx >= 3 ? '2026-12-19T12:30:00+07:00' : null,
    reviewNote: idx === 4 ? 'Đã đủ định biên khung giờ này.' : null,
    version: 1,
  }))
}

export function createSeedStudioRooms(): V40StudioRoom[] {
  return [
    {
      id: 'RM-01',
      name: 'Studio 01',
      location: 'Tầng 3 · Khu A',
      capacity: 4,
      equipment: ['Camera Sony FX3', 'Đèn Key 300W', 'Mic Rode Pro'],
      status: 'active',
    },
    {
      id: 'RM-02',
      name: 'Studio 02',
      location: 'Tầng 3 · Khu B',
      capacity: 3,
      equipment: ['Camera A7S III', 'Đèn Softbox', 'Bàn trộn ATEM'],
      status: 'active',
    },
    {
      id: 'RM-03',
      name: 'Studio mẫu',
      location: 'Tầng 4 · Khu C',
      capacity: 5,
      equipment: ['LED Wall', '2x Sony FX3', 'Mixer Yamaha'],
      status: 'active',
    },
  ]
}

export function createSeedStudioBookings(shifts: V40Shift[]): V40StudioBooking[] {
  return shifts
    .filter(s => s.date === V40_DEMO_DAY && s.studio)
    .slice(0, 8)
    .map((s, idx) => ({
      id: `BK-${String(idx + 1).padStart(3, '0')}`,
      roomId: s.studio === 'Studio 02' ? 'RM-02' : 'RM-01',
      roomName: s.studio || 'Studio 01',
      shiftId: s.id,
      brandName: s.brandName,
      date: s.date,
      startMinute: s.startMinute,
      endMinute: s.endMinute,
      status: 'confirmed',
      notes: s.notes || 'Đã khóa thiết bị tiêu chuẩn.',
      version: 1,
    }))
}

export function createSeedSwaps(shifts: V40Shift[]): V40SwapRequest[] {
  const todayShifts = shifts.filter(s => s.date === V40_DEMO_DAY)
  const s1 = todayShifts[1] ?? shifts[0]
  const s2 = todayShifts[4] ?? shifts[1]
  const s3 = shifts.find(s => s.id === 'CA-20261224-15') ?? shifts[2]
  return [
    {
      id: 'DC-001',
      kind: 'pass',
      sourceShiftId: s1.id,
      targetShiftId: null,
      sourceSegmentId: s1.segments[0]?.id ?? null,
      targetSegmentId: null,
      role: 'host',
      requesterId: 'acc-member-01',
      requesterName: 'Nhân sự Mẫu',
      targetStaffId: 'STF-4',
      targetStaffName: 'Kiều Mẫu',
      status: 'pending_approval',
      reason: 'Trùng lịch kiểm tra sức khỏe định kỳ buổi tối.',
      handoverNote: 'Đã chuẩn bị sẵn kịch bản và voucher flash sale.',
      createdAtIso: '2026-12-19T14:51:00+07:00',
      expiresAtIso: '2026-12-19T17:51:00+07:00',
      conflictWarning: null,
      version: 1,
    },
    {
      id: 'DC-002',
      kind: 'swap',
      sourceShiftId: s3.id,
      targetShiftId: s2.id,
      sourceSegmentId: s3.segments[0]?.id ?? null,
      targetSegmentId: s2.segments[0]?.id ?? null,
      role: 'support',
      requesterId: 'STF-5',
      requesterName: 'An Mẫu',
      targetStaffId: 'acc-member-01',
      targetStaffName: 'Nhân sự Mẫu',
      status: 'pending_target',
      reason: 'Cần đổi sang khung chiều để thuận tiện di chuyển.',
      handoverNote: 'Bàn giao danh sách SKU ưu tiên trước giờ live.',
      createdAtIso: '2026-12-19T12:10:00+07:00',
      expiresAtIso: '2026-12-20T12:10:00+07:00',
      conflictWarning: null,
      version: 1,
    },
    {
      id: 'DC-003',
      kind: 'pass',
      sourceShiftId: s2.id,
      targetShiftId: null,
      sourceSegmentId: s2.segments[0]?.id ?? null,
      targetSegmentId: null,
      role: 'host',
      requesterId: 'STF-4',
      requesterName: 'Kiều Mẫu',
      targetStaffId: 'STF-5',
      targetStaffName: 'An Mẫu',
      status: 'approved',
      reason: 'Hỗ trợ ca dự phòng KAO.',
      handoverNote: 'Đã bàn giao quyền host và KV.',
      createdAtIso: '2026-12-17T15:00:00+07:00',
      expiresAtIso: '2026-12-17T17:00:00+07:00',
      conflictWarning: null,
      version: 2,
    },
  ]
}

export function createSeedReports(shifts: V40Shift[]): V40EndOfShiftReport[] {
  const candidates = shifts.filter(s => s.date === V40_DEMO_DAY && (s.status === 'done' || s.status === 'live')).slice(0, 6)
  return candidates.map((s, idx) => ({
    id: `RPT-${s.id}`,
    shiftId: s.id,
    brandName: s.brandName,
    platformName: s.platformName,
    date: s.date,
    status: s.status === 'done' ? 'approved' : idx % 2 === 0 ? 'submitted' : 'draft',
    gmvVnd: 9200000 + idx * 1850000,
    ordersCount: 64 + idx * 14,
    viewsCount: 4120 + idx * 780,
    requiredFieldsCompleted: idx === 1 ? 4 : 6,
    requiredFieldsTotal: 6,
    ocrPendingCount: idx === 1 ? 2 : 0,
    hasDashboardProof: idx !== 2,
    excelExportState: s.status === 'done' ? 'ready' : 'none',
    revision: 1,
    version: 1,
    assigneeName: s.assigned.host[0] ?? 'Kiều Mẫu',
    issues: idx === 1 ? [{ id: 'ISS-1', target: 'sales', description: 'Chênh lệch số liệu OCR và nhập tay 120.000₫' }] : [],
  }))
}

export function createSeedNotifications(role: V40Role): V40NotificationItem[] {
  const base: Array<{
    id: string
    codeIdx: number
    title: string
    body: string
    createdAtIso: string
    read: boolean
    targetScreen: V40NotificationItem['targetScreen']
    group: V40NotificationItem['group']
    targetEntityId: string | null
  }> = [
    {
      id: 'N-001',
      codeIdx: 2,
      title: 'Phân công ca mới · Female AI',
      body: 'Bạn được phân công ca mẫu. Xem khung giờ, vị trí và định biên trong chi tiết ca.',
      createdAtIso: '2026-12-19T14:40:00+07:00',
      read: false,
      targetScreen: 'calendar',
      group: 'staffing',
      targetEntityId: 'CA-20261219-06',
    },
    {
      id: 'N-002',
      codeIdx: 9,
      title: 'Báo cáo cuối ca đang chờ đối soát',
      body: 'Báo cáo mẫu đã gửi; xem số liệu và minh chứng trong chi tiết ca.',
      createdAtIso: '2026-12-19T13:20:00+07:00',
      read: false,
      targetScreen: 'reports',
      group: 'reports',
      targetEntityId: 'CA-20261219-06',
    },
    {
      id: 'N-004',
      codeIdx: 1,
      title: 'Yêu cầu đăng ký ca mới',
      body: 'Có yêu cầu nhân sự đang chờ xét duyệt. Mở hàng đợi để rà định biên và thời gian.',
      createdAtIso: '2026-12-19T11:15:00+07:00',
      read: false,
      targetScreen: 'staffing',
      group: 'staffing',
      targetEntityId: 'REG-001',
    },
    {
      id: 'N-006',
      codeIdx: 13,
      title: 'Import không hoàn tất',
      body: 'Một lô nhập lịch mẫu còn có dòng lỗi; mở lịch sử để kiểm tra.',
      createdAtIso: '2026-12-19T15:08:00+07:00',
      read: false,
      targetScreen: 'calendar',
      group: 'operations',
      targetEntityId: 'IMP-017',
    },
    {
      id: 'N-007',
      codeIdx: 5,
      title: 'Yêu cầu PASS / đổi ca đang chờ',
      body: 'Kiểm tra yêu cầu chuyển ca và thời hạn phản hồi trong trung tâm đổi ca.',
      createdAtIso: '2026-12-19T14:51:00+07:00',
      read: false,
      targetScreen: 'swaps',
      group: 'staffing',
      targetEntityId: 'DC-001',
    },
    {
      id: 'N-008',
      codeIdx: 0,
      title: 'Yêu cầu tài khoản mới',
      body: 'Mở danh bạ nhân sự để kiểm tra yêu cầu cấp tài khoản.',
      createdAtIso: '2026-12-19T10:30:00+07:00',
      read: false,
      targetScreen: 'staff',
      group: 'system',
      targetEntityId: null,
    },
    {
      id: 'N-009',
      codeIdx: 3,
      title: 'Đăng ký ca được duyệt',
      body: 'Đăng ký nhân sự đã được duyệt. Mở lịch cá nhân để xem ca.',
      createdAtIso: '2026-12-19T09:25:00+07:00',
      read: false,
      targetScreen: 'mine',
      group: 'staffing',
      targetEntityId: 'CA-20261219-06',
    },
    {
      id: 'N-003',
      codeIdx: 12,
      title: 'Lô IMP-018 có cảnh báo',
      body: 'Kiểm tra các dòng cảnh báo và kết quả nhập trong Lịch sử import.',
      createdAtIso: '2026-12-18T16:40:00+07:00',
      read: true,
      targetScreen: 'calendar',
      group: 'operations',
      targetEntityId: 'IMP-018',
    },
    {
      id: 'N-005',
      codeIdx: 14,
      title: 'Thông báo hệ thống',
      body: 'Bạn có thể quản lý hồ sơ và tùy chọn thông báo trong tài khoản.',
      createdAtIso: '2026-12-18T09:00:00+07:00',
      read: true,
      targetScreen: 'profile',
      group: 'system',
      targetEntityId: null,
    },
  ]
  return base
    .filter(item => {
      if (role === 'Admin') return true
      if (role === 'Leader') return item.codeIdx !== 0
      return ![0, 1, 9, 11, 12, 13].includes(item.codeIdx)
    })
    .map(({ id, title, body, createdAtIso, read, targetScreen, group, targetEntityId }) => ({
      id,
      title,
      body,
      createdAtIso,
      read,
      targetScreen,
      group,
      targetEntityId,
    }))
}

export function createSeedTasks(): V40TaskItem[] {
  return [
    {
      id: 'TSK-01',
      title: 'Duyệt 3 yêu cầu đăng ký ca thiếu nhân sự',
      shiftId: 'CA-20261219-07',
      priority: 'high',
      dueLabel: '16:00 ICT',
      done: false,
      assigneeRole: 'Leader',
      conclusionNote: null,
    },
    {
      id: 'TSK-02',
      title: 'Đối soát OCR báo cáo Female AI · 13:00–17:00',
      shiftId: 'CA-20261219-06',
      priority: 'medium',
      dueLabel: '17:30 ICT',
      done: false,
      assigneeRole: 'Admin',
      conclusionNote: null,
    },
    {
      id: 'TSK-03',
      title: 'Xác nhận ảnh check-in ca Live Male AI',
      shiftId: 'CA-20261219-02',
      priority: 'medium',
      dueLabel: 'Hôm nay',
      done: true,
      assigneeRole: 'Admin',
      conclusionNote: 'Đã xác minh ảnh check-in hợp lệ.',
    },
  ]
}

export function createSeedAttendance(shifts: V40Shift[]): V40AttendanceRecord[] {
  return shifts
    .filter(s => s.isMine || s.date === V40_DEMO_DAY)
    .slice(0, 10)
    .map((s, idx) => {
      const staffName = s.isMine ? 'Nhân sự Mẫu' : s.assigned.host[0] || 'Kiều Mẫu'
      return {
        id: `ATT-${s.id}`,
        shiftId: s.id,
        staffId: V40_STAFF_ID_BY_NAME[staffName] ?? 'STF-4',
        staffName,
        role: 'host',
        status: s.status === 'done' ? (idx % 3 === 0 ? 'exception' : 'out') : s.status === 'live' ? 'in' : 'ready',
        checkInMinute: s.status === 'live' || s.status === 'done' ? s.startMinute - 5 : null,
        checkOutMinute: s.status === 'done' && idx % 3 !== 0 ? s.endMinute + 3 : null,
        photoState: s.status === 'done' ? 'verified' : s.status === 'live' ? 'pending' : 'none',
        photoUrl: null,
        notes: s.notes || '',
        isOutsideWindow: false,
        version: 1,
      }
    })
}

export function createSeedLiveEvents(shifts: V40Shift[]): V40LiveSessionEvent[] {
  const liveShift = shifts.find(s => s.status === 'live') ?? shifts[0]
  return [
    {
      id: 'LIV-001',
      shiftId: liveShift.id,
      minute: V40_AS_OF_MINUTES - 20,
      kind: 'status_change',
      actorName: 'Điều phối Mẫu',
      summary: 'Chuyển phiên sang trạng thái Đang live · ổn định đường truyền RTMP.',
    },
    {
      id: 'LIV-002',
      shiftId: liveShift.id,
      minute: V40_AS_OF_MINUTES - 5,
      kind: 'note',
      actorName: 'Kiều Mẫu',
      summary: 'Ghim giỏ SKU chủ lực và kích hoạt voucher khung giờ vàng.',
    },
  ]
}

export function createSeedStorageFiles(): V40StorageFile[] {
  const fullCaps = {
    canView: true,
    canPreview: true,
    canDownload: true,
    canUpload: true,
    canAttach: true,
    canDelete: true,
    canManageAcl: true,
  }
  return [
    {
      id: 'FIL-001',
      folderPath: '/01_ATTENDANCE_PRIVATE_EVIDENCE/01_CHECKIN_PHOTOS',
      name: 'checkin-CA-20261219-06.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 348210,
      sha256: 'demo-sha256-fil-001',
      updatedAtIso: '2026-12-19T12:55:00+07:00',
      uploaderId: 'acc-member-01',
      uploaderName: 'Nhân sự Mẫu',
      linkedShiftId: 'CA-20261219-06',
      linkedBrandId: 'BRD-1',
      linkedBrandName: 'Female AI',
      attachmentTarget: 'attendance:CA-20261219-06',
      provider: 'demo_local',
      isSimulatedDemo: true,
      version: 1,
      accessCapabilities: fullCaps,
    },
    {
      id: 'FIL-002',
      folderPath: '/02_REPORTS_EVIDENCE',
      name: 'dashboard-gmv-CA-20261219-03.png',
      mimeType: 'image/png',
      sizeBytes: 612480,
      sha256: 'demo-sha256-fil-002',
      updatedAtIso: '2026-12-19T13:18:00+07:00',
      uploaderId: 'STF-4',
      uploaderName: 'Kiều Mẫu',
      linkedShiftId: 'CA-20261219-03',
      linkedBrandId: 'BRD-5',
      linkedBrandName: 'ADA',
      attachmentTarget: 'report:CA-20261219-03',
      provider: 'demo_local',
      isSimulatedDemo: true,
      version: 1,
      accessCapabilities: fullCaps,
    },
    {
      id: 'FIL-003',
      folderPath: '/03_SCHEDULE_IMPORTS',
      name: 'Lich_livestream_T12.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      sizeBytes: 42190,
      sha256: 'demo-sha256-fil-003',
      updatedAtIso: '2026-12-19T09:12:00+07:00',
      uploaderId: 'acc-admin-01',
      uploaderName: 'Kiên Mẫu',
      linkedShiftId: null,
      linkedBrandId: null,
      linkedBrandName: null,
      attachmentTarget: 'import:IMP-019',
      provider: 'demo_local',
      isSimulatedDemo: true,
      version: 1,
      accessCapabilities: fullCaps,
    },
  ]
}

export function createSeedStorageRoutingRules(): V40StorageRoutingRule[] {
  return [
    {
      id: 'SRR-01',
      category: 'attendance',
      folderTemplate: '/01_ATTENDANCE_PRIVATE_EVIDENCE/{eventKind}',
      targetProvider: 'demo_local',
      accessPolicy: 'private_acl',
      enabled: true,
    },
    {
      id: 'SRR-02',
      category: 'reports',
      folderTemplate: '/02_REPORTS_EVIDENCE/{brandCode}',
      targetProvider: 'demo_local',
      accessPolicy: 'scoped_team',
      enabled: true,
    },
    {
      id: 'SRR-03',
      category: 'imports',
      folderTemplate: '/03_SCHEDULE_IMPORTS',
      targetProvider: 'demo_local',
      accessPolicy: 'admin_only',
      enabled: true,
    },
  ]
}

export function createSeedStorageResourceRegistry(): V40StorageResourceEntry[] {
  return [
    {
      id: 'SRE-01',
      resourceType: 'attendance',
      resourceId: 'CA-20261219-06',
      resourceLabel: 'Minh chứng chấm công Female AI',
      folderPath: '/01_ATTENDANCE_PRIVATE_EVIDENCE/01_CHECKIN_PHOTOS',
      fileCount: 1,
      provider: 'demo_local',
    },
    {
      id: 'SRE-02',
      resourceType: 'report',
      resourceId: 'CA-20261219-03',
      resourceLabel: 'Minh chứng Dashboard GMV ADA',
      folderPath: '/02_REPORTS_EVIDENCE',
      fileCount: 1,
      provider: 'demo_local',
    },
    {
      id: 'SRE-03',
      resourceType: 'general',
      resourceId: 'IMP-019',
      resourceLabel: 'Lô nhập lịch tháng 12',
      folderPath: '/03_SCHEDULE_IMPORTS',
      fileCount: 1,
      provider: 'demo_local',
    },
  ]
}

export function createSeedStorageHistory(): V40StorageHistoryEntry[] {
  return [
    {
      id: 'SH-001',
      fileId: 'FIL-001',
      action: 'upload',
      actorId: 'acc-member-01',
      actorName: 'Nhân sự Mẫu',
      timestampIso: '2026-12-19T12:55:00+07:00',
      summary: 'Tải lên ảnh check-in mô phỏng cục bộ (Demo Store).',
    },
    {
      id: 'SH-002',
      fileId: 'FIL-002',
      action: 'attach',
      actorId: 'STF-4',
      actorName: 'Kiều Mẫu',
      timestampIso: '2026-12-19T13:18:00+07:00',
      summary: 'Đính kèm minh chứng báo cáo CA-20261219-03.',
    },
  ]
}

const HTML_SKU_NAMES = [
  'Sữa rửa mặt dịu nhẹ',
  'Serum cấp ẩm',
  'Kem dưỡng phục hồi',
  'Dầu gội thảo mộc',
  'Sữa tắm hương trà',
  'Nước tẩy trang',
  'Kem chống nắng',
  'Tinh chất dưỡng tóc',
  'Gel làm sạch',
] as const

const HTML_SKU_VARIANT_ML = [100, 30, 50, 250, 300, 120, 50, 80, 150] as const
const HTML_SKU_CAMPAIGNS = ['Year End Sale', 'Always On', 'Payday', 'Cuối năm', 'Thường kỳ'] as const

export interface V40HtmlProductSeedMeta {
  id: string
  code: string
  brand: string
  name: string
  category: 'Chăm sóc da' | 'Chăm sóc tóc'
  variant: string
  tone: number
  hasImage: boolean
  shopeeCode: string
  tiktokCode: string
  status: 'active' | 'draft'
  approved: boolean
  priceVnd: number
  listPriceVnd: number
  voucher: string
  claim: string
  must: string
  avoid: string
  script: string
  source: string
  ver: number
  logs: string[]
  linkedShiftSlots: Array<{ shiftId: string; order: number; minutes: number }>
  offers: Array<{
    campaign: string
    start: string
    end: string
    approved: boolean
    priceVnd: number
    listPriceVnd: number
    voucher: string
  }>
}

/**
 * Rich V22/V30 HTML prototype metadata per SKU matching `ADA_OPS_Enterprise_V40.html` `seed()`
 * (lines 12879-12894), exposed without modifying the frozen `V40ProductSku` contract hash.
 */
export function createSeedHtmlSkuMeta(shifts: V40Shift[] = []): V40HtmlProductSeedMeta[] {
  const initialShifts = shifts.filter(s => s.status === 'live' || s.status === 'done' || s.date === V40_DEMO_DAY)
  const items: V40HtmlProductSeedMeta[] = []
  V40_BRAND_NAMES.forEach((brand, b) => {
    HTML_SKU_NAMES.forEach((name, i) => {
      const code = `SKU-${i + 1}`
      const id = `${brand}_${code}`
      const priceVnd = i === 4 ? 0 : 129000 + i * 15000
      const listPriceVnd = 189000 + i * 15000
      const voucher = i % 3 === 2 ? '' : 'LIVE10 · Giảm 10% từ 300.000 ₫'
      items.push({
        id,
        code,
        brand,
        name,
        category: i === 3 || i === 7 ? 'Chăm sóc tóc' : 'Chăm sóc da',
        variant: `${HTML_SKU_VARIANT_ML[i]} ml`,
        tone: i,
        hasImage: i !== 5,
        shopeeCode: `SP${b + 1}00${i}`,
        tiktokCode: i === 1 ? '' : `TT${b + 1}00${i}`,
        status: i === 8 ? 'draft' : 'active',
        approved: i !== 2,
        priceVnd,
        listPriceVnd,
        voucher,
        claim: 'Quy cách gọn, dễ sử dụng hằng ngày.',
        must: 'Đọc kỹ hướng dẫn sử dụng trên nhãn.',
        avoid: 'Không cam kết hiệu quả điều trị.',
        script: 'Giới thiệu quy cách, cách dùng và điều kiện áp dụng ưu đãi.',
        source: 'Nội dung mẫu ADA OPS',
        ver: 1,
        logs: ['19/12/2026 · Admin · Khởi tạo mẫu'],
        linkedShiftSlots: initialShifts
          .filter(s => s.brandName === brand && i < 3)
          .map(s => ({ shiftId: s.id, order: i + 1, minutes: 8 })),
        offers: HTML_SKU_CAMPAIGNS.map(campaign => ({
          campaign,
          start: '2026-09-01',
          end: '2026-12-31',
          approved: i !== 7,
          priceVnd,
          listPriceVnd,
          voucher,
        })),
      })
    })
  })
  return items
}

/**
 * Canonical 72-SKU MOD-17 seed derived deterministically from `ADA_OPS_Enterprise_V40.html` `seed()`
 * (8 brands × 9 product names = 72 SKUs; 64 active, 8 draft).
 */
export function createSeedSkus(shifts: V40Shift[] = []): V40ProductSku[] {
  return createSeedHtmlSkuMeta(shifts).map((meta, idx) => {
    const templateIdx = idx % HTML_SKU_NAMES.length
    return {
      id: meta.id,
      sku: meta.code,
      name: meta.name,
      brandName: meta.brand,
      priceVnd: meta.priceVnd,
      stockCount: HTML_SKU_VARIANT_ML[templateIdx],
      status: meta.status,
      publishProfileVersion: meta.ver,
      variantsCount: 1,
    }
  })
}

export function createSeedWorkforceIncidents(): V40WorkforceIncident[] {
  return [
    {
      id: 'INC-01',
      staffName: 'Nhân sự Mẫu',
      shiftId: 'CA-20261219-06',
      kind: 'late',
      state: 'pending',
      photoReviewState: 'pending',
      minutesDelta: 8,
      notes: 'Ảnh check-in tải lên lúc 13:08 ICT, đang chờ xác minh.',
    },
    {
      id: 'INC-02',
      staffName: 'An Mẫu',
      shiftId: 'CA-20261218-04',
      kind: 'photo_mismatch',
      state: 'approved',
      photoReviewState: 'yes',
      minutesDelta: 0,
      notes: 'Đã bổ sung ảnh minh chứng từ khu vực Studio 02.',
    },
  ]
}

export function createSeedDataQualityChecks(): V40DataQualityCheck[] {
  return [
    {
      id: 'DQ-01',
      category: 'staffing',
      title: 'Ca đang mở trong 48 giờ tới còn thiếu định biên Host/Hỗ trợ',
      severity: 'critical',
      affectedCount: 3,
      status: 'missing',
      targetScreen: 'staffing',
    },
    {
      id: 'DQ-02',
      category: 'reports',
      title: 'Báo cáo cuối phiên đã nộp có chỉ số OCR cần đối soát',
      severity: 'warning',
      affectedCount: 1,
      status: 'pending',
      targetScreen: 'reports',
    },
    {
      id: 'DQ-03',
      category: 'shifts',
      title: 'Đồng bộ đặt phòng Studio và định biên ca',
      severity: 'info',
      affectedCount: 0,
      status: 'good',
      targetScreen: 'resources',
    },
  ]
}

export function createSeedPayroll(): { periods: V40PayrollPeriod[]; lines: V40PayrollLine[] } {
  const periods: V40PayrollPeriod[] = [
    {
      id: 'PAY-2026-12',
      label: 'Kỳ lương Tháng 12/2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'open',
      revision: 2,
      version: 2,
      totalNetPayVnd: 42850000,
    },
    {
      id: 'PAY-2026-11',
      label: 'Kỳ lương Tháng 11/2026',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      status: 'locked',
      revision: 4,
      version: 4,
      totalNetPayVnd: 51200000,
    },
  ]
  const lines: V40PayrollLine[] = [
    {
      id: 'PL-01',
      periodId: 'PAY-2026-12',
      staffId: 'acc-member-01',
      staffName: 'Nhân sự Mẫu',
      role: 'host',
      workedHours: 36,
      approvedSegmentsCount: 9,
      basePayVnd: 9000000,
      bonusVnd: 1850000,
      deductionVnd: 0,
      netPayVnd: 10850000,
      status: 'verified',
    },
    {
      id: 'PL-02',
      periodId: 'PAY-2026-12',
      staffId: 'STF-4',
      staffName: 'Kiều Mẫu',
      role: 'host',
      workedHours: 48,
      approvedSegmentsCount: 12,
      basePayVnd: 12000000,
      bonusVnd: 3200000,
      deductionVnd: 200000,
      netPayVnd: 15000000,
      status: 'draft',
    },
    {
      id: 'PL-03',
      periodId: 'PAY-2026-12',
      staffId: 'STF-5',
      staffName: 'An Mẫu',
      role: 'support',
      workedHours: 42,
      approvedSegmentsCount: 11,
      basePayVnd: 8400000,
      bonusVnd: 1200000,
      deductionVnd: 0,
      netPayVnd: 9600000,
      status: 'verified',
    },
    {
      id: 'PL-04',
      periodId: 'PAY-2026-12',
      staffId: 'STF-6',
      staffName: 'Phúc Mẫu',
      role: 'technical',
      workedHours: 32,
      approvedSegmentsCount: 8,
      basePayVnd: 6800000,
      bonusVnd: 600000,
      deductionVnd: 0,
      netPayVnd: 7400000,
      status: 'verified',
    },
    {
      id: 'PL-05',
      periodId: 'PAY-2026-11',
      staffId: 'acc-member-01',
      staffName: 'Nhân sự Mẫu',
      role: 'host',
      workedHours: 44,
      approvedSegmentsCount: 11,
      basePayVnd: 11000000,
      bonusVnd: 2100000,
      deductionVnd: 0,
      netPayVnd: 13100000,
      status: 'locked',
    },
  ]
  return { periods, lines }
}

export function createSeedAuditLogs(): V40AuditLogEntry[] {
  return [
    {
      id: 'AUD-01',
      timestampIso: '2026-12-19T14:10:00+07:00',
      actorName: 'Điều phối Mẫu',
      actorRole: 'Leader',
      module: 'staffing',
      action: 'Cập nhật định biên',
      targetId: 'CA-20261219-07',
      beforeSummary: '14:30–16:30 · Trợ 0/1',
      afterSummary: '14:30–16:30 · Trợ 1/1',
    },
    {
      id: 'AUD-02',
      timestampIso: '2026-12-19T10:32:00+07:00',
      actorName: 'Kiên Mẫu',
      actorRole: 'Admin',
      module: 'calendar',
      action: 'Điều chỉnh giờ',
      targetId: 'CA-20261219-09',
      beforeSummary: '18:00 – 22:00',
      afterSummary: '18:30 – 22:30',
    },
    {
      id: 'AUD-03',
      timestampIso: '2026-12-18T16:40:00+07:00',
      actorName: 'Kiên Mẫu',
      actorRole: 'Admin',
      module: 'import',
      action: 'Tạo ca từ lô nhập',
      targetId: 'IMP-018',
      beforeSummary: 'Chưa có ca',
      afterSummary: '19/12 · 13:00 – 17:00',
    },
  ]
}

export function createSeedRules(): V40OperationalRule[] {
  return [
    {
      id: 'RUL-01',
      code: 'ATT_WINDOW_BEFORE_MIN',
      title: 'Cửa sổ mở check-in trước giờ live',
      category: 'attendance',
      enabled: true,
      version: 2,
      thresholdValue: '30 phút',
      description: 'Cho phép nhân sự check-in tối đa 30 phút trước giờ bắt đầu khung ca.',
    },
    {
      id: 'RUL-02',
      code: 'PASS_LEAD_HOURS',
      title: 'Thời hạn tối thiểu gửi yêu cầu PASS / Đổi ca',
      category: 'staffing',
      enabled: true,
      version: 1,
      thresholdValue: '4 giờ',
      description: 'Yêu cầu PASS phải được tạo trước thời điểm bắt đầu khung ca tối thiểu 4 giờ.',
    },
    {
      id: 'RUL-03',
      code: 'STUDIO_OVERLAP_GUARD',
      title: 'Chặn trùng lịch phòng Studio',
      category: 'studio',
      enabled: true,
      version: 3,
      thresholdValue: 'Bắt buộc',
      description: 'Không cho phép 2 ca hoặc 2 booking trùng khung giờ trên cùng phòng Studio.',
    },
  ]
}

export function createSeedMaintenance(): V40MaintenanceItem[] {
  return [
    {
      id: 'MNT-01',
      title: 'Bảo trì nâng cấp cụm đồng bộ báo cáo định kỳ',
      windowStartIso: '2026-12-20T01:00:00+07:00',
      windowEndIso: '2026-12-20T01:30:00+07:00',
      severity: 'notice',
      active: false,
      summary: 'Chế độ mô phỏng cửa sổ bảo trì theo vai trò, không khóa ghi Production.',
    },
  ]
}

export function createSeedImportBatches(): V40ImportBatch[] {
  return [
    {
      id: 'IMP-019',
      source: 'excel',
      sourceName: 'Lich_livestream_T12.xlsx',
      createdAtIso: '2026-12-19T09:12:00+07:00',
      status: 'confirmed',
      totalRows: 32,
      validRows: 32,
      invalidRows: 0,
      warningRows: 2,
      importedRows: 32,
    },
    {
      id: 'IMP-018',
      source: 'google_sheets',
      sourceName: 'Lịch vận hành tuần 51',
      createdAtIso: '2026-12-18T16:40:00+07:00',
      status: 'partial',
      totalRows: 25,
      validRows: 21,
      invalidRows: 4,
      warningRows: 1,
      importedRows: 19,
    },
    {
      id: 'IMP-017',
      source: 'excel',
      sourceName: 'Bo_sung_ca_T12.xlsx',
      createdAtIso: '2026-12-17T10:23:00+07:00',
      status: 'failed',
      totalRows: 12,
      validRows: 0,
      invalidRows: 12,
      warningRows: 0,
      importedRows: 0,
    },
  ]
}

export function createSeedSettings(): V40AppSettings {
  return {
    language: 'vi',
    density: 'standard',
    darkMode: false,
    notificationsEnabled: true,
    compactWeekAxis: true,
    defaultCalendarView: 'week',
    autoSnapshotMinutes: 0,
  }
}

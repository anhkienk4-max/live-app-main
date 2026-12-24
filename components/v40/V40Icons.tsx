'use client'

import * as React from 'react'

type IconProps = React.SVGProps<SVGSVGElement>

const baseSvgProps: IconProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

export function V40AdaMark(props: IconProps) {
  return (
    <svg className="mark" viewBox="0 0 36 35" aria-hidden="true" {...props}>
      <path fill="#4285ff" d="m17 2 5 7-14 24H0z" />
      <path fill="#b9d3fa" d="m22 11 14 22h-9l-9-15z" />
      <path fill="#2756ad" d="m16 3 1-1 5 7-4 7-5-7z" />
    </svg>
  )
}

export function V40IconChevronsLeft(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m14 6-6 6 6 6m5-12-6 6 6 6" /></svg>
}

export function V40IconChevronsRight(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m10 6 6 6-6 6M5 6l6 6-6 6" /></svg>
}

export function V40IconHome(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 21v-7h6v7" /></svg>
}

export function V40IconUser(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><circle cx="12" cy="7" r="3" /><path d="M5 21v-2a7 7 0 0 1 14 0v2" /></svg>
}

export function V40IconBell(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7m9 10a3 3 0 0 1-6 0" /></svg>
}

export function V40IconChevronDown(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m6 9 6 6 6-6" /></svg>
}

export function V40IconChevronRight(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m10 6 6 6-6 6" /></svg>
}

export function V40IconChevronLeft(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m14 6-6 6 6 6" /></svg>
}

export function V40IconCalendar(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
}

export function V40IconUsers(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><circle cx="9" cy="7" r="3" /><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 4a3 3 0 0 1 0 6m2 4a4 4 0 0 1 3 4v2" /></svg>
}

export function V40IconClock(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
}

export function V40IconCheckCircle(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg>
}

export function V40IconLayers(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5" /></svg>
}

export function V40IconSwap(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M4 7h15m-4-4 4 4-4 4m5 6H5m4-4-4 4 4 4" /></svg>
}

export function V40IconRadio(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><circle cx="12" cy="12" r="2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4m8.4-8.4a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" /></svg>
}

export function V40IconFileText(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6" /></svg>
}

export function V40IconActivity(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M3 12h4l3-7 4 14 3-7h4" /></svg>
}

export function V40IconFolder(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M3 5h6l2 2h10v12H3z" /></svg>
}

export function V40IconShieldCheck(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M12 22s7-4 7-10V5l-7-3-7 3v7c0 6 7 10 7 10z" /><path d="m9 12 2 2 4-4" /></svg>
}

export function V40IconTag(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M20 4h-8l-9 9 8 8 9-9z" /><circle cx="16" cy="8" r="1" /></svg>
}

export function V40IconSliders(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M4 7h16M4 12h16M4 17h16" /><circle cx="9" cy="7" r="2" fill="white" /><circle cx="15" cy="12" r="2" fill="white" /><circle cx="10" cy="17" r="2" fill="white" /></svg>
}

export function V40IconMenu(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
}

export function V40IconSearch(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
}

export function V40IconAlertTriangle(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m12 3 10 17H2zM12 9v4m0 3h.01" /></svg>
}

export function V40IconFilter(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" fill="white" /><circle cx="15" cy="17" r="2" fill="white" /></svg>
}

export function V40IconRefresh(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M20 7a8 8 0 0 0-13-2L4 8m0 0V3m0 5h5m-5 9a8 8 0 0 0 13 2l3-3m0 0v5m0-5h-5" /></svg>
}

export function V40IconClose(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="m6 6 12 12M18 6 6 18" /></svg>
}

export function V40IconUpload(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4" /></svg>
}

export function V40IconPlus(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M12 5v14M5 12h14" /></svg>
}

export function V40IconList(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>
}

export function V40IconLock(props: IconProps) {
  return <svg {...baseSvgProps} {...props}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
}

/** Exact mapping from ADA_OPS_Enterprise_V40.html sidebar hrefs to V40 icons */
export function V40RouteIcon({ href, ...props }: { href: string } & IconProps) {
  const path = href.split('?')[0]
  const tab = href.includes('?tab=') ? href.split('?tab=')[1]?.split('&')[0] : ''
  if (path === '/') return <V40IconHome {...props} />
  if (path === '/profile') return <V40IconUser {...props} />
  if (path === '/notifications') return <V40IconBell {...props} />
  if (path === '/calendar' && tab === 'open') return <V40IconClock {...props} />
  if (path === '/calendar' && tab === 'attendance') return <V40IconCheckCircle {...props} />
  if (path === '/calendar') return <V40IconCalendar {...props} />
  if (path === '/shifts' || path === '/staffing' || path === '/staff') return <V40IconUsers {...props} />
  if (path === '/registration') return <V40IconCheckCircle {...props} />
  if (path === '/resources' || path === '/brand-catalog' || path === '/platforms') return <V40IconLayers {...props} />
  if (path === '/swaps') return <V40IconSwap {...props} />
  if (path === '/live') return <V40IconRadio {...props} />
  if (path === '/reports' || path === '/payroll' || path === '/my-payslip' || path === '/audit') return <V40IconFileText {...props} />
  if (path === '/analytics' || path === '/workforce') return <V40IconActivity {...props} />
  if (path === '/storage') return <V40IconFolder {...props} />
  if (path === '/data-quality' || path === '/admin' || path === '/rules') return <V40IconShieldCheck {...props} />
  if (path === '/brands' || path === '/campaigns') return <V40IconTag {...props} />
  if (path === '/maintenance' || path === '/settings') return <V40IconSliders {...props} />
  return <V40IconList {...props} />
}

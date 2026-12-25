import React from 'react'

export const V40_SVG_DRAWINGS = {
  eye: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.4"/>',
  edit: '<path d="m4 15 11-11 5 5L9 20H4zM12 7l5 5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/>',
  settings:
    '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/><circle cx="10" cy="17" r="2" fill="white"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users:
    '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 4a3 3 0 0 1 0 6m2 4a4 4 0 0 1 3 4v2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  live: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4m8.4-8.4a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  swap: '<path d="M4 7h15m-4-4 4 4-4 4m5 6H5m4-4-4 4 4 4"/>',
  stack: '<path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  folder: '<path d="M3 5h6l2 2h10v12H3z"/>',
  tag: '<path d="M20 4h-8l-9 9 8 8 9-9z"/><circle cx="16" cy="8" r="1"/>',
  shield: '<path d="M12 22s7-4 7-10V5l-7-3-7 3v7c0 6 7 10 7 10z"/><path d="m9 12 2 2 4-4"/>',
  person: '<circle cx="12" cy="7" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7m9 10a3 3 0 0 1-6 0"/>',
  camera: '<path d="M4 6h4l2-2h4l2 2h4v13H4z"/><circle cx="12" cy="12" r="3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  double: '<path d="m14 6-6 6 6 6m5-12-6 6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  filter:
    '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="white"/><circle cx="15" cy="17" r="2" fill="white"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  alert: '<path d="m12 3 10 17H2zM12 9v4m0 3h.01"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  refresh: '<path d="M20 7a8 8 0 0 0-13-2L4 8m0 0V3m0 5h5m-5 9a8 8 0 0 0 13 2l3-3m0 0v5m0-5h-5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
} as const

export type V40SvgName = keyof typeof V40_SVG_DRAWINGS

function renderIconElements(name: V40SvgName): React.ReactNode {
  switch (name) {
    case 'eye':
      return (
        <>
          <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
          <circle cx="12" cy="12" r="2.4" />
        </>
      )
    case 'edit':
      return <path d="m4 15 11-11 5 5L9 20H4zM12 7l5 5" />
    case 'copy':
      return (
        <>
          <rect x="8" y="8" width="12" height="12" rx="2" />
          <path d="M16 8V4H4v12h4" />
        </>
      )
    case 'trash':
      return <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7" />
    case 'settings':
      return (
        <>
          <path d="M4 7h16M4 12h16M4 17h16" />
          <circle cx="9" cy="7" r="2" fill="white" />
          <circle cx="15" cy="12" r="2" fill="white" />
          <circle cx="10" cy="17" r="2" fill="white" />
        </>
      )
    case 'link':
      return <path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2" />
    case 'calendar':
      return (
        <>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </>
      )
    case 'home':
      return (
        <>
          <path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <path d="M9 21v-7h6v7" />
        </>
      )
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      )
    case 'users':
      return (
        <>
          <circle cx="9" cy="7" r="3" />
          <path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 4a3 3 0 0 1 0 6m2 4a4 4 0 0 1 3 4v2" />
        </>
      )
    case 'check':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12 3 3 5-6" />
        </>
      )
    case 'file':
      return <path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6" />
    case 'activity':
      return <path d="M3 12h4l3-7 4 14 3-7h4" />
    case 'live':
      return (
        <>
          <circle cx="12" cy="12" r="2" />
          <path d="M7.8 7.8a6 6 0 0 0 0 8.4m8.4-8.4a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" />
        </>
      )
    case 'swap':
      return <path d="M4 7h15m-4-4 4 4-4 4m5 6H5m4-4-4 4 4 4" />
    case 'stack':
      return <path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5" />
    case 'folder':
      return <path d="M3 5h6l2 2h10v12H3z" />
    case 'tag':
      return (
        <>
          <path d="M20 4h-8l-9 9 8 8 9-9z" />
          <circle cx="16" cy="8" r="1" />
        </>
      )
    case 'shield':
      return <path d="M12 22s7-4 7-10V5l-7-3-7 3v7c0 6 7 10 7 10zM9 12l2 2 4-4" />
    case 'person':
      return (
        <>
          <circle cx="12" cy="7" r="3" />
          <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
        </>
      )
    case 'bell':
      return <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7m9 10a3 3 0 0 1-6 0" />
    case 'camera':
      return (
        <>
          <path d="M4 6h4l2-2h4l2 2h4v13H4z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )
    case 'menu':
      return <path d="M4 6h16M4 12h16M4 18h16" />
    case 'more':
      return <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={4} />
    case 'left':
      return <path d="m14 6-6 6 6 6" />
    case 'right':
      return <path d="m10 6 6 6-6 6" />
    case 'down':
      return <path d="m6 9 6 6 6-6" />
    case 'double':
      return <path d="m14 6-6 6 6 6m5-12-6 6 6 6" />
    case 'plus':
      return <path d="M12 5v14M5 12h14" />
    case 'close':
      return <path d="m6 6 12 12M18 6 6 18" />
    case 'filter':
      return (
        <>
          <path d="M4 7h16M4 17h16" />
          <circle cx="9" cy="7" r="2" fill="white" />
          <circle cx="15" cy="17" r="2" fill="white" />
        </>
      )
    case 'download':
      return <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />
    case 'upload':
      return <path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4" />
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5m0-8h.01" />
        </>
      )
    case 'alert':
      return <path d="m12 3 10 17H2zM12 9v4m0 3h.01" />
    case 'list':
      return <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
    case 'refresh':
      return <path d="M20 7a8 8 0 0 0-13-2L4 8m0 0V3m0 5h5m-5 9a8 8 0 0 0 13 2l3-3m0 0v5m0-5h-5" />
    case 'search':
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4 4" />
        </>
      )
  }
}

export function V40HtmlIcon({ name, className }: { name: V40SvgName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {renderIconElements(name)}
    </svg>
  )
}

export function V40HtmlLogo({ className = 'mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 36 35" aria-hidden="true">
      <path fill="#4285ff" d="m17 2 5 7-14 24H0z" />
      <path fill="#b9d3fa" d="m22 11 14 22h-9l-9-15z" />
      <path fill="#2756ad" d="m16 3 1-1 5 7-4 7-5-7z" />
    </svg>
  )
}

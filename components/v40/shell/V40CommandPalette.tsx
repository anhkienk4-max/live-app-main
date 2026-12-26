'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40Brand, V40Shift, V40StaffMember } from '@/lib/v40-frontend/contracts'
import { useV40Shell } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'
import { formatDateVn, formatMinutesHm } from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40_NAV_GROUPS, V40_OVERVIEW_LINKS } from './V40Sidebar'

interface CommandEntry {
  id: string
  name: string
  group: string
  href: string
  icon: V40SvgName
}

export function V40CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null
  return <V40CommandPaletteInner onClose={onClose} />
}

function V40CommandPaletteInner({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const { dataSource, role, language, t } = useV40Shell()
  const [query, setQuery] = React.useState('')
  const [shifts, setShifts] = React.useState<V40Shift[]>([])
  const [staff, setStaff] = React.useState<V40StaffMember[]>([])
  const [brands, setBrands] = React.useState<V40Brand[]>([])
  const [activeIndex, setActiveIndex] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    void Promise.all([dataSource.listAllScopedShifts(), dataSource.listStaff(), dataSource.listBrands()]).then(
      ([sRes, stRes, bRes]) => {
        if (sRes.ok) setShifts(sRes.data)
        if (stRes.ok) setStaff(stRes.data)
        if (bRes.ok) setBrands(bRes.data)
      },
    )
    const id = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(id)
  }, [dataSource])

  const entries = React.useMemo<CommandEntry[]>(() => {
    const q = query.trim().toLowerCase()
    const navEntries: CommandEntry[] = [
      ...V40_OVERVIEW_LINKS,
      ...V40_NAV_GROUPS.flatMap(g => g.items),
    ]
      .filter(i => !i.minRole || role === 'Admin' || (i.minRole === 'Leader' && role === 'Leader'))
      .map(i => ({
        id: `nav:${i.href}`,
        name: language === 'en' ? i.labelEn : i.labelVi,
        group: t('Màn hình', 'Screens'),
        href: i.href,
        icon: i.icon,
      }))

    const brandEntries: CommandEntry[] = brands.map(b => ({
      id: `brand:${b.id}`,
      name: b.name,
      group: t('Thương hiệu', 'Brands'),
      href: `/calendar?brand=${encodeURIComponent(b.name)}`,
      icon: 'tag',
    }))

    const staffEntries: CommandEntry[] = staff.map(st => ({
      id: `staff:${st.id}`,
      name: st.fullName,
      group: `${t('Nhân sự', 'Staff')} · ${st.role}`,
      href: '/staff',
      icon: 'person',
    }))

    const shiftEntries: CommandEntry[] = shifts.slice(0, 60).map(sh => ({
      id: `shift:${sh.id}`,
      name: `${sh.id} · ${sh.title}`,
      group: `${formatDateVn(sh.date)} · ${formatMinutesHm(sh.startMinute)}–${formatMinutesHm(sh.endMinute)}`,
      href: `/calendar?shift_id=${encodeURIComponent(sh.id)}`,
      icon: 'calendar',
    }))

    const all = [...navEntries, ...brandEntries, ...staffEntries, ...shiftEntries]
    if (!q) return all.slice(0, 16)
    return all
      .filter(item => `${item.name} ${item.group}`.toLowerCase().includes(q))
      .slice(0, 24)
  }, [brands, language, query, role, shifts, staff, t])

  if (!open) return null

  const openEntry = (entry: CommandEntry) => {
    onClose()
    router.push(entry.href)
  }

  return (
    <dialog
      open
      id="dialog"
      className="command-dialog"
      aria-labelledby="v40-cmd-title"
      onCancel={e => {
        e.preventDefault()
        onClose()
      }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="dialog-head">
        <div>
          <h2 id="v40-cmd-title">{t('Tìm kiếm toàn app', 'Global Search')}</h2>
        </div>
        <button type="button" className="btn icon ghost" aria-label={t('Đóng', 'Close')} onClick={onClose}>
          <V40HtmlIcon name="close" />
        </button>
      </div>
      <div className="dialog-body">
        <label className="command-input">
          <V40HtmlIcon name="search" />
          <input
            ref={inputRef}
            id="global-search-input"
            type="search"
            autoComplete="off"
            aria-label={t('Tìm kiếm toàn app', 'Global Search')}
            placeholder={t('Tìm ca, nhân sự, thương hiệu, chiến dịch…', 'Search shifts, staff, brands, campaigns…')}
            value={query}
            onChange={e => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIndex(i => Math.min(entries.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIndex(i => Math.max(0, i - 1))
              } else if (e.key === 'Enter' && entries[activeIndex]) {
                e.preventDefault()
                openEntry(entries[activeIndex])
              } else if (e.key === 'Escape') {
                onClose()
              }
            }}
          />
        </label>

        <div className="command-results">
          {entries.length === 0 ? (
            <div className="empty">
              <V40HtmlIcon name="search" />
              <b>{t('Không có kết quả', 'No results')}</b>
              <span>{t('Thử tên chức năng, mã ca hoặc từ khóa khác.', 'Try another feature name, shift ID, or keyword.')}</span>
            </div>
          ) : (
            <section className="command-section">
              <h3 className="command-label">{t('Kết quả khớp', 'Matches')} ({entries.length})</h3>
              {entries.map((entry, idx) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`command-item${idx === activeIndex ? ' active' : ''}`}
                  onClick={() => openEntry(entry)}
                >
                  <V40HtmlIcon name={entry.icon} />
                  <span>
                    <b>{entry.name}</b>
                    <small>{entry.group}</small>
                  </span>
                </button>
              ))}
            </section>
          )}
        </div>

        <p className="hint command-hint">
          {t('↑ ↓ để chọn · Enter để mở · Esc để đóng', '↑ ↓ to select · Enter to open · Esc to close')}
        </p>
      </div>
    </dialog>
  )
}

'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { PageSize } from '@/lib/utils/pagination'
import './swaps-v40.css'

export type SwapCopy = (vi: string, en: string) => string

export function SwapDialog({ title, subtitle, onClose, busy, footer, children }: {
  title: string
  subtitle?: string
  onClose: () => void
  busy?: boolean
  footer?: ReactNode
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog ref={ref} className="swap-v40 swap-dialog" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
      <div className="swap-dialog-frame">
        <header className="swap-dialog-head">
          <div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="swap-button swap-icon" aria-label="Đóng / Close" disabled={busy} onClick={onClose}><X aria-hidden="true" /></button>
        </header>
        <div className="swap-dialog-body">{children}</div>
        {footer && <footer className="swap-dialog-foot">{footer}</footer>}
      </div>
    </dialog>
  )
}

export function SwapPager({ page, pageSize, total, onPage, onSize, copy }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void
  onSize?: (size: PageSize) => void; copy: SwapCopy
}) {
  const last = Math.max(1, Math.ceil(total / pageSize))
  return <nav className="swap-pager" aria-label={copy('Phân trang', 'Pagination')}>
    <span>{total ? (page - 1) * pageSize + 1 : 0}–{Math.min(total, page * pageSize)} / {total}</span>
    <div className="swap-actions">
      {onSize && <select aria-label={copy('Số dòng mỗi trang', 'Rows per page')} value={pageSize} onChange={event => onSize(Number(event.target.value) as PageSize)}>
        {[10, 20, 50].map(size => <option key={size} value={size}>{size} / {copy('trang', 'page')}</option>)}
      </select>}
      <button className="swap-button" type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>{copy('Trước', 'Previous')}</button>
      <span>{page}/{last}</span>
      <button className="swap-button" type="button" disabled={page >= last} onClick={() => onPage(page + 1)}>{copy('Sau', 'Next')}</button>
    </div>
  </nav>
}

export function SwapMultiSelect({ label, values, options, onChange, copy }: {
  label: string; values: string[]; options: { value: string; label: string }[]; onChange: (values: string[]) => void; copy: SwapCopy
}) {
  const [query, setQuery] = useState('')
  const filtered = options.filter(option => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return <details className="swap-multi">
    <summary>{label}{values.length ? ' · ' + values.length : ''}</summary>
    <div className="swap-options">
      <input type="search" value={query} onChange={event => setQuery(event.target.value)}
        aria-label={`${copy('Tìm', 'Search')} ${label.toLocaleLowerCase()}`} />
      <div className="swap-actions"><button className="swap-button" type="button" onClick={() => { onChange([]); setQuery('') }}>
        {copy('Tất cả', 'All')}
      </button>{values.length > 0 && <button className="swap-button" type="button" onClick={() => onChange([])}>{copy('Bỏ chọn', 'Clear')}</button>}</div>
      {filtered.map(option => <label key={option.value}>
        <input type="checkbox" checked={values.includes(option.value)} onChange={event =>
          onChange(event.target.checked ? [...values, option.value] : values.filter(value => value !== option.value))} />
        {option.label}
      </label>)}
      {!filtered.length && <span className="swap-secondary">{copy('Không có kết quả', 'No results')}</span>}
    </div>
  </details>
}

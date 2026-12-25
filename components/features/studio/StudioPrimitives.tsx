import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export function StudioButton({ className = '', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={`sv40-button ${className}`} {...props} />
}

export function StudioChip({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={`sv40-chip ${tone}`}>{children}</span>
}

export function StudioPanel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return <section className="sv40-panel"><header><h2>{title}</h2>{actions && <div className="sv40-actions">{actions}</div>}</header>{children}</section>
}

export function StudioTable({ columns, rows, label, empty = 'Không có dữ liệu phù hợp' }: {
  columns: string[]; rows: { id: string; cells: ReactNode[] }[]; label: string; empty?: string
}) {
  return <div className="sv40-table" role="region" aria-label={label} tabIndex={0}>
    <table aria-label={label}>
      <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows.map(({ id, cells }) => <tr key={id}>{cells.map((cell, i) => <td key={columns[i]}>{cell}</td>)}</tr>)}</tbody>
    </table>
    {!rows.length && <div className="sv40-empty">{empty}</div>}
  </div>
}

export function StudioDialog({ title, children, close, drawer = false, narrow = false, busy = false }: {
  title: string; children: ReactNode; close: () => void; drawer?: boolean; narrow?: boolean; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} aria-label={title} className={`sv40-dialog ${drawer ? 'drawer' : narrow ? 'narrow' : ''}`}
    onCancel={(event) => { event.preventDefault(); if (!busy) close() }}>
    <header><h2>{title}</h2><StudioButton onClick={close} aria-label="Đóng" disabled={busy}>×</StudioButton></header>
    {children}
  </dialog>
}

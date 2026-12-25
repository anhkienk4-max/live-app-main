'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useTranslation } from '@/lib/i18n'
import './workspace-tools.css'

export function WorkspaceDialog({
  title,
  close,
  children,
  drawer = false,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  drawer?: boolean
  wide?: boolean
}) {
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={'v40-work-dialog' + (wide ? ' wide' : '') + (drawer ? ' v40-side' : '')}
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <div className="x-line">
          <h2 id={id}>{title}</h2>
          <button className="btn ghost icon" type="button" onClick={close} aria-label="Đóng / Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function WorkspaceTools({
  children,
  extra,
  filter,
}: {
  children: ReactNode
  extra?: ReactNode
  filter?: () => void
}) {
  const { language } = useTranslation()
  const vi = language === 'vi'
  const [open, setOpen] = useState(false)
  const search = () => window.dispatchEvent(new CustomEvent('v40:open-global-search'))
  const [dark, setDark] = useState(false)
  return (
    <>
      <div id="p-bar">
        <div className="p-nav">
          <span className="p-new">V26</span>
          {children}
        </div>
        <div className="p-right">
          {extra}
          <button className="btn small ghost" type="button" onClick={search}>
            <Search size={14} />
            Ctrl K
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              setOpen(true)
              setDark(document.body.classList.contains('v40-night'))
            }}
          >
            <SlidersHorizontal size={14} />
            {vi ? 'Tiện ích' : 'Tools'}
          </button>
        </div>
      </div>
      {open && (
        <WorkspaceDialog
          wide
          title={vi ? 'Tiện ích không gian làm việc' : 'Workspace tools'}
          close={() => setOpen(false)}
        >
          <div className="x-two">
            <button
              className="btn"
              onClick={() => {
                setOpen(false)
                setTimeout(search, 0)
              }}
            >
              {vi ? 'Tìm nhanh' : 'Quick search'}
            </button>
            {filter && (
              <button
                className="btn"
                onClick={() => {
                  setOpen(false)
                  filter()
                }}
              >
                {vi ? 'Bộ lọc cá nhân & nhóm' : 'Personal & team filters'}
              </button>
            )}
            <button
              className="btn"
              aria-pressed={dark}
              onClick={() => setDark(document.body.classList.toggle('v40-night'))}
            >
              {dark ? (vi ? 'Giao diện sáng' : 'Light theme') : vi ? 'Giao diện tối' : 'Dark theme'}
            </button>
            <button
              className="btn"
              onClick={() => {
                setOpen(false)
                setTimeout(() => window.print(), 100)
              }}
            >
              {vi ? 'Xuất dữ liệu · PDF' : 'Export · PDF'}
            </button>
            <a className="btn" href="/profile?tab=preferences">
              {vi ? 'Tùy chọn tài khoản' : 'Account preferences'}
            </a>
          </div>
        </WorkspaceDialog>
      )}
    </>
  )
}
export function Panel({
  title,
  children,
  close,
  actions,
}: {
  title: string
  children: ReactNode
  close: () => void
  actions?: ReactNode
}) {
  const { language } = useTranslation()
  return (
    <div id="p-body">
      <div className="x-line">
        <div className="x-actions">{actions}</div>
        <button className="btn small" onClick={close}>
          {language === 'vi' ? 'Thu gọn' : 'Collapse'}
        </button>
      </div>
      <section className="panel x-card">
        <div className="x-head">
          <h2>{title}</h2>
        </div>
        <div className="x-body">{children}</div>
      </section>
    </div>
  )
}

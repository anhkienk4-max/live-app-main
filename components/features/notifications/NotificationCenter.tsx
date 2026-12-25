'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import {isQuiet,quietByUser} from '@/components/v40/taskPreferences'
import { format } from 'date-fns'
import { useRequestSequence } from '@/lib/hooks/useRequestSequence'
import { currentUserService } from '@/lib/services/dataService'
import { notificationService } from '@/lib/services/notificationService'
import { inboxDestination, resolveNotificationDestination } from '@/lib/services/notificationRoutes'
import type { AppNotification } from '@/lib/types/database.types'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import {
  V40IconAlertTriangle,
  V40IconBell,
  V40IconClock,
  V40IconClose,
  V40IconRefresh,
} from '@/components/v40/V40Icons'

export { resolveNotificationDestination }

export function NotificationCenter() {
  const [open, setOpen] = React.useState(false)
  const [unreadCount, setUnreadCount] = React.useState(0)
  const [notifications, setNotifications] = React.useState<AppNotification[]>([])
  const router = useRouter()
  const { currentUser } = useCurrentUser()
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const panelRef = React.useRef<HTMLElement>(null)
  const [pos, setPos] = React.useState<{ top: number; right: number }>({ top: 56, right: 16 })
  const seenIds = React.useRef<Set<string>>(new Set())
  const initialLoadDone = React.useRef(false)

  const { next, isCurrent, invalidate } = useRequestSequence()
  const identity = currentUser ? currentUser.id + ':' + (currentUser.system_permission ?? currentUser.role) : ''
  const loadedIdentityRef = React.useRef('')
  const [loadedIdentity, setLoadedIdentity] = React.useState('')

  const load = React.useCallback(async () => {
    const request = next()
    if (!currentUser) {
      setNotifications([])
      return
    }
    const [items, unread] = await Promise.all([
      notificationService.getForCurrentUser(),
      notificationService.getUnreadCount(),
    ])
    const latestUser = await currentUserService.getCurrent()
    const latestIdentity = latestUser ? latestUser.id + ':' + (latestUser.system_permission ?? latestUser.role) : ''
    if (!isCurrent(request) || latestIdentity !== identity) return
    if (loadedIdentityRef.current !== identity) {
      seenIds.current.clear()
      initialLoadDone.current = false
      loadedIdentityRef.current = identity
    }
    setLoadedIdentity(identity)
    setUnreadCount(unread)
    const groups=new Set<string>()
    const grouped=quietByUser.get(currentUser.id)?.group
    setNotifications(items.filter(item=>{
      if(!grouped||item.related_entity_type!=='shift'||!item.related_entity_id)return true
      if(groups.has(item.related_entity_id))return false
      groups.add(item.related_entity_id);return true
    }).slice(0, 12))
    if (initialLoadDone.current) {
      for (const item of items) {
        if (!item.read_at && !seenIds.current.has(item.id) && (!isQuiet(currentUser.id)||['error','warning'].includes(item.severity))) {
          toast({ title: item.title, description: item.message })
        }
      }
    }
    items.forEach(item => seenIds.current.add(item.id))
    initialLoadDone.current = true
  }, [currentUser, identity, isCurrent, next, toast])

  React.useEffect(() => {
    invalidate()
    let active = true
    let unsubscribeRealtime: (() => void) | null = null
    const refresh = async () => {
      try {
        await load()
      } catch {
        if (active) setNotifications([])
      }
    }
    void refresh()
    if (currentUser) {
      unsubscribeRealtime = notificationService._subscribeRealtime(
        currentUser.id,
        () => {
          void refresh()
          window.dispatchEvent(new CustomEvent('livestream-ops-notifications-changed', { detail: currentUser.id }))
        }
      )
    }
    const unsubscribeMock = notificationService._subscribe(() => void refresh())
    const onReadChanged = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === currentUser?.id) void refresh()
    }
    window.addEventListener('livestream-ops-notification-read-changed', onReadChanged)
    return () => {
      active = false
      unsubscribeRealtime?.()
      unsubscribeMock()
      window.removeEventListener('livestream-ops-notification-read-changed', onReadChanged)
      invalidate()
    }
  }, [currentUser, invalidate, load])

  React.useEffect(() => {
    if (!open) return
    const updatePos = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (rect) setPos({ top: rect.bottom + 8, right: Math.max(12, window.innerWidth - rect.right) })
    }
    updatePos()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    window.addEventListener('resize', updatePos)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
      window.removeEventListener('resize', updatePos)
    }
  }, [open])

  const visibleNotifications = loadedIdentity === identity ? notifications : []
  const visibleUnread = loadedIdentity === identity ? unreadCount : 0

  const handleMarkAllRead = async () => {
    if (!currentUser) return
    await notificationService.markAllRead()
    const nowIso = new Date().toISOString()
    setUnreadCount(0)
    setNotifications(prev => prev.map(n => ({ ...n, read_at: n.read_at || nowIso })))
  }

  const handleOpenItem = async (item: AppNotification) => {
    if (!item.read_at) {
      await notificationService.markRead(item.id).catch(() => undefined)
      const nowIso = new Date().toISOString()
      setUnreadCount(prev => Math.max(0, prev - 1))
      setNotifications(prev => prev.map(n => (n.id === item.id ? { ...n, read_at: nowIso } : n)))
    }
    setOpen(false)
    const destination = inboxDestination(item)
    router.push(destination)
  }

  const iconForSeverity = (severity: AppNotification['severity']) => {
    if (severity === 'warning' || severity === 'error') return <V40IconAlertTriangle style={{ color: '#dc2626' }} />
    return <V40IconClock style={{ color: '#2563eb' }} />
  }

  return (
    <span className="bell-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="btn icon ghost top-alert"
        aria-expanded={open}
        aria-label={visibleUnread > 0 ? `${t('notifications')} · ${visibleUnread}` : t('notifications')}
        title={t('notifications')}
        data-testid="notification-bell"
        onClick={() => setOpen(v => !v)}
      >
        <V40IconBell />
      </button>
      {visibleUnread > 0 && (
        <span className="bell-count" data-testid="notification-unread-count">
          {visibleUnread > 99 ? '99+' : visibleUnread}
        </span>
      )}

      {open && (
        <section
          ref={panelRef}
          role="dialog"
          aria-label={t('notifications')}
          className="v40-pop-panel"
          style={{ top: pos.top, right: pos.right, width: 'min(360px, calc(100vw - 24px))' }}
        >
          <div className="v40-pop-head">
            <b>
              {t('notifications')}
              {visibleUnread > 0 ? ` (${visibleUnread})` : ''}
            </b>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="btn icon ghost small"
                aria-label={language === 'vi' ? 'Làm mới' : 'Refresh'}
                onClick={() => void load()}
              >
                <V40IconRefresh />
              </button>
              <button
                type="button"
                className="btn icon ghost small"
                aria-label={t('close')}
                onClick={() => setOpen(false)}
              >
                <V40IconClose />
              </button>
            </div>
          </div>

          <div className="v40-pop-body">
            {visibleNotifications.length === 0 ? (
              <div className="v40-empty-row">
                {language === 'vi' ? 'Chưa có thông báo mới.' : 'No new notifications.'}
              </div>
            ) : (
              visibleNotifications.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleOpenItem(item)}
                  className="v40-pop-item"
                  style={{
                    alignItems: 'flex-start',
                    background: item.read_at ? 'transparent' : '#eff6ff',
                    borderColor: item.read_at ? 'transparent' : '#dbeafe',
                  }}
                >
                  <span style={{ paddingTop: 2 }}>{iconForSeverity(item.severity)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ display: 'block', fontSize: 13, fontWeight: item.read_at ? 500 : 700 }}>{item.title}</b>
                    {item.message && (
                      <small style={{ display: 'block', color: '#475569', fontSize: 12, marginTop: 2 }}>
                        {item.message}
                      </small>
                    )}
                    <small style={{ display: 'block', color: '#64748b', fontSize: 11, marginTop: 3 }}>
                      {item.created_at ? format(new Date(item.created_at), 'dd/MM HH:mm') : ''}
                    </small>
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="v40-pop-foot">
            {visibleUnread > 0 ? (
              <button type="button" className="btn small ghost" onClick={() => void handleMarkAllRead()}>
                {language === 'vi' ? 'Đánh dấu đã đọc' : 'Mark all read'}
              </button>
            ) : (
              <span style={{ fontSize: 12, color: '#64748b' }}>
                {language === 'vi' ? 'Đã cập nhật' : 'Up to date'}
              </span>
            )}
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setOpen(false)
                router.push('/notifications')
              }}
            >
              {language === 'vi' ? 'Xem tất cả' : 'View all'}
            </button>
          </div>
        </section>
      )}
    </span>
  )
}

'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Radio, ScreenShareOff, ArrowUpRight, AlertCircle } from 'lucide-react'
import type { Shift } from '@/lib/types/database.types'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { Button } from '@/components/ui/button'
import { isMediaLeaseLive, sameMediaLeaseScope, mediaFrameFallbackAllowed, startMediaLeaseMonitor } from '@/lib/media/mediaGrantLifecycle'
import {
  deleteGatewayStream,
  pushGatewayVideoFrame,
  requestPublishSessionHeartbeat,
  requestPublishSessionStart,
  requestPublishSessionStop,
  type PublishSessionGrant,
} from '@/lib/media/liveTabGatewayClient'
import {
  publishWhipSession,
  isWebRtcSupported,
  type WhipPublisherHandle,
} from '@/lib/media/webrtcClient'

export type PersistentCaptureState =
  | 'idle'
  | 'requesting'
  | 'capturing'
  | 'capture-ended'
  | 'permission-denied'
  | 'unsupported'

export type PersistentPublishStatus =
  | 'idle'
  | 'starting'
  | 'publishing'
  | 'local-only'
  | 'duplicate-blocked'
  | 'error'

export type ActiveSharedShiftSummary = Pick<
  Shift,
  'id' | 'title' | 'studio' | 'brand_id' | 'platform_id' | 'status'
>

export interface LiveTabPublisherContextValue {
  remoteMediaDeferred: boolean
  activeShift: ActiveSharedShiftSummary | null
  publisherUserId: string | null
  captureState: PersistentCaptureState
  publishStatus: PersistentPublishStatus
  publishError: string | null
  stream: MediaStream | null
  audioAvailable: boolean
  error: string | null
  setRequesting: (shift: ActiveSharedShiftSummary | null) => void
  setCaptureFailure: (state: PersistentCaptureState, message: string) => void
  attachAndPublishStream: (shift: Shift, stream: MediaStream) => Promise<void>
  stopCapture: (nextState?: PersistentCaptureState) => Promise<void>
  reportShiftStatus: (shiftId: string, status: Shift['status']) => void
}

const LiveTabPublisherContext = React.createContext<LiveTabPublisherContextValue | null>(null)

export function useOptionalLiveTabPublisher(): LiveTabPublisherContextValue | null {
  return React.useContext(LiveTabPublisherContext)
}

export function LiveTabPublisherProvider({ children, remoteMediaDeferred = false }: { children: React.ReactNode; remoteMediaDeferred?: boolean }) {
  const { currentUser } = useCurrentUser()
  const router = useRouter()

  const [activeShift, setActiveShift] = React.useState<ActiveSharedShiftSummary | null>(null)
  const [publisherUserId, setPublisherUserId] = React.useState<string | null>(null)
  const [captureState, setCaptureState] = React.useState<PersistentCaptureState>('idle')
  const [publishStatus, setPublishStatus] = React.useState<PersistentPublishStatus>('idle')
  const [publishError, setPublishError] = React.useState<string | null>(null)
  const [stream, setStream] = React.useState<MediaStream | null>(null)
  const [audioAvailable, setAudioAvailable] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const streamRef = React.useRef<MediaStream | null>(null)
  const publishVideoRef = React.useRef<HTMLVideoElement | null>(null)
  const publishGrantRef = React.useRef<PublishSessionGrant | null>(null)
  const whipPublisherRef = React.useRef<WhipPublisherHandle | null>(null)
  const nativeAttemptRef = React.useRef<AbortController | null>(null)
  const nativeGenerationRef = React.useRef(0)
  const nextNativeAttemptAtRef = React.useRef(0)
  const nativeUnhealthySinceRef = React.useRef<number | null>(null)
  const lastRenewAtRef = React.useRef(0)
  const frameAttemptedRef = React.useRef(false)
  const frameFallbackAllowed = mediaFrameFallbackAllowed(process.env.NODE_ENV, process.env.NEXT_PUBLIC_ALLOW_MEDIA_FRAME_FALLBACK)
  const useNative = isWebRtcSupported() && !(frameFallbackAllowed && process.env.NEXT_PUBLIC_USE_FRAME_FALLBACK === 'true')
  const activeShiftRef = React.useRef<ActiveSharedShiftSummary | null>(null)
  const publisherUserIdRef = React.useRef<string | null>(null)
  const trackEndedCleanupRef = React.useRef<(() => void) | null>(null)
  const stopInFlightRef = React.useRef<Promise<void> | null>(null)

  const currentUserId = currentUser?.id ?? null
  const currentUserActive =
    Boolean(currentUser)
    && currentUser?.status === 'active'
    && (!currentUser?.account_status || currentUser.account_status === 'active')

  const stopCapture = React.useCallback(async (nextState: PersistentCaptureState = 'idle') => {
    if (stopInFlightRef.current) {
      await stopInFlightRef.current
      return
    }
    const runner = (async () => {
      trackEndedCleanupRef.current?.()
      trackEndedCleanupRef.current = null

      nativeGenerationRef.current += 1
      nativeAttemptRef.current?.abort()
      nativeAttemptRef.current = null
      const nativeHandle = whipPublisherRef.current
      whipPublisherRef.current = null
      const activeGrant = publishGrantRef.current
      publishGrantRef.current = null
      const frameAttempted = frameAttemptedRef.current
      frameAttemptedRef.current = false
      const currentStream = streamRef.current
      streamRef.current = null
      setStream(null)
      currentStream?.getTracks().forEach(track => {
        try {
          track.stop()
        } catch {
          // Ignore track stop failures on already-ended streams.
        }
      })

      const actorForStop = publisherUserIdRef.current ?? currentUserId
      setAudioAvailable(false)
      setCaptureState(nextState)
      setPublishStatus('idle')
      setPublishError(null)
      if (nextState === 'idle') {
        activeShiftRef.current = null
        publisherUserIdRef.current = null
        setActiveShift(null)
        setPublisherUserId(null)
      }
      await Promise.all([
        nativeHandle?.stop().catch(() => undefined),
        activeGrant && frameAttempted ? deleteGatewayStream(activeGrant) : undefined,
        activeGrant ? requestPublishSessionStop({
          shiftId: activeGrant.shiftId,
          sessionId: activeGrant.sessionId,
          actorId: actorForStop,
        }) : undefined,
      ])
    })()
    stopInFlightRef.current = runner
    try {
      await runner
    } finally {
      stopInFlightRef.current = null
    }
  }, [currentUserId])

  // Logout, identity change, or deactivation automatically revokes active tab sharing.
  React.useEffect(() => {
    const lockedUserId = publisherUserIdRef.current
    if (!lockedUserId) return
    if (!currentUserActive || currentUserId !== lockedUserId) {
      void stopCapture('idle')
    }
  }, [currentUserActive, currentUserId, stopCapture])

  // Clean up on full app shell unmount and browser tab close/reload (L12).
  React.useEffect(() => {
    const teardownOnUnload = () => {
      trackEndedCleanupRef.current?.()
      trackEndedCleanupRef.current = null
      nativeGenerationRef.current += 1
      nativeAttemptRef.current?.abort()
      nativeAttemptRef.current = null
      if (whipPublisherRef.current) {
        void whipPublisherRef.current.stop().catch(() => undefined)
        whipPublisherRef.current = null
      }
      streamRef.current?.getTracks().forEach(track => {
        try { track.stop() } catch { /* ignore already stopped tracks */ }
      })
      const grant = publishGrantRef.current
      if (grant) {
        if (frameAttemptedRef.current) void deleteGatewayStream(grant)
        void requestPublishSessionStop({
          shiftId: grant.shiftId,
          sessionId: grant.sessionId,
          actorId: publisherUserIdRef.current,
          keepalive: true,
        })
      }
      publishGrantRef.current = null
      streamRef.current = null
    }
    window.addEventListener('pagehide', teardownOnUnload)
    return () => {
      window.removeEventListener('pagehide', teardownOnUnload)
      teardownOnUnload()
    }
  }, [])

  const connectNative = React.useCallback(async (grant: PublishSessionGrant, source: MediaStream) => {
    if (!useNative || nativeAttemptRef.current || !isMediaLeaseLive(grant) || streamRef.current !== source
      || publishGrantRef.current !== grant || !grant.whipUrl) return
    const attempt = new AbortController()
    nativeAttemptRef.current = attempt
    const generation = ++nativeGenerationRef.current
    const matches = () => nativeGenerationRef.current === generation && !attempt.signal.aborted
      && streamRef.current === source && publishGrantRef.current !== null
      && sameMediaLeaseScope(grant, publishGrantRef.current) && isMediaLeaseLive(publishGrantRef.current)
    const previous = whipPublisherRef.current
    whipPublisherRef.current = null
    nativeUnhealthySinceRef.current = null
    setPublishStatus('starting')
    try {
      await previous?.stop().catch(() => undefined)
      if (!matches()) return
      const handle = await publishWhipSession({
        stream: source, whipUrl: grant.whipUrl, token: grant.token, iceServers: grant.iceServers, signal: attempt.signal,
        onConnectionStateChange: state => {
          if (!matches()) return
          if (state === 'connected') {
            nativeUnhealthySinceRef.current = null
            setPublishStatus('publishing')
            setPublishError(null)
          } else {
            nativeUnhealthySinceRef.current ??= Date.now()
            setPublishStatus('starting')
          }
        },
      })
      if (!matches()) { void handle.stop().catch(() => undefined); return }
      whipPublisherRef.current = handle
      nativeUnhealthySinceRef.current = handle.connectionState === 'connected' ? null : Date.now()
      setPublishStatus(handle.connectionState === 'connected' ? 'publishing' : 'starting')
      if (typeof window !== 'undefined') {
        ;(window as unknown as { __adaPublisherPc?: RTCPeerConnection }).__adaPublisherPc = handle.pc
      }
    } catch (cause) {
      if (!matches()) return
      const code = cause instanceof Error ? cause.message : ''
      if (code === 'DUPLICATE_ACTIVE_PUBLISHER' || code === 'MEDIA_PERMISSION_DENIED') {
        void stopCapture('idle')
        return
      }
      setPublishStatus('starting')
      setPublishError('Kết nối phát từ xa chưa sẵn sàng. Đang kiểm tra lại phiên.')
    } finally {
      if (nativeAttemptRef.current === attempt) {
        nativeAttemptRef.current = null
        nextNativeAttemptAtRef.current = Date.now() + 5_000
      }
    }
  }, [stopCapture, useNative])

  // Background offscreen video -> frame publisher loop. Runs independently of /live route or active modal!
  React.useEffect(() => {
    if (remoteMediaDeferred) return
    if (captureState !== 'capturing' || !stream) return
    let cancelled = false
    let sending = false
    let seq = 0
    const frameController = new AbortController()

    const video = publishVideoRef.current ?? document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    void video.play().catch(() => undefined)

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')

    const frameTimer = window.setInterval(async () => {
      if (cancelled || sending || !frameFallbackAllowed || useNative) return
      const grant = publishGrantRef.current
      if (!grant || !isMediaLeaseLive(grant) || !ctx || video.videoWidth <= 0 || video.videoHeight <= 0) return

      // When actual WebRTC WHIP connection is active, native RTP/UDP delivers frames & audio
      if (whipPublisherRef.current && whipPublisherRef.current.connectionState === 'connected') {
        return
      }

      const maxWidth = 480
      const scale = Math.min(1, maxWidth / video.videoWidth)
      const width = Math.max(160, Math.round(video.videoWidth * scale))
      const height = Math.max(90, Math.round(video.videoHeight * scale))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      ctx.drawImage(video, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72)

      sending = true
      try {
        seq += 1
        frameAttemptedRef.current = true
        const result = await pushGatewayVideoFrame({
          grant,
          seq,
          width,
          height,
          dataUrl,
          signal: frameController.signal,
        })
        if (!cancelled && publishGrantRef.current && sameMediaLeaseScope(grant, publishGrantRef.current)
          && isMediaLeaseLive(publishGrantRef.current) && result.ok) {
          setPublishStatus('publishing')
          setPublishError(null)
        }
        if (!cancelled && publishGrantRef.current && sameMediaLeaseScope(grant, publishGrantRef.current) && !result.ok) {
          if (result.status === 409) {
            setPublishStatus('duplicate-blocked')
            setPublishError('Đã có tài khoản khác đang phát cho ca này.')
            await stopCapture('idle')
          } else if (result.status === 401 || result.status === 403) {
            setPublishStatus('error')
            setPublishError('Phiên phát không còn hiệu lực. Hãy thử chia sẻ lại.')
            await stopCapture('idle')
          } else {
            setPublishStatus('starting')
          }
        }
      } catch {
        if (!cancelled && publishGrantRef.current && sameMediaLeaseScope(grant, publishGrantRef.current)) setPublishStatus('starting')
      } finally {
        sending = false
      }
    }, 100)

    const stopMonitor = startMediaLeaseMonitor({
      read: () => cancelled ? null : publishGrantRef.current,
      expired: () => { void stopCapture('idle') },
      failed: () => { void stopCapture('idle') },
      setInterval: (callback, ms) => window.setInterval(callback, ms),
      clearInterval: id => window.clearInterval(id),
      maintain: async currentGrant => {
        const now = Date.now()
        const state = whipPublisherRef.current?.connectionState
        if (state === 'connected') nativeUnhealthySinceRef.current = null
        else if (state) nativeUnhealthySinceRef.current ??= now
        const reconnect = useNative && !nativeAttemptRef.current && now >= nextNativeAttemptAtRef.current
          && (!state || state === 'failed' || state === 'closed'
            || (nativeUnhealthySinceRef.current !== null && now - nativeUnhealthySinceRef.current >= 5_000))
        if (!reconnect && now - lastRenewAtRef.current < 35_000) return
        const refreshed = await requestPublishSessionHeartbeat({
          shiftId: currentGrant.shiftId, sessionId: currentGrant.sessionId,
          actorId: publisherUserIdRef.current,
        })
        if (cancelled || streamRef.current !== stream || publishGrantRef.current !== currentGrant) return
        if (!isMediaLeaseLive(currentGrant) || !isMediaLeaseLive(refreshed)
          || !sameMediaLeaseScope(currentGrant, refreshed)) throw new Error('MEDIA_PUBLISH_LEASE_INVALID')
        publishGrantRef.current = refreshed
        lastRenewAtRef.current = Date.now()
        if (reconnect) await connectNative(refreshed, stream)
      },
    })

    return () => {
      cancelled = true
      frameController.abort()
      window.clearInterval(frameTimer)
      stopMonitor()
      video.pause()
      video.srcObject = null
    }
  }, [captureState, connectNative, frameFallbackAllowed, remoteMediaDeferred, stopCapture, stream, useNative])

  const setRequesting = React.useCallback((shift: ActiveSharedShiftSummary | null) => {
    setError(null)
    setPublishError(null)
    setCaptureState('requesting')
    if (shift) {
      activeShiftRef.current = shift
      setActiveShift(shift)
    }
  }, [])

  const setCaptureFailure = React.useCallback((state: PersistentCaptureState, message: string) => {
    setError(message)
    setCaptureState(state)
    if (!streamRef.current) {
      activeShiftRef.current = null
      publisherUserIdRef.current = null
      setActiveShift(null)
      setPublisherUserId(null)
    }
  }, [])

  const attachAndPublishStream = React.useCallback(async (shift: Shift, incomingStream: MediaStream) => {
    const videoTrack = incomingStream.getVideoTracks()[0]
    if (!videoTrack) {
      incomingStream.getTracks().forEach(track => track.stop())
      setCaptureFailure('unsupported', 'Không tìm thấy luồng hình ảnh từ tab được chọn.')
      return
    }

    if (stopInFlightRef.current) await stopInFlightRef.current
    if (streamRef.current && streamRef.current !== incomingStream) {
      await stopCapture('idle')
    }

    const summary: ActiveSharedShiftSummary = {
      id: shift.id,
      title: shift.title || shift.date,
      studio: shift.studio,
      brand_id: shift.brand_id,
      platform_id: shift.platform_id,
      status: shift.status,
    }

    streamRef.current = incomingStream
    activeShiftRef.current = summary
    publisherUserIdRef.current = currentUserId
    setActiveShift(summary)
    setPublisherUserId(currentUserId)
    setStream(incomingStream)
    setAudioAvailable(incomingStream.getAudioTracks().length > 0)
    setError(null)
    setCaptureState('capturing')

    const handleEnded = () => {
      setError('Chia sẻ tab đã dừng từ trình duyệt hoặc tab nguồn đã đóng.')
      void stopCapture('capture-ended')
    }
    videoTrack.addEventListener('ended', handleEnded, { once: true })
    trackEndedCleanupRef.current = () => videoTrack.removeEventListener('ended', handleEnded)

    // Retain local preview and normal track cleanup without requesting a remote session.
    if (remoteMediaDeferred) {
      setPublishStatus('local-only')
      setPublishError(null)
      return
    }
    setPublishStatus('starting')
    setPublishError(null)
    try {
      const grant = await requestPublishSessionStart({
        shiftId: shift.id,
        actorId: currentUserId,
      })
      if (streamRef.current !== incomingStream) {
        await requestPublishSessionStop({ shiftId: shift.id, sessionId: grant.sessionId, actorId: currentUserId })
        return
      }
      if (!isMediaLeaseLive(grant) || grant.shiftId !== shift.id) {
        await requestPublishSessionStop({ shiftId: shift.id, sessionId: grant.sessionId, actorId: currentUserId })
        throw new Error('MEDIA_PUBLISH_LEASE_INVALID')
      }
      publishGrantRef.current = grant
      lastRenewAtRef.current = Date.now()
      nextNativeAttemptAtRef.current = 0
      nativeUnhealthySinceRef.current = null
      if (useNative) await connectNative(grant, incomingStream)
      else if (!frameFallbackAllowed) setPublishStatus('local-only')

    } catch (cause) {
      if (streamRef.current !== incomingStream) return
      const code = cause instanceof Error ? cause.message : 'MEDIA_PUBLISH_UNAVAILABLE'
      if (code === 'DUPLICATE_ACTIVE_PUBLISHER') {
        setPublishStatus('duplicate-blocked')
        setPublishError('Ca này đang có người khác chia sẻ tab trực tiếp. Không thể phát trùng đồng thời.')
        await stopCapture('idle')
      } else if (code === 'MEDIA_PERMISSION_DENIED') {
        setPublishStatus('error')
        setPublishError('Tài khoản hiện tại không có quyền phát luồng cho ca này.')
        await stopCapture('idle')
      } else {
        // Keep local preview available if gateway backend is unconfigured in standalone UI tests.
        setPublishStatus('local-only')
        setPublishError('Chế độ xem cục bộ (chưa bật máy chủ phát đa tài khoản).')
      }
    }
  }, [connectNative, currentUserId, frameFallbackAllowed, remoteMediaDeferred, setCaptureFailure, stopCapture, useNative])

  const reportShiftStatus = React.useCallback((shiftId: string, status: Shift['status']) => {
    if (
      activeShiftRef.current?.id === shiftId
      && (status === 'completed' || status === 'cancelled')
    ) {
      setError('Ca livestream đã kết thúc hoặc bị huỷ, hệ thống tự động dừng chia sẻ.')
      void stopCapture('idle')
    }
  }, [stopCapture])

  const returnToSharedShift = () => {
    if (!activeShift) return
    window.dispatchEvent(new CustomEvent('ada:select-live-shift', { detail: { shiftId: activeShift.id } }))
    router.push(`/live?shift=${encodeURIComponent(activeShift.id)}`)
  }

  const value: LiveTabPublisherContextValue = {
    remoteMediaDeferred,
    activeShift,
    publisherUserId,
    captureState,
    publishStatus,
    publishError,
    stream,
    audioAvailable,
    error,
    setRequesting,
    setCaptureFailure,
    attachAndPublishStream,
    stopCapture,
    reportShiftStatus,
  }

  return (
    <LiveTabPublisherContext.Provider value={value}>
      <video
        ref={publishVideoRef}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        className="pointer-events-none fixed -left-px -top-px h-px w-px opacity-0"
      />
      {activeShift && (captureState === 'capturing' || captureState === 'capture-ended') && (
        <div
          role="status"
          aria-live="polite"
          data-testid="persistent-live-sharing-banner"
          className={`flex w-full min-w-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs ${
            captureState === 'capturing'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {captureState === 'capturing' ? (
              <Radio className="h-3.5 w-3.5 shrink-0 animate-pulse text-emerald-600" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            )}
            <span className="truncate font-semibold">
              {captureState === 'capturing' ? 'Đang chia sẻ tab LIVE:' : 'Chia sẻ tab đã kết thúc:'}{' '}
              {activeShift.title}
            </span>
            {activeShift.studio && (
              <span className="rounded bg-white/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                {activeShift.studio}
              </span>
            )}
            {captureState === 'capturing' && publishStatus === 'publishing' && (
              <span
                data-testid="persistent-live-publish-badge"
                className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white"
              >
                Đang phát đa tài khoản
              </span>
            )}
            {captureState === 'capturing' && publishStatus === 'local-only' && (
              <span className="rounded-full bg-slate-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                Xem cục bộ
              </span>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={returnToSharedShift}
              data-testid="return-to-shared-shift"
              className="h-7 bg-white px-2.5 text-xs"
            >
              <ArrowUpRight className="mr-1 h-3.5 w-3.5" />
              Quay lại ca đang phát
            </Button>
            {captureState === 'capturing' && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void stopCapture('idle')}
                data-testid="global-stop-tab-capture"
                className="h-7 border-red-200 bg-white px-2.5 text-xs text-red-700 hover:bg-red-50"
              >
                <ScreenShareOff className="mr-1 h-3.5 w-3.5" />
                Dừng chia sẻ
              </Button>
            )}
          </div>
        </div>
      )}
      {children}
    </LiveTabPublisherContext.Provider>
  )
}

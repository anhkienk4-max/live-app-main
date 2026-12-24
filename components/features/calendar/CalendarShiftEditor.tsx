'use client'

import * as React from 'react'
import { settingsService, shiftService } from '@/lib/services/dataService'
import {
  Shift,
  Brand,
  Platform,
  Campaign,
  User,
  ShiftStatus,
  ShiftRegistration,
  PlannedStaffingSegmentDraft,
  AgencyCode,
  SupplementalShiftFields,
} from '@/lib/types/database.types'
import {
  DEFAULT_SHIFT_STAFFING,
  DEFAULT_BUSINESS_TIMEZONE,
  type ShiftConflict,
  ShiftTemplate,
  RecurrenceRule,
  detectConflicts,
  generateRecurringShifts,
  formatDuration,
  normalizeCapacity,
  resolveShiftDateTime,
  validateStaffingSegments,
} from '@/lib/utils/shiftUtils'
import { useToast } from '@/components/ui/toast'
import { useTranslation } from '@/lib/i18n'
import { getAuthMode } from '@/lib/auth/authMode'
import { verifyLiveStreamLink } from '@/lib/utils/liveStreamLink'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import { CalendarShiftStaffing } from './CalendarShiftDisplay'
import { createRecurringShiftBatch } from '../shifts/ShiftFormDialog'
import styles from './calendarStyles'

interface CalendarShiftEditorProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  shift: Shift | null
  duplicateFrom: Shift | null
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
  registrations: ShiftRegistration[]
  templates: ShiftTemplate[]
  onSuccess: (savedShift?: Shift) => void | Promise<void>
}

interface ShiftFormState {
  execution_source: '' | 'internal' | 'agency'
  agency_code: AgencyCode | ''
  external_code: string
  timezone: string
  title: string
  date: string
  start_time: string
  end_time: string
  brand_id: string
  platform_id: string
  campaign_id: string
  studio: string
  host_id: string
  support_id: string
  technical_id: string
  required_host_count: number
  required_support_count: number
  required_technical_count: number
  registration_locked: boolean
  allow_multi_role: boolean
  status: ShiftStatus
  live_link: string
  product_notes: string
  supplemental_fields?: SupplementalShiftFields
}

type ShiftDraft = Omit<Shift, 'id' | 'created_at' | 'updated_at'>

function addHourToTime(timeStr: string): string {
  const parts = timeStr.split(':').map(Number)
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return '12:00'
  const nextH = (parts[0] + 1) % 24
  return `${String(nextH).padStart(2, '0')}:${String(parts[1]).padStart(2, '0')}`
}

export function CalendarShiftEditor({
  open,
  onOpenChange,
  shift,
  duplicateFrom,
  brands,
  platforms,
  campaigns,
  users,
  registrations = [],
  templates,
  onSuccess
}: CalendarShiftEditorProps) {
  const [loading, setLoading] = React.useState(false)
  const [step, setStep] = React.useState(0)
  const [dirty, setDirty] = React.useState(false)
  const [discard, setDiscard] = React.useState(false)
  const [operationalDefaultsReady, setOperationalDefaultsReady] = React.useState(() => getAuthMode() !== 'supabase')
  const [showRecurring, setShowRecurring] = React.useState(false)
  const [conflicts, setConflicts] = React.useState<ShiftConflict[]>([])
  const [previewShifts, setPreviewShifts] = React.useState<ShiftDraft[]>([])
  const [segments, setSegments] = React.useState<PlannedStaffingSegmentDraft[]>([])
  const [segmentsChanged, setSegmentsChanged] = React.useState(false)
  const [segmentErrors, setSegmentErrors] = React.useState<Record<number, string>>({})
  const countInputsTouched = React.useRef(false)

  const [formData, setFormData] = React.useState<ShiftFormState>({
    execution_source: '',
    agency_code: '',
    external_code: '',
    timezone: DEFAULT_BUSINESS_TIMEZONE,
    title: '',
    date: '',
    start_time: '',
    end_time: '',
    brand_id: '',
    platform_id: '',
    campaign_id: '',
    studio: '',
    host_id: '',
    support_id: '',
    technical_id: '',
    required_host_count: DEFAULT_SHIFT_STAFFING.required_host_count,
    required_support_count: DEFAULT_SHIFT_STAFFING.required_support_count,
    required_technical_count: DEFAULT_SHIFT_STAFFING.required_technical_count,
    registration_locked: false,
    allow_multi_role: false,
    status: 'scheduled',
    live_link: '',
    product_notes: ''
  })

  const [recurrenceRule, setRecurrenceRule] = React.useState<RecurrenceRule>({
    frequency: 'none',
    interval: 1,
    daysOfWeek: [],
    endType: 'count',
    endCount: 5
  })

  const { toast } = useToast()
  const { t, language } = useTranslation()
  const [studioCatalogNames, setStudioCatalogNames] = React.useState<string[]>([])

  React.useEffect(() => {
    if (!open || getAuthMode() !== 'supabase') return
    let active = true
    fetch('/api/studio', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !json?.ok || !Array.isArray(json.data?.rooms)) return
        setStudioCatalogNames(
          json.data.rooms
            .filter((rm: { ready?: boolean; name?: string }) => rm.ready !== false && typeof rm.name === 'string')
            .map((rm: { name: string }) => rm.name),
        )
      })
      .catch(() => { /* Optional studio autocomplete stays non-blocking. */ })
    return () => { active = false }
  }, [open])

  React.useEffect(() => {
    let active = true
    const frame = requestAnimationFrame(() => {
      const usesAuthoritativeDefaults = open && !shift && !duplicateFrom && getAuthMode() === 'supabase'
      if (shift) {
        setSegmentsChanged(false)
        const rawCode = shift.supplemental_fields?.external_code?.value ?? shift.supplemental_fields?.['Mã ca']?.value ?? ''
        setFormData({
          execution_source: shift.execution_source ?? '',
          agency_code: shift.agency_code ?? '',
          external_code: String(rawCode || ''),
          timezone: shift.timezone ?? DEFAULT_BUSINESS_TIMEZONE,
          title: shift.title || '',
          date: shift.date,
          start_time: shift.start_time,
          end_time: shift.end_time,
          brand_id: shift.brand_id,
          platform_id: shift.platform_id,
          campaign_id: shift.campaign_id || '',
          studio: shift.studio || '',
          host_id: shift.host_id || '',
          support_id: shift.support_id || '',
          technical_id: shift.technical_id || '',
          required_host_count: normalizeCapacity(shift.required_host_count) ?? DEFAULT_SHIFT_STAFFING.required_host_count,
          required_support_count: normalizeCapacity(shift.required_support_count) ?? DEFAULT_SHIFT_STAFFING.required_support_count,
          required_technical_count: normalizeCapacity(shift.required_technical_count) ?? DEFAULT_SHIFT_STAFFING.required_technical_count,
          registration_locked: shift.registration_locked ?? false,
          allow_multi_role: shift.allow_multi_role ?? false,
          status: shift.status,
          live_link: shift.live_link || '',
          product_notes: shift.product_notes || '',
          supplemental_fields: shift.supplemental_fields,
        })
        setSegments(shift.staffing_segments ? JSON.parse(JSON.stringify(shift.staffing_segments)) : [])
      } else if (duplicateFrom) {
        setSegmentsChanged(false)
        setFormData({
          execution_source: duplicateFrom.execution_source ?? '',
          agency_code: duplicateFrom.agency_code ?? '',
          external_code: '',
          timezone: duplicateFrom.timezone ?? DEFAULT_BUSINESS_TIMEZONE,
          title: duplicateFrom.title || '',
          date: '',
          start_time: duplicateFrom.start_time,
          end_time: duplicateFrom.end_time,
          brand_id: duplicateFrom.brand_id,
          platform_id: duplicateFrom.platform_id,
          campaign_id: duplicateFrom.campaign_id || '',
          studio: duplicateFrom.studio || '',
          host_id: duplicateFrom.host_id || '',
          support_id: duplicateFrom.support_id || '',
          technical_id: duplicateFrom.technical_id || '',
          required_host_count: normalizeCapacity(duplicateFrom.required_host_count) ?? DEFAULT_SHIFT_STAFFING.required_host_count,
          required_support_count: normalizeCapacity(duplicateFrom.required_support_count) ?? DEFAULT_SHIFT_STAFFING.required_support_count,
          required_technical_count: normalizeCapacity(duplicateFrom.required_technical_count) ?? DEFAULT_SHIFT_STAFFING.required_technical_count,
          registration_locked: false,
          allow_multi_role: duplicateFrom.allow_multi_role ?? false,
          status: 'scheduled',
          live_link: '',
          product_notes: duplicateFrom.product_notes || '',
          supplemental_fields: duplicateFrom.supplemental_fields,
        })
        setSegments(duplicateFrom.staffing_segments ? JSON.parse(JSON.stringify(duplicateFrom.staffing_segments)) : [])
      } else {
        setSegmentsChanged(false)
        countInputsTouched.current = false
        setFormData({
          execution_source: '',
          agency_code: '',
          external_code: '',
          timezone: DEFAULT_BUSINESS_TIMEZONE,
          title: '',
          date: '',
          start_time: '09:00',
          end_time: '13:00',
          brand_id: '',
          platform_id: '',
          campaign_id: '',
          studio: '',
          host_id: '',
          support_id: '',
          technical_id: '',
          ...DEFAULT_SHIFT_STAFFING,
          registration_locked: false,
          allow_multi_role: false,
          status: 'scheduled',
          live_link: '',
          product_notes: ''
        })
        setSegments([])
        if (usesAuthoritativeDefaults) {
          void settingsService.getOperational().then(settings => {
            if (!active) return
            setOperationalDefaultsReady(true)
            if (countInputsTouched.current) return
            setFormData(current => ({
              ...current,
              required_host_count: settings.default_host_count,
              required_support_count: settings.default_support_count,
              required_technical_count: settings.default_technical_count,
            }))
          }).catch(() => {
            if (active) {
              toast({ title: 'Error', description: 'Failed to load operational settings', variant: 'destructive' })
            }
          })
        }
      }
      setStep(0)
      setDirty(false)
      setShowRecurring(false)
      setConflicts([])
      setPreviewShifts([])
      setSegmentErrors({})
    })
    return () => {
      active = false
      cancelAnimationFrame(frame)
    }
  }, [shift, duplicateFrom, open, toast])

  const checkConflicts = React.useCallback(async () => {
    if (!formData.date || !formData.start_time || !formData.end_time) return
    const allShifts = await shiftService.getAll()
    const { external_code, ...rest } = formData
    void external_code
    const detected = detectConflicts(
      {
        ...rest,
        execution_source: rest.execution_source || undefined,
        agency_code: rest.agency_code || undefined,
      },
      allShifts,
      shift?.id,
    )
    setConflicts(detected)
  }, [formData, shift])

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => { void checkConflicts() })
    return () => cancelAnimationFrame(frame)
  }, [formData.date, formData.start_time, formData.end_time, formData.host_id, formData.support_id, formData.technical_id, checkConflicts])

  const applyTemplate = (templateId: string) => {
    const template = templates.find(t => t.id === templateId)
    if (template) {
      setFormData(prev => ({
        ...prev,
        brand_id: template.brand_id,
        platform_id: template.platform_id,
        campaign_id: template.campaign_id || '',
        studio: template.studio || '',
        host_id: template.host_id || '',
        support_id: template.support_id || '',
        technical_id: template.technical_id || '',
        start_time: template.start_time,
        end_time: template.end_time,
        product_notes: template.product_notes || ''
      }))
      toast({ title: 'Template Applied', description: template.name, variant: 'success' })
    }
  }

  const generatePreview = React.useCallback(() => {
    if (recurrenceRule.frequency === 'none') return
    const { external_code, ...rest } = formData
    void external_code
    const baseShift = {
      ...rest,
      execution_source: rest.execution_source || undefined,
      agency_code: rest.agency_code || undefined,
    }
    const generated = generateRecurringShifts(baseShift, recurrenceRule)
    setPreviewShifts(generated.slice(0, 10))
  }, [formData, recurrenceRule])

  React.useEffect(() => {
    if (!showRecurring) return
    const frame = requestAnimationFrame(generatePreview)
    return () => cancelAnimationFrame(frame)
  }, [generatePreview, showRecurring])

  const handleAddSegment = () => {
    setDirty(true)
    setSegmentsChanged(true)
    setSegments(prev => {
      const nextIndex = (prev.length > 0 ? Math.max(...prev.map(s => s.segment_index)) : 0) + 1
      let startTime = formData.start_time || '10:00'
      let endTime = formData.end_time || '11:00'
      if (prev.length > 0) {
        const last = prev[prev.length - 1]
        startTime = last.end_time
        endTime = formData.end_time && formData.end_time > startTime ? formData.end_time : addHourToTime(startTime)
      }
      const newSeg: PlannedStaffingSegmentDraft = {
        segment_index: nextIndex,
        start_time: startTime,
        end_time: endTime,
        required_host_count: 1,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: [],
        planned_support_names: [],
        planned_technical_names: [],
      }
      return [...prev, newSeg]
    })
  }

  const handleUpdateSegment = (segmentIndex: number, patch: Partial<PlannedStaffingSegmentDraft>) => {
    setDirty(true)
    setSegmentsChanged(true)
    setSegments(prev => prev.map(s => s.segment_index === segmentIndex ? { ...s, ...patch } : s))
    setSegmentErrors(prev => {
      const next = { ...prev }
      delete next[segmentIndex]
      return next
    })
  }

  const handleRemoveSegment = (segmentIndex: number) => {
    setDirty(true)
    setSegmentsChanged(true)
    setSegments(prev => prev.filter(s => s.segment_index !== segmentIndex))
    setSegmentErrors(prev => {
      const next = { ...prev }
      delete next[segmentIndex]
      return next
    })
  }

  const handleSyncCapacityFromSegments = () => {
    if (segments.length === 0) return
    const maxHost = Math.max(1, ...segments.map(s => s.required_host_count))
    const maxSupport = Math.max(1, ...segments.map(s => s.required_support_count))
    const maxTech = Math.max(0, ...segments.map(s => s.required_technical_count))
    setDirty(true)
    setFormData(prev => ({
      ...prev,
      required_host_count: maxHost,
      required_support_count: maxSupport,
      required_technical_count: maxTech,
    }))
    toast({
      title: 'Đồng bộ định biên thành công',
      description: `Định biên ca chính đã được cập nhật: H ${maxHost} / S ${maxSupport} / T ${maxTech}`,
      variant: 'success',
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    if (!shift && !formData.execution_source) {
      toast({ title: 'Execution source required', description: 'Select Internal or Agency before creating this shift.', variant: 'destructive' })
      return
    }
    if (!shift && !duplicateFrom && !operationalDefaultsReady) {
      toast({ title: 'Error', description: 'Operational settings are not ready.', variant: 'destructive' })
      return
    }
    const resolvedDateTime = resolveShiftDateTime(formData.date, formData.start_time, formData.end_time, formData.timezone)
    if (!resolvedDateTime?.valid) {
      toast({ title: 'Invalid shift time', description: resolvedDateTime?.error || 'Enter a valid date and time.', variant: 'destructive' })
      return
    }

    if (formData.live_link.trim() && !verifyLiveStreamLink(formData.live_link.trim())) {
      toast({ title: 'Link livestream không hợp lệ', description: 'Dán đường dẫn HTTPS chính thức của TikTok hoặc Shopee.', variant: 'destructive' })
      return
    }

    // Validate segments if defined
    if (segments.length > 0) {
      const segmentValidation = validateStaffingSegments(
        formData.date,
        formData.start_time,
        formData.end_time,
        formData.timezone,
        segments,
      )
      if (!segmentValidation.valid) {
        setSegmentErrors(segmentValidation.errors)
        toast({
          title: 'Lỗi khung giờ (Segments)',
          description: segmentValidation.generalErrors[0] || Object.values(segmentValidation.errors)[0] || 'Vui lòng kiểm tra lại thời gian các khung giờ.',
          variant: 'destructive',
        })
        return
      }
    }

    if (conflicts.length > 0 && !confirm('Conflicts detected. Continue anyway?')) {
      return
    }

    setLoading(true)

    try {
      const cleanNames = (names: string[]) => names.map(name => name.trim()).filter(Boolean)
      const segmentsForSave = segments.map(part => ({
        ...part,
        planned_host_names: cleanNames(part.planned_host_names),
        planned_support_names: cleanNames(part.planned_support_names),
        planned_technical_names: cleanNames(part.planned_technical_names),
      }))
      const supplementalFields: SupplementalShiftFields = {
        ...(formData.supplemental_fields || {}),
        ...(formData.external_code.trim() ? {
          external_code: {
            label: 'Mã ca',
            type: 'text',
            value: formData.external_code.trim(),
          },
        } : {}),
      }

      if (showRecurring && recurrenceRule.frequency !== 'none') {
        // Recurring shifts require separate actual broadcast URLs per occurrence.
        const baseShift: ShiftDraft = {
          ...formData,
          supplemental_fields: supplementalFields,
          live_link: '',
          execution_source: formData.execution_source || undefined,
          agency_code: formData.agency_code || undefined,
          staffing_segments: segments.length > 0 ? segmentsForSave : undefined,
        }
        const generated = generateRecurringShifts(baseShift, recurrenceRule)
        const { successCount, errors } = await createRecurringShiftBatch(generated)
        if (successCount === generated.length) {
          toast({ title: 'Success', description: `Created ${successCount} recurring shifts`, variant: 'success' })
        } else if (successCount > 0) {
          toast({
            title: 'Partial success',
            description: `Created ${successCount} of ${generated.length} recurring shifts. ${errors.length} failed (${errors[0] ?? ''}).`,
            variant: 'destructive'
          })
        } else {
          const firstErr = errors[0] || ''
          const overlapMsg = firstErr.includes('STUDIO_ROOM_SHIFT_OVERLAP') || firstErr.includes('STUDIO_BOOKING_OVERLAP')
            ? 'Phòng Studio đã có ca/booking trùng giờ.'
            : firstErr || 'Failed to create recurring shifts.'
          toast({ title: 'Failed', description: overlapMsg, variant: 'destructive' })
          if (firstErr) {
            setLoading(false)
            return
          }
        }
        await onSuccess()
      } else if (shift) {
        const updatedShift = await shiftService.update(shift.id, {
          ...formData,
          supplemental_fields: supplementalFields,
          live_link: formData.live_link.trim(),
          execution_source: formData.execution_source || undefined,
          agency_code: formData.agency_code || undefined,
          version: shift.version,
          staffing_segments: segmentsChanged ? segmentsForSave : undefined,
        })
        if (!updatedShift) throw new Error('Shift was not found.')
        toast({ title: 'Success', description: 'Shift updated', variant: 'success' })
        await onSuccess(updatedShift)
      } else {
        const createdShift = await shiftService.create({
          ...formData,
          supplemental_fields: supplementalFields,
          live_link: formData.live_link.trim(),
          execution_source: formData.execution_source || undefined,
          agency_code: formData.agency_code || undefined,
          staffing_segments: segments.length > 0 ? segmentsForSave : undefined,
        })
        if (!createdShift) throw new Error('Shift creation returned no persisted shift.')
        toast({ title: 'Success', description: 'Shift created', variant: 'success' })
        await onSuccess(createdShift)
      }
      onOpenChange(false)
    } catch(error) {
      const msg = error instanceof Error ? error.message : ''
      const friendlyError = msg.includes('STALE_WRITE')
        ? 'Ca đã được người khác cập nhật. Tải lại ca trước khi lưu; thay đổi của bạn chưa được ghi.'
        : msg.includes('STUDIO_ROOM_SHIFT_OVERLAP')
          ? 'Phòng Studio này đã có ca khác trùng giờ trên máy chủ. Hãy đổi phòng hoặc khung giờ.'
          : msg.includes('STUDIO_BOOKING_OVERLAP')
            ? 'Phòng Studio đang có lịch đặt chỗ hoặc khóa/bảo trì trùng giờ này.'
            : msg.includes('STUDIO_ROOM_NOT_READY')
              ? 'Phòng Studio đang tạm ngưng sử dụng.'
              : msg.includes('STUDIO_ROOM_BRAND_MISMATCH')
                ? 'Phòng Studio được gắn cho thương hiệu khác.'
                : 'Không thể lưu ca. Thay đổi của bạn chưa được ghi.'
      toast({ title: t('error'), description: friendlyError, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  const resolvedDateTime = resolveShiftDateTime(formData.date, formData.start_time, formData.end_time, formData.timezone)
  const duration = resolvedDateTime?.durationMinutes ?? 0

  const updateFormData: typeof setFormData = next => { setDirty(true); setFormData(next) }
  const updateRecurrence: typeof setRecurrenceRule = next => { setDirty(true); setRecurrenceRule(next) }
  const currentShiftRegistrations = shift && Array.isArray(registrations) ? registrations.filter(registration => registration.shift_id === shift.id) : []

  // Component for rendering Staffing Segments editor
  const formId = React.useId()
  const studiosId = React.useId()
  const vi = language === 'vi'
  const copy = (vn: string, en: string) => vi ? vn : en
  const nameOptions = (items: Array<{ id: string; name: string }>) => items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)
  const patch = <K extends keyof ShiftFormState>(key: K, value: ShiftFormState[K]) => updateFormData(current => ({ ...current, [key]: value }))
  const close = () => {
    if (loading) return
    if (dirty) setDiscard(true)
    else onOpenChange(false)
  }
  const sectionTitles = [copy('Thông tin chung', 'Shift information'), copy('Lịch phát sóng', 'Schedule'),
    copy('Nhân sự và khung giờ', 'Staffing and segments'), copy('Kiểm tra', 'Review')]
  const staffingFields = [
    { role: 'host', count: 'required_host_count', field: 'host_id', names: 'planned_host_names', test: 'host', planned: 'hosts' },
    { role: 'support', count: 'required_support_count', field: 'support_id', names: 'planned_support_names', test: 'support', planned: 'supports' },
    { role: 'technical', count: 'required_technical_count', field: 'technical_id', names: 'planned_technical_names', test: 'tech', planned: 'techs' },
  ] as const
  const input = (key: 'title' | 'external_code' | 'date' | 'start_time' | 'end_time' | 'timezone' | 'live_link' | 'studio', label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label className={styles.field}>{label}
    <input className={styles.control} value={formData[key]} onChange={event => patch(key, event.target.value)} {...props} />
  </label>
  const section = (index: number, content: React.ReactNode) => (
    <section className={styles.panel} data-step={index} hidden={!shift && step !== index}>
      <header className={styles.subhead}><h3>{sectionTitles[index]}</h3></header>
      <div className={`${styles.status} ${styles.stack}`}>{content}</div>
    </section>
  )
  const recurring = showRecurring && recurrenceRule.frequency !== 'none'
  const footer = discard ? <>
    <CalendarButton onClick={() => setDiscard(false)}>{copy('Tiếp tục chỉnh sửa', 'Continue editing')}</CalendarButton>
    <CalendarButton kind="danger" onClick={() => onOpenChange(false)}>{copy('Bỏ thay đổi', 'Discard changes')}</CalendarButton>
  </> : <>
    <CalendarButton disabled={loading} onClick={close}>{t('cancel')}</CalendarButton>
    {!shift && step > 0 && <CalendarButton disabled={loading} onClick={() => setStep(value => value - 1)}>{copy('Quay lại', 'Back')}</CalendarButton>}
    {!shift && step < 3 ? <CalendarButton kind="primary" onClick={() => setStep(value => value + 1)}>{copy('Tiếp tục', 'Continue')}</CalendarButton>
      : <CalendarButton kind="primary" type="submit" form={formId} disabled={loading || (recurring && previewShifts.length === 0)}>
        {loading ? t('loading') : recurring ? copy(`Tạo ${previewShifts.length} ca`, `Create ${previewShifts.length} shifts`) : shift ? t('save') : t('createShift')}
      </CalendarButton>}
  </>
  return (
    <CalendarDialog open={open} onOpenChange={value => { if (!value) close() }}
      title={shift ? t('editShift') : duplicateFrom ? t('duplicate') : t('createShift')} footer={footer} testId="shift-form-dialog">
      {discard && <p className={styles.error} role="status">{copy('Ca có thay đổi chưa lưu.', 'The shift has unsaved changes.')}</p>}
      <form id={formId} hidden={discard} className={styles.stack} onSubmit={handleSubmit}
        onInvalidCapture={event => {
          event.preventDefault()
          const field = event.target as HTMLInputElement
          const section = field.closest<HTMLElement>('[data-step]')
          if (section) setStep(Number(section.dataset.step))
          window.requestAnimationFrame(() => field.focus())
        }}>
        {!shift && <nav className={styles.group} aria-label={t('createShift')}>
          {sectionTitles.map((title, index) => <CalendarButton key={title} aria-current={step === index ? 'step' : undefined}
            aria-pressed={step === index} onClick={() => setStep(index)}>{title}</CalendarButton>)}
        </nav>}
        {section(0, <>
          {!shift && templates.length > 0 && <label className={styles.field}>{copy('Mẫu ca', 'Shift template')}
            <select className={styles.control} defaultValue="" onChange={event => applyTemplate(event.target.value)}>
              <option value="">—</option>{nameOptions(templates)}
            </select>
          </label>}
          <div className={styles.fields}>
            <label className={styles.field}>{copy('Nguồn vận hành', 'Execution source')}
              <select id="shift-execution-source" className={styles.control} required={!shift} value={formData.execution_source}
                onChange={event => patch('execution_source', event.target.value as ShiftFormState['execution_source'])}>
                <option value="">—</option><option value="internal">{copy('Nội bộ', 'Internal')}</option><option value="agency">Agency</option>
              </select>
            </label>
            {formData.execution_source === 'agency' && <label className={styles.field}>Agency
              <select id="shift-agency-code" className={styles.control} value={formData.agency_code}
                onChange={event => patch('agency_code', event.target.value as ShiftFormState['agency_code'])}>
                <option value="">—</option><option value="ada">ADA</option><option value="snap">SNAP</option><option value="live_ai">Live AI</option>
              </select>
            </label>}
            {input('title', t('shiftTitle'), { required: true })}
            {input('external_code', copy('Mã ca', 'External code'), { 'data-testid': 'shift-external-code-input' } as React.InputHTMLAttributes<HTMLInputElement>)}
            {(['brand_id', 'platform_id', 'campaign_id'] as const).map((key, index) => <label key={key} className={styles.field}>
              {[t('brand'), t('platform'), t('campaign')][index]}
              <select className={styles.control} required={key !== 'campaign_id'} value={formData[key]} onChange={event => patch(key, event.target.value)}>
                <option value="">—</option>{nameOptions([brands, platforms, campaigns][index])}
              </select>
            </label>)}
            {input('studio', t('studio'), { list: studiosId, placeholder: t('studioPlaceholder') })}
            <datalist id={studiosId}>{studioCatalogNames.map(name => <option key={name} value={name} />)}</datalist>
          </div>
        </>)}
        {section(1, <>
          <div className={styles.fields}>
            {input('date', t('date'), { type: 'date', required: true })}
            {input('start_time', copy('Giờ bắt đầu', 'Start time'), { type: 'time', required: true })}
            {input('end_time', copy('Giờ kết thúc', 'End time'), { type: 'time', required: true })}
            {input('timezone', t('timezone'), { required: true })}
            {input('live_link', copy('Link livestream', 'Livestream link'), { type: 'url', disabled: recurring, 'data-testid': 'shift-live-link-input' } as React.InputHTMLAttributes<HTMLInputElement>)}
          </div>
          {duration > 0 && <p className={styles.hint}>{formatDuration(duration)}</p>}
          {!!resolvedDateTime?.error && <p className={styles.error}>{resolvedDateTime.error}</p>}
          {!shift && <>
            <label className={styles.filterOption}><input type="checkbox" className={styles.inputCheck} checked={showRecurring}
              onChange={event => {
                setDirty(true)
                setShowRecurring(event.target.checked)
                if (event.target.checked && recurrenceRule.frequency === 'none') updateRecurrence({ ...recurrenceRule, frequency: 'daily' })
              }} />{copy('Ca lặp', 'Recurring shift')}</label>
            {showRecurring && <>
              <div className={styles.fields}>
                <label className={styles.field}>{copy('Tần suất', 'Frequency')}
                  <select className={styles.control} value={recurrenceRule.frequency}
                    onChange={event => updateRecurrence({ ...recurrenceRule, frequency: event.target.value as RecurrenceRule['frequency'] })}>
                    <option value="daily">{copy('Hàng ngày', 'Daily')}</option><option value="weekly">{copy('Hàng tuần', 'Weekly')}</option>
                    <option value="monthly">{copy('Hàng tháng', 'Monthly')}</option>
                  </select>
                </label>
                <label className={styles.field}>{copy('Kết thúc', 'End')}
                  <select className={styles.control} value={recurrenceRule.endType}
                    onChange={event => updateRecurrence({ ...recurrenceRule, endType: event.target.value as RecurrenceRule['endType'] })}>
                    <option value="count">{copy('Theo số ca', 'After occurrences')}</option><option value="date">{copy('Đến ngày', 'On a date')}</option>
                    <option value="never">{copy('Tối đa 365 ca', 'Up to 365 shifts')}</option>
                  </select>
                </label>
                {recurrenceRule.endType === 'count' && <label className={styles.field}>{copy('Số ca', 'Occurrences')}<input className={styles.control}
                  required type="number" min="1" max="365" value={recurrenceRule.endCount}
                  onChange={event => updateRecurrence({ ...recurrenceRule, endCount: Number(event.target.value) })} /></label>}
                {recurrenceRule.endType === 'date' && <label className={styles.field}>{copy('Ngày cuối', 'End date')}<input className={styles.control}
                  required type="date" min={formData.date} value={recurrenceRule.endDate || ''}
                  onChange={event => updateRecurrence({ ...recurrenceRule, endDate: event.target.value })} /></label>}
                {recurrenceRule.frequency !== 'weekly' && <label className={styles.field}>{copy('Khoảng lặp', 'Interval')}<input className={styles.control}
                  required type="number" min="1" max="365" value={recurrenceRule.interval || 1}
                  onChange={event => updateRecurrence({ ...recurrenceRule, interval: Number(event.target.value) })} /></label>}
              </div>
              {recurrenceRule.frequency === 'weekly' && <div className={styles.group}>
                {(vi ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map((name, day) => {
                  const selected = recurrenceRule.daysOfWeek?.includes(day) ?? false
                  return <CalendarButton key={day} aria-pressed={selected} onClick={() => updateRecurrence({
                    ...recurrenceRule, daysOfWeek: selected ? recurrenceRule.daysOfWeek?.filter(value => value !== day) : [...(recurrenceRule.daysOfWeek ?? []), day],
                  })}>{name}</CalendarButton>
                })}
              </div>}
              {!!previewShifts.length && <details><summary>{copy(`Xem trước ${previewShifts.length} ca`, `Preview ${previewShifts.length} shifts`)}</summary>
                <ul className={styles.filterOptions}>{previewShifts.map(item => <li key={item.date}>{item.date}</li>)}</ul>
              </details>}
            </>}
          </>}
        </>)}
        {section(2, <>
          <div className={styles.fields}>{staffingFields.map(({ role, count }) => <label className={styles.field} key={role}>{t(role)}
            <input className={styles.control} type="number" min="0" step="1" max="20" value={formData[count]} onChange={event => {
              countInputsTouched.current = true
              patch(count, normalizeCapacity(event.target.value === '' ? undefined : event.target.value, DEFAULT_SHIFT_STAFFING[count]) ?? DEFAULT_SHIFT_STAFFING[count])
            }} />
          </label>)}</div>
          {getAuthMode() === 'supabase' && shift ? <CalendarShiftStaffing shift={shift} registrations={currentShiftRegistrations} users={users} showNames />
            : <div className={styles.fields}>{staffingFields.map(({ field, role }) => <label className={styles.field} key={role}>{copy('Phân công', 'Assign')} · {t(role)}
              <select className={styles.control} value={formData[field]} onChange={event => patch(field, event.target.value)}>
                <option value="">—</option>{nameOptions(users.filter(user => user.status === 'active' && user.operational_roles?.includes(role)).map(user => ({ id: user.id, name: user.full_name })))}
              </select>
            </label>)}</div>}
          <section className={styles.panel} data-testid="shift-segments-editor-section">
            <header className={styles.subhead}><h3>{copy('Khung giờ chi tiết', 'Staffing segments')}</h3>
              <div className={styles.actions}>
                {segments.length > 0 && <CalendarButton data-testid="sync-segment-capacity-button" onClick={handleSyncCapacityFromSegments}>{copy('Đồng bộ định biên', 'Sync capacity')}</CalendarButton>}
                <CalendarButton data-testid="add-segment-button" onClick={handleAddSegment}>{copy('Thêm khung', 'Add segment')}</CalendarButton>
              </div>
            </header>
            {segments.map(segment => {
              const i = segment.segment_index
              const persisted = shift?.persisted_staffing_segments?.find(item => item.segment_index === i)
              const segmentIds = new Set([persisted?.id, `segment-${i}`, String(i)].filter(Boolean))
              const assigned = currentShiftRegistrations.filter(row => row.staffing_segment_id && segmentIds.has(row.staffing_segment_id)
                && ['approved', 'manually_assigned'].includes(row.status))
              return <fieldset key={i} className={`${styles.status} ${styles.stack}`} data-testid={`segment-item-${i}`}>
                <legend>{copy('Khung', 'Segment')} {i}</legend>
                <div className={styles.fields}>
                  <label className={styles.field}>{copy('Giờ bắt đầu', 'Start time')}<input type="time" className={styles.control} required
                    data-testid={`segment-start-${i}`} value={segment.start_time} onChange={event => handleUpdateSegment(i, { start_time: event.target.value })} /></label>
                  <label className={styles.field}>{copy('Giờ kết thúc', 'End time')}<input type="time" className={styles.control} required
                    data-testid={`segment-end-${i}`} value={segment.end_time} onChange={event => handleUpdateSegment(i, { end_time: event.target.value })} /></label>
                </div>
                <div className={styles.fields}>{staffingFields.map(({ role, count, names, test, planned }) => <div key={role} className={styles.stack}>
                  <label className={styles.field}>{t(role)}<input className={styles.control} type="number" min="0" max="20" step="1"
                    data-testid={`segment-${test}-count-${i}`} value={segment[count]}
                    onChange={event => handleUpdateSegment(i, { [count]: Math.max(0, Number(event.target.value) || 0) })} /></label>
                  <label className={styles.field}>{copy('Tên dự kiến', 'Planned names')}<input className={styles.control}
                    data-testid={`segment-planned-${planned}-${i}`} value={(segment[names] ?? []).join(',')}
                    onChange={event => handleUpdateSegment(i, { [names]: event.target.value.split(',') })} /></label>
                  <div className={styles.hint}>{copy('Đã phân công', 'Assigned')} · {assigned.filter(row => row.operational_role === role)
                    .map(row => users.find(user => user.id === row.user_id)?.full_name || row.imported_name || row.user_id).join(', ') || '—'}</div>
                </div>)}</div>
                {segmentErrors[i] && <p className={styles.error} role="alert">{segmentErrors[i]}</p>}
                <div><CalendarButton kind="danger" data-testid={`remove-segment-${i}`} onClick={() => handleRemoveSegment(i)}>{t('delete')}</CalendarButton></div>
              </fieldset>
            })}
          </section>
        </>)}
        {section(3, <>
          <label className={styles.field}>{copy('Ghi chú sản phẩm', 'Product notes')}
            <textarea className={styles.control} rows={3} value={formData.product_notes} onChange={event => patch('product_notes', event.target.value)} />
          </label>
          <dl className={styles.fields}>
            {[
              [t('shiftTitle'), formData.title], [copy('Mã ca', 'External code'), formData.external_code],
              [t('date'), formData.date], [t('time'), `${formData.start_time} – ${formData.end_time}`], [t('timezone'), formData.timezone],
              [t('brand'), brands.find(item => item.id === formData.brand_id)?.name],
              [t('platform'), platforms.find(item => item.id === formData.platform_id)?.name],
              [t('studio'), formData.studio], [t('staffing'), staffingFields.map(item => formData[item.count]).join(' / ')],
            ].map(([label, value]) => <div key={label}><dt className={styles.hint}>{label}</dt><dd>{value || '—'}</dd></div>)}
          </dl>
          {!!conflicts.length && <ul className={styles.error} role="status">{conflicts.map((conflict, i) => <li key={i}>{conflict.message}</li>)}</ul>}
        </>)}
      </form>
    </CalendarDialog>
  )
}

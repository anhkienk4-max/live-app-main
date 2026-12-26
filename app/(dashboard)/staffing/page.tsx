'use client'

import * as React from 'react'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { V40RegistrationScreen } from '@/components/v40/screens/V40RegistrationScreen'
import { V40StaffingScreen } from '@/components/v40/screens/V40StaffingScreen'
import { Users, UserCheck, FileSpreadsheet, Layers } from 'lucide-react'
import { StaffingWorkspace } from '@/components/features/calendar/StaffingWorkspace'
import { ShiftRegistrationBoard } from '@/components/features/calendar/ShiftRegistrationBoard'
import { RegistrationReviewWorkspace } from '@/components/features/registration'
import { AttendanceSourceManager } from '@/components/features/workforce/AttendanceSourceManager'
import { hasPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'

function StaffingContent() {
  const { t, translate } = useTranslation()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { currentUser } = useCurrentUser()
  const tabParam = searchParams.get('tab')
  const canImportAttendance = process.env.NEXT_PUBLIC_FEATURE_IMPORT_BATCH === 'true'

  const canReview = currentUser ? hasPermission(currentUser, 'shifts.approve_registration') : false
  const activeTab =
    tabParam === 'registration' && canReview
      ? 'registration'
      : tabParam === 'attendance' && canReview && canImportAttendance
      ? 'attendance'
      : 'staffing'

  const handleTabChange = (nextTab: 'staffing' | 'registration' | 'attendance') => {
    if (nextTab === 'registration') {
      router.push('/staffing?tab=registration')
    } else if (nextTab === 'attendance' && canImportAttendance) {
      router.push('/staffing?tab=attendance')
    } else {
      router.push('/staffing')
    }
  }

  return (
    <div className="ops12 root16" data-testid="staffing-page">
      <div className="heading">
        <div>
          <h1>{t('staffing')}</h1>
          <p id="subtitle">{translate('Manage shift requirements, gaps, and assignments.')} · Asia/Ho_Chi_Minh (ICT)</p>
        </div>
        <div className="row">
          {canReview && (
            <Link href="/resources" data-testid="staffing-studio-coordinator-link" className="btn small">
              <Layers aria-hidden="true" />
              {t('studioCoordinator')}
            </Link>
          )}
        </div>
      </div>

      {canReview && (
        <div className={`tabs grid grid-cols-2 sm:flex w-full min-w-0 ${canImportAttendance ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`} role="tablist">
                <button
                  type="button"
                  data-testid="staffing-tab-staffing"
                  aria-pressed={activeTab === 'staffing'}
                  onClick={() => handleTabChange('staffing')}
                  className="tab" role="tab"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span className="min-w-0 text-center leading-tight">Định biên ca trực (Staffing)</span>
                </button>
                <button
                  type="button"
                  data-testid="staffing-tab-registration"
                  aria-pressed={activeTab === 'registration'}
                  onClick={() => handleTabChange('registration')}
                  className="tab" role="tab"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span className="min-w-0 text-center leading-tight">Xét duyệt đăng ký (Registration)</span>
                </button>
                {canImportAttendance && <button
                  type="button"
                  data-testid="staffing-tab-attendance"
                  aria-pressed={activeTab === 'attendance'}
                  onClick={() => handleTabChange('attendance')}
                  className={`col-span-2 flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-md px-3 py-2 font-medium transition-colors duration-[160ms] motion-reduce:transition-none sm:col-span-1 ${
                    activeTab === 'attendance'
                      ? 'bg-indigo-600 text-white shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span className="min-w-0 text-center leading-tight">Nhập chấm công (Attendance)</span>
                </button>}
        </div>
      )}

      {activeTab === 'registration' ? (
        <RegistrationReviewWorkspace />
      ) : activeTab === 'attendance' ? (
        <AttendanceSourceManager key={currentUser?.id ?? 'anonymous'} />
      ) : (
        canReview ? <StaffingWorkspace /> : <ShiftRegistrationBoard mode="open" />
      )}
        </div>
  )
}

function V40StaffingRouteContent() {
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')
  if (tabParam === 'registration') {
    return <V40RegistrationScreen />
  }
  return <V40StaffingScreen />
}

export default function StaffingPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40StaffingRouteContent />
      </React.Suspense>
    )
  }
  return (
    <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
      <StaffingContent />
    </React.Suspense>
  )
}

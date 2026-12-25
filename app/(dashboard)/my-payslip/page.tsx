'use client'

import * as React from 'react'
import { MyPayslipPanel } from '@/components/features/payroll/MyPayslipPanel'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { useTranslation } from '@/lib/i18n'
import { V40MyPayslipScreen } from '@/components/v40/screens/V40MyPayslipScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

export default function MyPayslipPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="z p28 space-y-4" data-testid="my-payslip-page"><p role="status">Đang tải phiếu lương...</p></div>}>
        <V40MyPayslipScreen />
      </React.Suspense>
    )
  }
  return (
    <React.Suspense fallback={<div className="z p28 space-y-4" data-testid="my-payslip-page"><p role="status">Đang tải phiếu lương...</p></div>}>
      <MyPayslipContent />
    </React.Suspense>
  )
}

function MyPayslipContent() {
  const { translate } = useTranslation()
  const { currentUser, loading, error, identityKey } = useWorkforceCapabilities()

  if (loading) {
    return (
      <div className="z p28 space-y-4" data-testid="my-payslip-page">
        <p role="status">{translate('Đang xác minh phiên đăng nhập và quyền truy cập…')}</p>
      </div>
    )
  }
  if (error) {
    return (
      <div className="z p28 space-y-4" data-testid="my-payslip-page">
        <p role="alert">{translate(error)}</p>
      </div>
    )
  }
  if (!currentUser) {
    return (
      <div className="z p28 space-y-4" data-testid="my-payslip-page">
        <p role="alert">{translate('Vui lòng đăng nhập.')}</p>
      </div>
    )
  }

  return (
    <div className="z p28 space-y-4" data-testid="my-payslip-page">
      <MyPayslipPanel key={identityKey ?? currentUser.id} />
    </div>
  )
}

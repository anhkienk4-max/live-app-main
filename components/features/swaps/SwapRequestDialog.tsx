'use client'

import type { Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { SwapRequestForm } from './SwapRequestFormModal'

export function SwapRequestDialog({ open, onOpenChange, sourceShift, sourceRegistration, shifts, currentUser, onSuccess }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sourceShift: Shift
  sourceRegistration: ShiftRegistration
  shifts: Shift[]
  users: User[]
  currentUser: User
  onSuccess: () => void
}) {
  if (!open) return null
  return <SwapRequestForm
    key={`${currentUser.id}:${sourceRegistration.id}`}
    open={open}
    onOpenChange={onOpenChange}
    brands={[]}
    platforms={[]}
    currentUser={currentUser}
    fixedSource={{ shift: sourceShift, registration: sourceRegistration }}
    providedTargets={shifts}
    onSuccess={() => { onSuccess(); onOpenChange(false) }}
  />
}

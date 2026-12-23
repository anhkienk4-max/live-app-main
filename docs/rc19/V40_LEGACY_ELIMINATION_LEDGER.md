# V40 Legacy Presentation Elimination Ledger

- Branch: `codex/ui-v40-strict-replacement`
- Reference Design: `ADA_OPS_Enterprise_V40.html` (`SHA-256: 901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- Live Repository Scan Scope: all 213 entries in `scratch/v40_strict_audit/repo_components_inventory.txt` plus all 30 authenticated destinations under `app/(dashboard)/`

## Zero-Remaining Legacy Verification Summary

- `OpsMobileHome.tsx` remaining in render tree / repo: **0** (physically deleted; zero callers across `app/` & `components/`)
- `PageShell` / `PageHeader` remaining in `app/(dashboard)/` or `components/features/`: **0**
- `V40PageHeader` / `V40KpiCard` / `V40Panel` / `V40PillToggle` remaining in `app/` or `components/`: **0**
- `<Card>` wrappers remaining in `app/` or `components/features/`: **0** (converted to V40 `.zp` / `.pane17` / `.zk` / `.panel` surfaces)
- Approved ADA Login (`AuthLayout.tsx` `variant="login"`): **Preserved cleanly**

### Summary Counts Across 213 Component Inventory Items

| Classification | Count |
| --- | ---: |
| Shared UI / domain primitive | 42 |
| Converted to V40 DOM + CSS (real Supabase/API logic kept) | 61 |
| Domain modal/sub-widget/control (Supabase/RBAC preserved) | 61 |
| Logic / state / config only | 6 |
| Data container + Role-view delegation | 1 |
| Removed from render tree / deleted | 1 |
| Replaced with strict V40 HTML DOM + CSS | 9 |
| Approved ADA Login preserved | 1 |
| Scoped Auth-only primitive (0 dashboard callers) | 1 |
| Retired legacy wrapper (0 production callers) | 2 |
| Non-production / visual-qa harness only | 28 |

## Complete Component Classification Matrix

| Component Path | Status | Verification Note |
| --- | --- | --- |
| `components/branding/AdaBrand.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/branding/AdaLoadingScreen.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/branding/AdaNavigationTransition.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/domain/ImportOutcomeBadge.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/domain/OperationalRoleChip.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/domain/RegistrationStatusBadge.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/domain/ShiftStatusBadge.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/domain/SystemRoleBadge.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/features/admin/AdminWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/analytics/DashboardAnalytics.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/attendance/AdminProxyAttendanceModal.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/attendance/AttendanceCameraCapture.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/attendance/AttendanceCorrectionPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/attendance/AttendancePhotoReviewPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/attendance/SelfAttendancePanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/audit/AuditHistory.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/brand-catalog/BrandCatalogWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/brand-catalog/BrandKnowledgeProvenanceCard.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/brands/BrandDetailDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/brands/BrandFormDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/brands/BrandList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/brands/BrandLogo.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/brands/brandProfileImport.ts` | Logic / state / config only | Non-presentational provider, state context, import helper, or routing metadata preserved. |
| `components/features/calendar/AtomicStaffingReplacementDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/BulkDeleteShiftsDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/BulkStaffingApprovalDialog.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/BulkStaffingAssignDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/CalendarOverflowDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/CalendarView.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/CalendarWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/DaySessionsDialog.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/DayView.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/ListView.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/MonthView.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/ScheduleImportPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/ShiftRegistrationActions.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/calendar/ShiftRegistrationBoard.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/StaffingActionPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/StaffingWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/calendar/WeekView.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/campaigns/CampaignList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/dashboard/DashboardCharts.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/dashboard/DashboardOverview.tsx` | Data container + Role-view delegation | Retains Supabase/API queries and permission checks; delegates presentation exclusively to V40 `AdminDashboardView`, `LeaderDashboardView`, `MemberDashboardView` (no `OpsMobileHome`). |
| `components/features/dashboard/presentation/OpsMobileHome.tsx` | Removed from render tree / deleted | Legacy presentation component physically deleted (`OpsMobileHome.tsx`). |
| `components/features/dashboard/presentation/admin/AdminDashboardView.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/features/dashboard/presentation/leader/LeaderDashboardView.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/features/dashboard/presentation/member/MemberDashboardView.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/features/data-quality/DataQualityPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/gallery/ImageGallery.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/live/AdaHlsPlayer.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/live/DashboardUpdateModal.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/live/LiveMonitoringDashboard.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/live/LiveOperationsConsole.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/live/LiveSessionModal.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/live/LiveSharedStreamViewer.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/live/LiveStreamPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/live/LiveTabCapture.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/live/LiveTabPublisherContext.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/maintenance/MaintenanceAdmin.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/maintenance/MaintenanceNotices.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/notifications/NotificationCenter.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/AttendanceDrivePreflight.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/payroll/MyPayslipPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/payroll/PayrollAttendanceLink.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollAuditTimeline.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollDraftWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollOverview.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollPeriodManager.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollRateManager.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollRoomRules.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/payroll/PayrollRoomRulesCatalog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/platforms/PlatformList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/registration/RegistrationApproveDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/registration/RegistrationAuditHistoryDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/registration/RegistrationRejectDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/registration/RegistrationRequestDetailPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/registration/RegistrationReviewWorkspace.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/registration/index.ts` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/LiveReportImageGallery.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/OcrBoundMetricFields.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/OcrCandidateDiagnosticsTable.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/OcrCropPreview.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/OcrMetricReviewField.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/OcrTextApplicationSummary.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/ReportDetailModal.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/reports/ReportFormModal.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/ReportOperationalNotesReview.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/ReportsContainer.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/reports/ReportsList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/reports/ReportsMultiView.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/reports/ReportsView.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/reports/VisionOcrControls.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/rules/RulesCenterWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/search/GlobalSearch.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ActualStaffingPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/BulkActionsToolbar.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/CalendarExportDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ImportExportDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ShiftCard.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ShiftDetailModal.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/ShiftFormDialog.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/ShiftFormModal.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ShiftLifecycleActions.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ShiftList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/ShiftOperationalNotesSection.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/ShiftPreviewDrawer.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/shifts/ShiftStaffingSegmentsPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/StandaloneIncidentPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/shifts/V40ShiftMonitoringPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/staff/AccountPermissionOverridesPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/staff/AccountRequestPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/staff/AgencyProvisioningPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/staff/RoleDefaultsPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/staff/StaffFormDialog.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/staff/StaffIncidentHistoryPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/staff/StaffList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/staff/StaffSourceControl.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/storage/OperationalFileWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/storage/OperationalStorageSetupWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/storage/ScopedResourceLinks.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/storage/StorageResourceRegistry.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/studio/StudioCoordinatorWorkspace.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/swaps/SwapDetailModal.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/swaps/SwapRequestDialog.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/swaps/SwapRequestFormModal.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/swaps/SwapRequestList.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/timeline/ActivityTimeline.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/workforce/AttendanceEvidenceReviewPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/workforce/AttendanceSourceManager.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/workforce/CancellationCompensationPanel.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/features/workforce/WorkforceIncidentSummaryPanel.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/workforce/WorkforceIndividualView.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/workforce/WorkforceLeaderboard.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/features/workforce/WorkforceTeamOverview.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/layout/AccountMenu.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/layout/BottomNav.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/layout/Header.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/layout/NavigationDrawer.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/layout/ProductionAppShell.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/layout/ShellPreferencesContext.tsx` | Logic / state / config only | Non-presentational provider, state context, import helper, or routing metadata preserved. |
| `components/layout/Sidebar.tsx` | Replaced with strict V40 HTML DOM + CSS | Rebuilt directly from `ADA_OPS_Enterprise_V40.html` DOM and `app/styles/v40/*.css` tokens/classes across 1440/768/390. |
| `components/layout/shellConfig.ts` | Logic / state / config only | Non-presentational provider, state context, import helper, or routing metadata preserved. |
| `components/layouts/AuthLayout.tsx` | Approved ADA Login preserved | Approved `variant="login"` Auth layout preserved per Owner policy; never rendered inside dashboard shell. |
| `components/providers/QueryProvider.tsx` | Logic / state / config only | Non-presentational provider, state context, import helper, or routing metadata preserved. |
| `components/providers/RoleLensProvider.tsx` | Logic / state / config only | Non-presentational provider, state context, import helper, or routing metadata preserved. |
| `components/providers/ShiftChangeBridge.tsx` | Logic / state / config only | Non-presentational provider, state context, import helper, or routing metadata preserved. |
| `components/pwa/PwaInstallControl.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/action-bar.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/alert-dialog.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/archetypes.tsx` | Scoped Auth-only primitive (0 dashboard callers) | Zero callers across all 30 dashboard destinations (`app/(dashboard)/*` & `components/features/*`); used solely by `AuthLayout.tsx`. |
| `components/ui/avatar.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/badge.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/button.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/calendar.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/card.tsx` | Retired legacy wrapper (0 production callers) | Zero imports across all of `app/` and `components/`; retained only if imported by non-production tests/visual-qa. |
| `components/ui/checkbox.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/command-toolbar.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/content-skeleton.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/current-time-indicator.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/data-table.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/dialog.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/dropdown-menu.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/enterprise-data-table.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/filter-bar.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/history-pagination.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/input.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/lifecycle-action-dialog.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/list-feedback.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/mobile-action-menu.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/motion.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/multi-select-filter.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/operational-status.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/page-load-error.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/select.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/separator.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/skeleton.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/states.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/switch.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/table.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/tabs.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/textarea.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/toast.tsx` | Shared UI / domain primitive | Reused button/input/dialog/badge/table primitives inside V40 containers (0 `PageShell`/`OpsMobileHome` dependencies). |
| `components/ui/v40/V40Charts.tsx` | Domain modal/sub-widget/control (Supabase/RBAC preserved) | Focused operational form/modal/control rendered inside V40 host containers with zero legacy `PageShell`/`<Card>` wrappers. |
| `components/ui/v40/V40OperationalTimeline.tsx` | Converted to V40 DOM + CSS (real Supabase/API logic kept) | Uses V40 stylesheet classes and zero `PageShell`/`PageHeader`/`V40Primitives`/`<Card>` wrappers. |
| `components/ui/v40/V40Primitives.tsx` | Retired legacy wrapper (0 production callers) | Zero imports across all of `app/` and `components/`; retained only if imported by non-production tests/visual-qa. |
| `components/visual-qa/AdminReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/AdminSystemReferenceShell.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/AnalyticsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/AuditReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/AuthReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/CalendarReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/CreateShiftReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/EditShiftActionsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/EditShiftDuplicateReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/EditShiftReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/ImportReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/InsightsReferenceShell.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/LeaderReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/LiveOperationsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/MemberReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/NotificationsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/OpsWorkflowReferenceShell.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/PeopleOpsReferenceShell.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/PeopleReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/RegistrationReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/ReportsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/SettingsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/ShiftDetailReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/ShiftLifecycleReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/ShiftOperationalReference.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/StaffingReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/SwapsReferenceMock.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |
| `components/visual-qa/VisualQaShell.tsx` | Non-production / visual-qa harness only | Excluded from production runtime routes (`production-shell-convergence.test.ts` verified). |

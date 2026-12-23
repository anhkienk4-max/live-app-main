export default function DashboardLoading() {
  // The global navigation transition owns the single full-screen loading mark.
  // Rendering another logo or page skeleton here produces a stacked fallback.
  return <span aria-hidden="true" data-route-loading="true" data-testid="dashboard-route-fallback" />
}

// v7.1: instant-navigation feedback. Next streams this skeleton while the
// server-rendered page loads instead of leaving a blank content area
// (the layout/sidebar paint immediately, content fills in).
export default function DashboardLoading() {
  return (
    <div className="p-4 sm:p-8" aria-busy="true">
      <div className="mb-2 h-8 w-56 animate-pulse rounded bg-slate-200" />
      <div className="mb-6 h-4 w-80 max-w-full animate-pulse rounded bg-slate-100" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-36 animate-pulse rounded-lg border border-slate-200 bg-white" />
        ))}
      </div>
    </div>
  );
}

// v7.1: instant-navigation skeleton for the super-admin area.
export default function AdminLoading() {
  return (
    <div className="p-4 sm:p-8" aria-busy="true">
      <div className="mb-6 h-8 w-64 animate-pulse rounded bg-slate-200" />
      <div className="space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg border border-slate-200 bg-white" />
        ))}
      </div>
    </div>
  );
}

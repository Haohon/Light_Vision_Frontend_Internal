/* eslint-disable react/prop-types */

export default function EmptyState({
  title = 'No data available',
  message = 'There is nothing to show yet.',
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-6">
      <p className="font-semibold text-slate-100">{title}</p>
      <p className="mt-1 text-sm text-slate-400">{message}</p>
    </div>
  );
}

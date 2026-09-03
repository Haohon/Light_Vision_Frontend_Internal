/* eslint-disable react/prop-types */

export default function LoadingState({ message = 'Loading data...' }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-6 text-sm text-slate-400">
      <div className="flex items-center gap-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-300/30 border-t-cyan-300" />
        <span>{message}</span>
      </div>
    </div>
  );
}


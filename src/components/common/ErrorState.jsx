/* eslint-disable react/prop-types */

export default function ErrorState({ title = 'Unable to load data', message, onRetry }) {
  return (
    <div className="rounded-2xl border border-rose-400/20 bg-rose-950/20 p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-rose-100">{title}</p>
          {message && <p className="mt-1 text-sm text-rose-200/75">{message}</p>}
        </div>
        {onRetry && (
          <button
            onClick={onRetry}
            className="rounded-xl border border-rose-300/30 px-4 py-2 text-sm font-semibold text-rose-100 transition hover:bg-rose-300/10"
          >
            Retry
          </button>
        )}
      </div>
    </div>
  );
}


/* eslint-disable react/prop-types */
// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function MapStatusNotices({
  layerError,
  liveDataStatus,
  refetchOverview,
  usesHistoricalSnapshot,
}) {
  return (
    <>
      {/* The live data's own notice, in plain words (user, 20 Oct QA): a
          failed load is said to be one, its counts are dashes rather than 0,
          request detail is in the tooltip for whoever needs it. A failed
          refresh with older data still on screen is not shown (user, 2 Nov):
          the map keeps its data and retries every minute on its own. */}
      {!usesHistoricalSnapshot && liveDataStatus.unavailable && (
        <div
          role="alert"
          title={liveDataStatus.detail || undefined}
          className="absolute left-1/2 top-[156px] z-30 flex w-[min(560px,calc(100%-32px))] -translate-x-1/2 items-center gap-3 rounded-xl border border-rose-400/50 bg-rose-50/95 px-3 py-2 text-xs text-rose-900 shadow-xl backdrop-blur-md dark:border-rose-500/50 dark:bg-rose-950/90 dark:text-rose-100"
        >
          <div className="min-w-0 flex-1">
            <div className="font-black">Live map data could not be loaded</div>
            <div className="mt-0.5 font-semibold opacity-90">
              Counts are hidden until it loads. Retrying every minute.
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              refetchOverview().catch(() => {});
            }}
            className="shrink-0 rounded-lg border border-current/30 px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wide transition hover:bg-black/5 dark:hover:bg-white/10"
          >
            Retry now
          </button>
        </div>
      )}
      {/* Map outlines and road names are decoration: say so without alarm. */}
      {layerError && (
        <div
          role="status"
          title={layerError}
          className="absolute left-4 top-[360px] z-30 max-w-[300px] rounded-lg border border-slate-300/60 bg-white/90 p-3 text-xs text-slate-700 shadow-xl backdrop-blur-md dark:border-white/10 dark:bg-slate-900/90 dark:text-slate-200"
        >
          Some map outlines could not be loaded. The lantern data is not affected.
        </div>
      )}
    </>
  );
}

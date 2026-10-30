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
          and an older answer still on screen says how old it is. The
          request detail is in the tooltip for whoever needs it. */}
      {!usesHistoricalSnapshot && (liveDataStatus.unavailable || liveDataStatus.refreshFailed) && (
        <div
          role="alert"
          title={liveDataStatus.detail || undefined}
          className={`absolute left-1/2 top-[156px] z-30 flex w-[min(560px,calc(100%-32px))] -translate-x-1/2 items-center gap-3 rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-md ${
            liveDataStatus.unavailable
              ? 'border-rose-400/50 bg-rose-50/95 text-rose-900 dark:border-rose-500/50 dark:bg-rose-950/90 dark:text-rose-100'
              : 'border-amber-400/50 bg-amber-50/95 text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/90 dark:text-amber-100'
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="font-black">
              {liveDataStatus.unavailable
                ? 'Live map data could not be loaded'
                : "Couldn't refresh the live map data"}
            </div>
            <div className="mt-0.5 font-semibold opacity-90">
              {liveDataStatus.unavailable
                ? 'Counts are hidden until it loads. Retrying every minute.'
                : `Showing the data from ${
                    liveDataStatus.shownAt
                      ? new Date(liveDataStatus.shownAt).toLocaleTimeString('en-GB', {
                          timeZone: 'Asia/Kuala_Lumpur',
                          hour12: false,
                        })
                      : 'the last update'
                  }. Retrying every minute.`}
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

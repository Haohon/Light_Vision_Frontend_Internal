/* eslint-disable react/prop-types */
/*
 * The Analytic map's one panel look (user, 4 Dec 2026, the command-centre
 * layout): a glass box with a thin cyan edge, bracket corners, and a heading
 * bar -- icon, title in capitals, a quiet note at the right. Dark navy in the
 * dark theme, white in the light one (user, 4 Dec 2026: "the light mode is
 * not able to function").
 */

const CORNER = 'pointer-events-none absolute h-2.5 w-2.5 border-sky-500/60 dark:border-sky-400/70';

export function PanelCorners() {
  return (
    <>
      <span
        aria-hidden="true"
        className={`${CORNER} -left-px -top-px rounded-tl-md border-l-2 border-t-2`}
      />
      <span
        aria-hidden="true"
        className={`${CORNER} -right-px -top-px rounded-tr-md border-r-2 border-t-2`}
      />
      <span
        aria-hidden="true"
        className={`${CORNER} -bottom-px -left-px rounded-bl-md border-b-2 border-l-2`}
      />
      <span
        aria-hidden="true"
        className={`${CORNER} -bottom-px -right-px rounded-br-md border-b-2 border-r-2`}
      />
    </>
  );
}

export default function CommandPanel({
  title,
  icon: Icon = null,
  meta = null,
  action = null,
  className = '',
  bodyClassName = '',
  ariaLabel,
  children,
}) {
  return (
    <section
      aria-label={ariaLabel || title}
      className={`relative flex min-h-0 flex-col rounded-md border border-slate-200 bg-white/95 shadow-sm dark:border-sky-400/20 dark:bg-[#06101d]/90 dark:shadow-[inset_0_1px_0_rgba(125,211,252,0.06),0_8px_24px_rgba(0,0,0,0.35)] ${className}`}
    >
      <PanelCorners />
      <header className="flex h-8 shrink-0 items-center gap-2 rounded-t-md border-b border-slate-200/80 bg-gradient-to-r from-sky-100/70 to-transparent px-3 dark:border-sky-400/10 dark:from-cyan-700/20">
        {Icon && (
          <Icon
            className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
        )}
        <h2 className="shrink-0 text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-800 dark:text-sky-50">
          {title}
        </h2>
        {meta && (
          <span className="ml-auto min-w-0 truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            {meta}
          </span>
        )}
        {action}
      </header>
      <div className={`min-h-0 flex-1 px-3 pb-2.5 pt-2 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

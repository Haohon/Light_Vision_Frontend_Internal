/* eslint-disable react/prop-types */
import { useId, useState } from 'react';
import { HelpCircle } from 'lucide-react';

/**
 * A small "?" affordance that explains one piece of domain vocabulary.
 *
 * Every unexplained label on the Incident page was a place an operator had to
 * guess. This renders the explanation on hover, on focus, and on tap, and also
 * sets `title` so the text survives when the popover cannot be shown.
 */
export default function InfoHint({ label, children, align = 'left' }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const text = typeof children === 'string' ? children : '';

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={label ? `What does "${label}" mean?` : 'Explanation'}
        aria-describedby={open ? id : undefined}
        title={text}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        className="grid h-4 w-4 place-items-center rounded-full text-slate-400 transition hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 dark:hover:text-slate-200"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`absolute bottom-full z-30 mb-2 w-60 rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] font-semibold leading-relaxed text-slate-700 shadow-xl dark:border-white/10 dark:bg-[#111d31] dark:text-slate-200 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {label && (
            <strong className="mb-0.5 block text-[10px] font-black uppercase tracking-wider text-slate-400">
              {label}
            </strong>
          )}
          {children}
        </span>
      )}
    </span>
  );
}

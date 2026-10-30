/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';

export default function LazyChartMount({ children }) {
  const containerRef = useRef(null);
  const [shouldRender, setShouldRender] = useState(false);

  useEffect(() => {
    if (shouldRender) return undefined;
    const element = containerRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShouldRender(true);
        observer.disconnect();
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [shouldRender]);

  return (
    <div ref={containerRef} className="h-full min-h-0 w-full">
      {shouldRender ? (
        children
      ) : (
        <div className="h-full min-h-[120px] w-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-900/25" />
      )}
    </div>
  );
}

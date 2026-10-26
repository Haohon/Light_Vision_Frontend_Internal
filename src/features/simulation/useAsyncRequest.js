import { useEffect, useState } from 'react';
import { simulationErrorMessage } from '../../api/simulation';

// One request per change of `deps`, aborted when they change again or the
// window unmounts. `loader` null means "nothing to load" and clears the data.
export default function useAsyncRequest(loader, deps) {
  const [state, setState] = useState({ loading: false, error: null, data: null });
  useEffect(() => {
    if (!loader) {
      setState({ loading: false, error: null, data: null });
      return undefined;
    }
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: null }));
    loader({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setState({ loading: false, error: null, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState({ loading: false, error: simulationErrorMessage(error), data: null });
        }
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

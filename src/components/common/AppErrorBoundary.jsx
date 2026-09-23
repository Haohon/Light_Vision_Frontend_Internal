/* eslint-disable react/prop-types */
import { Component } from 'react';

/**
 * Last line of defence around the whole application.
 *
 * MapView performs geometry maths on API-shaped data, so a single malformed
 * coordinate reaching a render path used to unmount the entire React tree to a
 * blank white screen -- on a display that runs unattended 24/7. Catching here
 * keeps a readable recovery affordance on screen instead.
 */
class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleReload = this.handleReload.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, errorInfo) {
    // Until a reporting SDK is wired up this is the only trace a control-room
    // crash leaves behind, so keep it structured and keep the component stack.
    console.error('[AppErrorBoundary] unhandled render error', {
      message: error?.message,
      stack: error?.stack,
      componentStack: errorInfo?.componentStack,
    });
    this.props.onError?.(error, errorInfo);
  }

  handleReload() {
    window.location.reload();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        className="grid min-h-screen place-items-center bg-slate-50 px-6 text-center dark:bg-[#0B1120]"
      >
        <div className="max-w-md">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            The dashboard hit an unexpected error
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Live monitoring has stopped updating on this screen. Reloading usually
            restores it. If it keeps happening, report the time it occurred so the
            logs can be checked.
          </p>
          <p className="mt-3 break-words font-mono text-[11px] text-slate-500 dark:text-slate-500">
            {String(error?.message || error)}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2"
          >
            Reload dashboard
          </button>
        </div>
      </div>
    );
  }
}

export default AppErrorBoundary;

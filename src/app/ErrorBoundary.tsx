import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/** Last-resort screen. Never shows stack traces or raw errors to the user. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LIFE OS crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted">Your data is safe on this device. Reload to continue.</p>
        <button className="mx-auto mt-2 min-h-11 rounded-xl bg-accent px-5 font-semibold text-[#06120b]" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}

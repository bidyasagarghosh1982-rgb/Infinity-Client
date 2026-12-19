import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Last line of defence for the renderer.
 *
 * A thrown render error used to unmount the whole app and leave an empty window. This catches it,
 * reports it to the main process (which appends it to crash.log) and shows a reload card.
 */

function report(kind: string, detail: unknown): void {
  const bridge = (window as any).infinity;
  if (!bridge?.invoke) return;
  bridge.invoke('app:renderer-error', { kind, detail }).catch(() => {});
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    report('react', {
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack
    });
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen">
        <div className="crash-card">
          <h1>Infinity hit an error</h1>
          <p className="muted">
            The page stopped rendering. The details were written to <span className="mono">crash.log</span> in the
            launcher data folder, so this can be fixed instead of guessed at.
          </p>
          <pre className="crash-detail mono">{this.state.error.message}</pre>
          <div className="crash-actions">
            <button className="primary" onClick={() => window.location.reload()}>
              Reload the launcher
            </button>
            <button className="ghost" onClick={() => this.setState({ error: null })}>
              Try this page again
            </button>
          </div>
        </div>
      </div>
    );
  }
}

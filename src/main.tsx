import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';
import './styles-home.css';
import './styles-clients.css';
import './styles-studio.css';
import './styles-expansion.css';
import './styles-pages.css';
import './styles-ui.css';
import './styles-cosmetics.css';
import './styles-animations.css';
import './styles-visuals.css';
import './styles-aistudio.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

// Renderer-side failures that never reach React (event handlers, rejected promises) are reported
// once each so a recurring error cannot flood the log.
const reported = new Set<string>();
function reportRendererError(kind: string, detail: unknown) {
  const message = detail instanceof Error ? detail.message : String(detail);
  if (reported.has(message)) return;
  reported.add(message);
  (window as any).infinity
    ?.invoke('app:renderer-error', {
      kind,
      message,
      stack: detail instanceof Error ? detail.stack : undefined
    })
    .catch(() => {});
}

window.addEventListener('error', (event) => reportRendererError('window:error', event.error || event.message));
window.addEventListener('unhandledrejection', (event) => reportRendererError('window:unhandledrejection', event.reason));

// Report the first painted frame so the launcher's startup budget is measurable.
requestAnimationFrame(() => {
  (window as any).infinity
    ?.invoke('app:renderer-ready', performance.now())
    .catch(() => {});
});

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/heebo/hebrew-400.css';
import '@fontsource/heebo/hebrew-500.css';
import '@fontsource/heebo/hebrew-600.css';
import '@fontsource/heebo/hebrew-700.css';
import '@fontsource/heebo/latin-400.css';
import '@fontsource/heebo/latin-600.css';
import '@fontsource/suez-one/hebrew-400.css';
import '@fontsource/suez-one/latin-400.css';
import './styles.css';
import { App } from './App';
import { startUpdates } from './lib/updates';
import { startSync } from './data/sync';
import { getSession, onSession } from './data/session';
import { refreshPush } from './lib/push';

navigator.storage?.persist?.().catch(() => {});
document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

startUpdates();
if (getSession()) { startSync(); void refreshPush(); }
let started = !!getSession();
onSession(() => { if (!started && getSession()) { started = true; startSync(); } });

// A notification tapped while the app is open (service worker asks us to navigate)
navigator.serviceWorker?.addEventListener('message', e => {
  if (e.data?.type === 'open' && typeof e.data.url === 'string') location.href = e.data.url;
});

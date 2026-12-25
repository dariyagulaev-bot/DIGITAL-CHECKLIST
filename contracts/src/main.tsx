import { createRoot } from 'react-dom/client';
import '@fontsource-variable/heebo';
import './styles.css';
import { App } from './App';
import { boot } from './data/session';
import { initPlatform } from './platform';
import { applyTheme } from './screens/Settings';

applyTheme(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
void initPlatform().then(boot).then(() => createRoot(document.getElementById('root')!).render(<App />)).catch(e => { console.error(e); document.getElementById('root')!.textContent = `המערכת לא הצליחה להיפתח: ${e?.message ?? e}`; });

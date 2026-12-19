import '@fontsource-variable/oxanium/index.css';
import './ui/styles.css';
import { createRoot } from 'react-dom/client';
import { GameHost } from './host/GameHost.ts';
import { App } from './ui/App.tsx';

const host = new GameHost();
// For tuning from the browser console, e.g. `tiltball.config.ball.gravity = 400`.
Object.assign(window, { tiltball: host.engine });

createRoot(document.getElementById('root')!).render(<App host={host} />);

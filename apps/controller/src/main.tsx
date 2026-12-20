import '@fontsource-variable/oxanium/index.css';
import './ui/styles.css';
import { createStayAwake } from '@tiltball/client';
import { SCREEN } from '@tiltball/config';
import { createRoot } from 'react-dom/client';
import { Controller } from './session/Controller.ts';
import { App } from './ui/App.tsx';

// Safari ignores the viewport's zoom limits, so pinching has to be refused here.
document.addEventListener('gesturestart', (event) => event.preventDefault());

// Tilting alone doesn't count as using the phone, so keep the screen from locking.
createStayAwake(SCREEN.lockTimeoutMs).set(true);

createRoot(document.getElementById('root')!).render(<App controller={new Controller()} />);

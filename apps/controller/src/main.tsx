import '@fontsource-variable/oxanium/index.css';
import './ui/styles.css';
import { createRoot } from 'react-dom/client';
import { Controller } from './session/Controller.ts';
import { App } from './ui/App.tsx';

// Safari ignores the viewport's zoom limits, so pinching has to be refused here.
document.addEventListener('gesturestart', (event) => event.preventDefault());

createRoot(document.getElementById('root')!).render(<App controller={new Controller()} />);

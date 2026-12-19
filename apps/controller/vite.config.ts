import { NETWORK } from '@tiltball/config';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({ base: NETWORK.controllerPath, plugins: [react()] });

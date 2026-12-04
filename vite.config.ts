import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

// base './' damit die App auch aus einem Unterordner (GitHub Pages, Capacitor) läuft
export default defineConfig({
  base: './',
  plugins: [react()],
  // Versionsnummer aus package.json in der App anzeigen (Einstellungen)
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});

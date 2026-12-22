import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The only hosts the page may contact: itself, the local vision server and the MediaPipe models.
// This also stops MediaPipe from sending usage statistics to Google.
const CSP = "connect-src 'self' ws://127.0.0.1:8765 https://storage.googleapis.com/mediapipe-models/";

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), {
    name: 'csp',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    ],
  }],
  worker: { format: 'es' },
  server: { headers: { 'Content-Security-Policy': CSP } }, // the worker is a separate file in development
});

import { defineConfig } from 'vite';

const SERVER = process.env.VITE_SERVER_URL ?? 'http://localhost:3001';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    // Em desenvolvimento, o Socket.IO do servidor é acessado pela mesma origem do Vite.
    proxy: {
      '/socket.io': { target: SERVER, ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5273,
    // Escucha en todas las interfaces: asi puedes abrir el juego desde otro
    // equipo de la red local y probar el multijugador de verdad.
    host: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        /*
         * El juego salía en un solo archivo de 1,5 MB y Vite avisaba en cada
         * compilación. Con datos móviles eso es una espera larga, y desde que
         * la web se instala como app se nota más.
         *
         * Se parte por librería y no por pantalla a propósito: estas tres
         * casi nunca cambian, así que el navegador se las queda en caché y
         * una corrección del juego solo obliga a bajar el trozo pequeño, no
         * los 1,5 MB enteros.
         *
         * Three.js va aparte por ser la mayor con diferencia; Firebase,
         * porque solo hace falta al entrar en la cuenta.
         */
        manualChunks: {
          three: ['three'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});

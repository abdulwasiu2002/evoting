import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        },
        preserveSymlinks: true,
      },
      build: {
        chunkSizeWarningLimit: 700,
        rollupOptions: {
          output: {
            manualChunks: {
              'react-vendor': ['react', 'react-dom', 'react-router-dom'],
              'charts-vendor': ['recharts'],
              'pdf-vendor': ['jspdf', 'jspdf-autotable'],
              'supabase-vendor': ['@supabase/supabase-js'],
              'ui-vendor': ['lucide-react', 'framer-motion', 'react-datepicker', 'date-fns']
            }
          }
        }
      }
    };
});

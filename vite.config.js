import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// caminhos relativos: funciona em patr0cini.github.io/wegarden-manutencoes/
export default defineConfig({ plugins: [react()], base: './' });

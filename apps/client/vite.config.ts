import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  // build-android.ps1 sets the project path before building the WebView.
  define: {
    __PRIMIO_ANDROID__: Boolean(process.env.TAURI_ANDROID_PROJECT_PATH) || process.env.TAURI_ENV_PLATFORM === 'android',
  },
  server: { port: 1420, strictPort: true, host: '0.0.0.0' },
  clearScreen: false,
})

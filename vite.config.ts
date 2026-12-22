import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The server reads .env itself. If Vite watched it too, saving .env would reload
  // the page and throw away an interview in progress.
  envDir: false,
  // The interview room's chunk holds the ElevenLabs WebRTC client and is loaded on its own.
  build: { chunkSizeWarningLimit: 800 },
});

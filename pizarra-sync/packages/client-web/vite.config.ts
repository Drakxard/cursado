import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    // A-Frame ships a single prebundled module (~1.3 MB), loaded only on entry
    // to VR. Keep that explicit budget while splitting the regular board vendors.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const module = id.replaceAll("\\", "/");
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(module)) return "vendor-react";
          if (/\/node_modules\/konva\//.test(module)) return "vendor-konva";
          if (/\/node_modules\/(yjs|y-protocols|lib0)\//.test(module)) return "vendor-collaboration";
        },
      },
    },
  },
  server: { port: 5173, host: "127.0.0.1" },
  preview: { port: 5173, host: "127.0.0.1" },
  // `iwer` (the WebXR emulator) is only imported by src/vr/test-xr.ts, which the e2e suite pulls in
  // through the dev server at runtime — so Vite's startup scan never sees it. Without listing it
  // here, the first spec to import it makes Vite optimize the dependency mid-run and reload every
  // open page ("Execution context was destroyed" in whichever test is mid-flight). Dev-only.
  optimizeDeps: { include: ["iwer"] },
});

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import manifest from "./.project-status/manifest.json" with { type: "json" };
import { createPublicProjection } from "./packages/core/index.mjs";
import { localProjectView } from "./scripts/local-project-view.mjs";

// Bundle only the allowlisted public projection so a local/static preview is
// truthful even when no status API is attached. Private evidence locators and
// internal identities never enter the client bundle.
const bundledStatus = createPublicProjection(manifest, { now: manifest.audit.evidenceAsOf });

export default defineConfig({
  define: {
    __PROJECT_STATUS_FALLBACK__: JSON.stringify(bundledStatus),
  },
  build: {
    outDir: "dist/client",
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  server: {
    host: "0.0.0.0",
    // Retain Vite's defaults and protect raw data when this checkout is the project.
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.project-status/**", "**/.runglance/**"] },
    allowedHosts: ["terminal.local"],
    warmup: {
      clientFiles: ["./src/main.jsx"],
    },
  },
  preview: process.env.STATUSGLANCE_PROJECT_ROOT ? { host: "127.0.0.1", cors: false } : {},
  plugins: [react(), localProjectView(process.env.STATUSGLANCE_PROJECT_ROOT, process.env.STATUSGLANCE_SESSION_ID)],
});

import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function devCspPlugin(): Plugin {
  return {
    name: "meredian-dev-csp",
    apply: "serve",
    transformIndexHtml(html) {
      return html.replace(
        "connect-src 'self' https:;",
        "connect-src 'self' http://127.0.0.1:5173 ws://127.0.0.1:5173 https:;"
      ).replace(
        "script-src 'self';",
        "script-src 'self' 'unsafe-inline';"
      );
    }
  };
}

export default defineConfig({
  plugins: [react(), devCspPlugin()],
  base: "./",
  server: {
    port: 5173,
    strictPort: true
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
});

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const remote = "https://gh.space.gov.rw";

// The API generates the map token with referer `remote`; ArcGIS rejects it from any other Referer.
const gis = {
  target: remote,
  changeOrigin: true,
  secure: true,
  configure: (proxy) => {
    proxy.on("proxyReq", (proxyReq) => {
      proxyReq.setHeader("Referer", `${remote}/`);
      proxyReq.setHeader("Origin", remote);
    });
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    proxy: {
      "/portal": gis,
      "/server": gis,
      "/api/v1": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/api/rrms": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/api/hdm4": {
        target: "http://127.0.0.1:8001",
        changeOrigin: true,
      },
      "/uploads": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});

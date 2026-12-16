import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";
import ssrPlugin from "vite-ssr-components/plugin";

export default defineConfig(({ mode }) => {
  const isTest = process.env.VITEST === "true" || mode === "test";

  // Production builds use the Cloudflare `production` environment so
  // `wrangler deploy` gets the flattened config with the custom domain.
  if (!isTest && mode === "production" && !process.env.CLOUDFLARE_ENV) {
    process.env.CLOUDFLARE_ENV = "production";
  }

  return {
    plugins: isTest
      ? []
      : [
          cloudflare({
            // Share local bindings (D1/R2/DO) with the login worker in ../../ebichu.
            // From backend/ this resolves to D:\git\.ebichu-state.
            persistState: { path: "../../.ebichu-state" },
          }),
          ssrPlugin({
            hotReload: {
              ignore: ["./src/client/**/*.tsx"],
            },
          }),
          react(),
          tailwindcss(),
        ],
    resolve: {
      alias: {
        "@": path.resolve(path.resolve(), "./src/client"),
      },
    },
  };
});

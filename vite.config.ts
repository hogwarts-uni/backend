import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    cloudflare({
      // Share local bindings (D1/R2/DO) with the login worker in ../../ebichu.
      // From backend/ this resolves to D:\git\.ebichu-state.
      persistState: { path: "../../.ebichu-state" },
    }),
  ],
});

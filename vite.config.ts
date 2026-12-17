import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The end-to-end tests run on their own copy of the local database (GS_STATE), so they never touch
// the demo data used while developing.
const state = process.env.GS_STATE;

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ persistState: state ? { path: state } : true })],
});

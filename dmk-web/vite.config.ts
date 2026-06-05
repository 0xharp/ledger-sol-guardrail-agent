import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// The Solana signer needs Node polyfills (buffer/process/crypto) in the browser.
export default defineConfig({
  plugins: [react(), nodePolyfills()],
  server: { host: true }, // reachable from the Windows browser when run in WSL
});

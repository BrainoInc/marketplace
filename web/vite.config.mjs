import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [tailwind()],
  esbuild: { jsx: "automatic" },
  publicDir: false,
  // The build stages this folder inside Braino's web package, whose own
  // components import each other from "~".
  resolve: { alias: { "~": fileURLToPath(new URL("../app", import.meta.url)) } },
});

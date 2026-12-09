import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.js", "tests/**/*.test.js"],
    coverage: {
      provider: "v8",
      include: ["src/lib/engineering/**", "src/lib/survey/**", "src/lib/auth/**"],
    },
  },
});

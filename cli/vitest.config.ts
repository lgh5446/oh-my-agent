import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Mirror the "@cli/*" -> "./cli/*" path alias from the root tsconfig so
    // tests resolve cross-slice imports the same way the build (bun build,
    // which reads tsconfig paths) does. The config lives in cli/, so "@cli/"
    // maps to this directory. A regex prefix entry is used because an object
    // key of "@cli/" (trailing slash) does NOT match "@cli/io/chrome" under
    // Vite/rollup alias rules, which broke every cross-slice "@cli/..." import
    // (e.g. the commands/video slice → "Cannot find package '@cli/io/chrome'").
    alias: [
      {
        find: /^@cli\//,
        replacement: fileURLToPath(new URL("./", import.meta.url)),
      },
    ],
  },
  test: {
    setupFiles: ["./test/setup-install-context.ts"],
  },
});

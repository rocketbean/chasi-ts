/// <reference types="vitest" />
import { defineConfig} from 'vitest/config'
import { loadEnv } from 'vite'
import { resolve, dirname } from "node:path";

export default defineConfig({
  resolve: {},
  test: {
    exclude: ["dist", "node_modules", "src", "test/tests"],
    includeSource: ["src/types"],
    globals: true,
    environment: "node",
    // one process for the tests, also when the .env of this computer has CLUSTER=true
    env: { ...loadEnv("test", process.cwd() + "/test", ""), CLUSTER: "false" },
    testTimeout: 20000,
    typecheck: {
      enabled: false,
      ignoreSourceErrors: true,
      tsconfig: "tsconfig.json",
    },
  },
});
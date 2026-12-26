import { defineConfig } from "@playwright/test";

const defaultPort = 4322;
const minPort = 1;
const maxPort = 65_535;

const port = Number(process.env.PLAYWRIGHT_PORT ?? defaultPort);
if (!Number.isInteger(port) || port < minPort || port > maxPort) {
  throw new Error("PLAYWRIGHT_PORT must be a valid TCP port.");
}

export default defineConfig({
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        viewport: { height: 720, width: 1280 },
      },
    },
  ],
  testDir: "./tests/e2e",
  use: {
    baseURL: `http://localhost:${port}`,
  },
  webServer: {
    command: `sh -c 'if [ ! -f ./dist/server/entry.mjs ]; then vpr build; fi; exec env HOST=0.0.0.0 PORT=${port} node ./dist/server/entry.mjs'`,
    reuseExistingServer: (process.env.CI ?? "") === "",
    timeout: 120_000,
    url: `http://localhost:${port}`,
  },
});

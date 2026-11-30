import { fileURLToPath } from "node:url"
import { defineConfig, devices } from "@playwright/test"

// The demo page in the four desktop browsers (ADR-0007), with a fake microphone instead of a voice.
const chromium = {
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    // A fake audio output keeps the audio clock running without a sound device.
    "--disable-audio-output",
    `--use-file-for-fake-audio-capture=${fileURLToPath(new URL("e2e/hello.wav", import.meta.url))}`,
  ],
}

export default defineConfig({
  testDir: "e2e",
  // A cold dev server takes a while to hydrate the demo.
  timeout: 90_000,
  // On the 2-core runner, browsers in parallel starve each other's audio clock and live passes.
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 2 : 0,
  use: { baseURL: "http://localhost:5317/" },
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"], launchOptions: chromium } },
    {
      name: "edge",
      use: { ...devices["Desktop Edge"], channel: "msedge", launchOptions: chromium },
    },
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        // Firefox's fake microphone plays a tone, not a file.
        launchOptions: {
          firefoxUserPrefs: {
            "media.navigator.streams.fake": true,
            "media.navigator.permission.disabled": true,
          },
        },
      },
    },
    // WebKit stands in for Safari: the same engine, not the same browser.
    { name: "safari", use: { ...devices["Desktop Safari"], permissions: ["microphone"] } },
  ],
  webServer: {
    command: "pnpm docs:dev --port 5317 --strictPort",
    url: "http://localhost:5317/",
    reuseExistingServer: !process.env.CI,
  },
})

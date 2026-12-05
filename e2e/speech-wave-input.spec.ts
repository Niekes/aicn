import { expect, test } from "@playwright/test"

import { fakeEngine } from "./fake-engine"

test("shows a wave while dictating and puts the final text in the demo", async ({ page }) => {
  await page.addInitScript(fakeEngine)
  await page.goto("docs/components/speech-wave-input")
  const field = page.getByRole("tabpanel").getByLabel("Message")
  const mic = page.getByRole("button", { name: "Start dictation" })
  await expect(mic).toBeEnabled({ timeout: 60_000 })
  await field.fill("Note:")

  await mic.click()
  await page.getByRole("button", { name: "Download" }).click()
  await page.getByRole("button", { name: "Start dictation" }).click()
  // The wave moves once the microphone is heard: a slow fake microphone takes its time.
  const drawn = () =>
    page.locator("[data-slot=speech-wave] canvas").evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height)
      return data.some((value, index) => index % 4 === 3 && value > 0)
    })
  await expect.poll(drawn, { timeout: 15_000 }).toBe(true)
  // No live text: the field keeps its text while the reader speaks.
  await expect(field).toHaveValue("Note:")

  await page.getByRole("button", { name: "Stop dictation" }).click()
  await expect(field).toHaveValue("Note: Hello world.", { timeout: 5000 })
  await expect(page.locator("[data-slot=speech-wave]")).toHaveCount(0)
})

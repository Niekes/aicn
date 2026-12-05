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
  await expect(page.locator("[data-slot=speech-wave] canvas")).toBeVisible()
  // No live text: the field keeps its text while the reader speaks.
  await page.waitForTimeout(1500)
  await expect(field).toHaveValue("Note:")

  await page.getByRole("button", { name: "Stop dictation" }).click()
  await expect(field).toHaveValue("Note: Hello world.", { timeout: 5000 })
  await expect(page.locator("[data-slot=speech-wave]")).toHaveCount(0)
})

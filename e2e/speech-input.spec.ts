import { expect, test } from "@playwright/test"

import { fakeEngine } from "./fake-engine"

test("dictates into the demo from the microphone", async ({ page }) => {
  await page.addInitScript(fakeEngine)
  await page.goto("docs/components/speech-input")
  const field = page.getByRole("tabpanel").getByLabel("Message")
  const mic = page.getByRole("button", { name: "Start dictation" })
  // Enabled once the page has hydrated and the engine has been probed; a cold dev server is slow.
  await expect(mic).toBeEnabled({ timeout: 60_000 })
  await field.fill("Note:")

  await mic.click()
  await page.getByRole("button", { name: "Download" }).click()
  await page.getByRole("button", { name: "Start dictation" }).click()
  await expect(page.getByRole("button", { name: "Stop dictation" })).toBeVisible()
  await expect(field).toHaveValue("Note: Hello world.", { timeout: 5000 })

  await page.getByRole("button", { name: "Stop dictation" }).click()
  await expect(field).toHaveValue("Note: Hello world.")
  await expect(field).toBeEditable()
  await expect(field).toBeFocused()
})

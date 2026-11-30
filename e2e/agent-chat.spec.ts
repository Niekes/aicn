import { expect, test } from "@playwright/test"

// No model runs here: a worker stands in for it. Asked anything, it calls add_task;
// handed the tool's result, it answers.
function fakeModel() {
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    postMessage(data: { type: string; id?: number; messages?: { role: string }[] }) {
      const reply = (message: object) => setTimeout(() => this.onmessage?.({ data: message }), 10)
      if (data.type === "probe") reply({ type: "probe", supported: true, cached: false })
      if (data.type === "load") {
        reply({ type: "progress", progress: 0.5 })
        reply({ type: "ready" })
      }
      if (data.type === "generate") {
        const call = { name: "add_task", arguments: { title: "Call the bank", priority: "high" } }
        const text =
          data.messages!.at(-1)!.role === "tool"
            ? "Added the task."
            : `<tool_call>${JSON.stringify(call)}</tool_call>`
        reply({ type: "token", id: data.id, text })
        reply({ type: "done", id: data.id })
      }
    }
  }
  Object.assign(window, { Worker: FakeWorker })
}

test("the agent adds a task to the demo's list", async ({ page }) => {
  await page.addInitScript(fakeModel)
  await page.goto("docs/components/agent-chat")
  const preview = page.getByRole("tabpanel")
  // Shown once the page has hydrated and the engine has been probed; a cold dev server is slow.
  await preview.getByRole("button", { name: "Download" }).click({ timeout: 60_000 })

  await preview.getByLabel("Message").fill("Add a high-priority task to call the bank")
  await preview.getByLabel("Message").press("Enter")

  const tasks = preview.getByRole("list", { name: "Tasks" })
  await expect(tasks).toContainText("Call the bank")
  await expect(tasks).toContainText("high")
  await expect(preview.getByText("Added the task.")).toBeVisible()
  await expect(preview.locator("[data-slot=agent-chat-tool]")).toContainText("add_task")
})

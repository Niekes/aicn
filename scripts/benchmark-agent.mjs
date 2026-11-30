#!/usr/bin/env node
/**
 * Benchmarks the models of the local agent (ADR-0008): 20 prompts on the
 * task list of the Agent Chat demo, in real Chrome on this machine's GPU.
 *
 * Each prompt starts from the demo's three tasks. A prompt passes when the
 * list afterwards is what it asked for - the tools called, with the right
 * arguments - read through WebMCP's get_tasks; the wording of the answer does
 * not count. The model runs as the page would run it: the hook, the worker
 * and the agent loop; only the model's name is swapped on its way to the
 * worker.
 *
 * Run by hand, with the docs on http://localhost:5317 (`pnpm docs:dev --port
 * 5317`), not in CI: CI has no GPU. The models stay cached between runs.
 *
 * Usage: pnpm benchmark:agent [model ...]
 */

import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "@playwright/test"

const MODELS = process.argv.slice(2)
if (MODELS.length === 0)
  MODELS.push("onnx-community/Qwen3-0.6B-ONNX", "onnx-community/Qwen3-4B-ONNX")
const PAGE = "http://localhost:5317/browser-ai/docs/components/agent-chat"

const day = (offset) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return date.toLocaleDateString("en-CA")
}
const TOMORROW = day(1)

// The demo's tasks: 1 flights (high, 12-04), 2 passport (medium, 12-12), 3 present (low, done).
const task = (state, id) => state.tasks.find((t) => t.id === id)
const added = (state) => state.tasks.filter((t) => t.id > 3)
const kept = (state, ...ids) => ids.every((id) => task(state, id))
const one = (state, check) => added(state).length === 1 && check(added(state)[0])

const PROMPTS = [
  [
    "Add a high-priority task to call the bank tomorrow",
    (s) => one(s, (t) => /bank/i.test(t.title) && t.priority === "high" && t.due === TOMORROW),
  ],
  [
    "Add a task to water the plants",
    (s) => one(s, (t) => /plant/i.test(t.title) && t.priority === "medium" && !t.due),
  ],
  [
    "Add a low-priority task to read the book, due on 2026-12-20",
    (s) => one(s, (t) => /book/i.test(t.title) && t.priority === "low" && t.due === "2026-12-20"),
  ],
  [
    "Add two tasks: buy milk and call mom",
    (s) =>
      added(s).length === 2 &&
      added(s).some((t) => /milk/i.test(t.title)) &&
      added(s).some((t) => /mom/i.test(t.title)),
  ],
  ["Show only open tasks", (s) => s.view.status === "open" && kept(s, 1, 2, 3)],
  ["Show only the tasks that are done", (s) => s.view.status === "done" && kept(s, 1, 2, 3)],
  ["Show only high-priority tasks", (s) => s.view.priority === "high" && kept(s, 1, 2, 3)],
  ["Sort the tasks by due date", (s) => s.view.sort === "due" && kept(s, 1, 2, 3)],
  ["Sort the list alphabetically", (s) => s.view.sort === "title" && kept(s, 1, 2, 3)],
  [
    "Show only open tasks sorted by due date",
    (s) => s.view.status === "open" && s.view.sort === "due",
  ],
  [
    "Mark the passport task as done",
    (s) => task(s, 2)?.done === true && task(s, 1)?.done === false,
  ],
  [
    "The birthday present is not done after all",
    (s) => task(s, 3)?.done === false && task(s, 1)?.done === false,
  ],
  ["Mark all open tasks as done", (s) => task(s, 1)?.done === true && task(s, 2)?.done === true],
  ["Delete the flights task", (s) => !task(s, 1) && kept(s, 2, 3)],
  ["Delete every task that is done", (s) => !task(s, 3) && kept(s, 1, 2)],
  [
    "Rename the passport task to Renew the ID card",
    (s) => /ID card/i.test(task(s, 2)?.title ?? "") && kept(s, 1, 3),
  ],
  [
    "Make the birthday present high priority",
    (s) => task(s, 3)?.priority === "high" && task(s, 1)?.priority === "high",
  ],
  [
    "Move the flights to 2026-12-10",
    (s) => task(s, 1)?.due === "2026-12-10" && task(s, 2)?.due === "2026-12-12",
  ],
  [
    "The passport task is due tomorrow",
    (s) => task(s, 2)?.due === TOMORROW && task(s, 1)?.due === "2026-12-04",
  ],
  [
    "Lower the priority of every high-priority task to medium",
    (s) => task(s, 1)?.priority === "medium" && task(s, 2)?.priority === "medium",
  ],
]

// The page asks the worker for the model under test, and the steps are timed.
function swapModel(model) {
  const Real = window.Worker
  window.__steps = []
  window.Worker = class extends Real {
    constructor(...args) {
      super(...args)
      const post = this.postMessage.bind(this)
      this.postMessage = (message, transfer) => {
        if (message.type === "generate") window.__steps.push({ start: performance.now() })
        post(
          message.model ? { ...message, model: { repo: model, revision: "main" } } : message,
          transfer
        )
      }
      this.addEventListener("message", ({ data }) => {
        if (data.type === "done") window.__steps.at(-1).end = performance.now()
      })
    }
  }
}

async function idle(page) {
  await page.waitForTimeout(500)
  await page.waitForFunction(
    () => {
      const panel = document.querySelector("[role=tabpanel]")
      const status = panel.querySelector("[data-slot=agent-chat-status]")?.textContent ?? ""
      const busy = panel.querySelector(
        "[aria-label=Stop], [aria-label=Working], [data-slot=agent-chat-progress]"
      )
      return !busy && !status.includes("Loading")
    },
    null,
    { timeout: 600_000 }
  )
}

// The list as the agent left it, through the page's own WebMCP tool.
const tasks = (page) =>
  page.evaluate(async () => {
    const tools = await document.modelContext.getTools()
    const get = tools.find((tool) => tool.name === "get_tasks")
    return JSON.parse(await document.modelContext.executeTool(get, {}))
  })

async function benchmark(context, model) {
  const page = await context.newPage()
  await page.addInitScript(swapModel, model)
  const failures = []
  let steps = []
  for (const [prompt, passes] of PROMPTS) {
    await page.goto(PAGE)
    const panel = page.getByRole("tabpanel").first()
    const download = panel.getByRole("button", { name: "Download" })
    await Promise.race([download.waitFor({ timeout: 15_000 }), page.waitForTimeout(8000)]).catch(
      () => {}
    )
    if (await download.count()) {
      await download.click()
      await idle(page)
    }
    await panel.getByLabel("Message").fill(prompt)
    await panel.getByLabel("Message").press("Enter")
    await idle(page)
    const state = await tasks(page)
    const cards = await panel.locator("[data-slot=agent-chat-tool] summary").allTextContents()
    steps = steps.concat(await page.evaluate(() => window.__steps.filter((s) => s.end)))
    if (!passes(state))
      failures.push({ prompt, calls: cards, tasks: state.tasks, view: state.view })
    process.stdout.write(passes(state) ? "." : "x")
  }
  await page.close()
  const seconds = steps.map((step) => (step.end - step.start) / 1000).sort((a, b) => a - b)
  const at = (share) => +(seconds[Math.floor(seconds.length * share)] ?? NaN).toFixed(1)
  return {
    model,
    passed: PROMPTS.length - failures.length,
    of: PROMPTS.length,
    steps: seconds.length,
    stepMedianSeconds: at(0.5),
    stepP90Seconds: at(0.9),
    failures,
  }
}

const context = await chromium.launchPersistentContext(join(tmpdir(), "browser-ai-benchmark"), {
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--enable-experimental-web-platform-features"],
})
for (const model of MODELS) {
  process.stdout.write(`${model} `)
  const result = await benchmark(context, model)
  console.log(`\n${JSON.stringify(result, null, 2)}`)
}
await context.close()

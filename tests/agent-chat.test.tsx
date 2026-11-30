// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"
import { z } from "zod"

import { FakeWorker, stubBrowser, stubLanguageModel } from "./fakes"

const added = vi.fn()

async function chat(props: { model?: "small" | "large"; browserFallback?: boolean } = {}) {
  vi.resetModules()
  const { AgentChat } = await import("@/registry/new-york/ui/agent-chat")
  const { defineTool } = await import("@/registry/new-york/hooks/use-local-agent")
  const tools = [
    defineTool({
      name: "add_task",
      description: "Adds a task.",
      input: z.object({ title: z.string() }),
      execute: ({ title }) => added(title),
    }),
  ]
  render(<AgentChat tools={tools} {...props} />)
  return FakeWorker.last
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve)))
const field = () => screen.getByRole("textbox", { name: "Message" })

function type(text: string) {
  fireEvent.change(field(), { target: { value: text } })
}

// The worker generates these tokens for the step the chat asked last.
async function generate(worker: FakeWorker, text: string) {
  await settle()
  const { id } = worker.sent.filter((message) => message.type === "generate").at(-1)!
  worker.reply({ type: "token", id, text })
  return id
}

beforeEach(() => {
  stubBrowser()
  added.mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("AgentChat", () => {
  it("asks before it downloads the model, then shows the download", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: true, cached: false })
    expect(screen.getByText(/Download the model \(~580 MB\)\?/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Send" })).toHaveProperty("disabled", true)

    fireEvent.click(screen.getByRole("button", { name: "Download" }))
    expect(worker.sent.at(-1)).toMatchObject({ type: "load" })
    worker.reply({ type: "progress", progress: 0.42 })
    expect(screen.getByText("42%")).toBeTruthy()
  })

  it("shows what went wrong beside the download prompt", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: true, cached: false })
    fireEvent.click(screen.getByRole("button", { name: "Download" }))
    worker.reply({ type: "error", message: "Out of memory." })
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy()
    expect(screen.getByRole("alert").textContent).toBe("Out of memory.")
  })

  it("names the size of the large model", async () => {
    const worker = await chat({ model: "large" })
    worker.reply({ type: "probe", supported: true, cached: false })
    expect(screen.getByText(/Download the model \(~2\.8 GB\)\?/)).toBeTruthy()
  })

  it("answers with Chrome's model while it offers the download", async () => {
    stubLanguageModel()
    const worker = await chat({ browserFallback: true })
    worker.reply({ type: "probe", supported: true, cached: false })
    await settle()
    expect(screen.getByRole("status").textContent).toMatch(/Chrome's built-in model/)
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Download" }))
    worker.reply({ type: "progress", progress: 0.3 })
    expect(screen.getByText("30%")).toBeTruthy()
    expect(screen.getByRole("status").textContent).toMatch(/Chrome's built-in model/)
  })

  it("says where the agent cannot run", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: false, cached: false })
    await settle()
    expect(screen.getByRole("status").textContent).toMatch(/needs a desktop computer/)
  })

  it("sends with Enter, shows the tool call as a card and the answer", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: true, cached: true })
    type("Add a task")
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true })
    expect(worker.sent).toHaveLength(1)
    fireEvent.keyDown(field(), { key: "Enter" })
    expect((field() as HTMLTextAreaElement).value).toBe("")
    expect(screen.getByRole("status").textContent).toBe("Loading the model…")
    worker.reply({ type: "ready" })
    expect(screen.getByLabelText("Working")).toBeTruthy()

    const id = await generate(
      worker,
      '<tool_call>{"name": "add_task", "arguments": {"title": "A"}}</tool_call>'
    )
    worker.reply({ type: "done", id })
    await generate(worker, "Added it.")
    const card = screen.getByText("add_task").closest("details")!
    expect(card.textContent).toContain('"title": "A"')
    expect(card.querySelector("[aria-label=Done]")).toBeTruthy()
    expect(screen.getByText("Added it.")).toBeTruthy()
    expect(screen.queryByLabelText("Working")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Stop" }))
    expect(worker.sent.at(-1)).toEqual({ type: "stop" })
  })

  it("marks a tool call that failed, and starts a new chat", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: true, cached: true })
    expect(screen.getByRole("button", { name: "New chat" })).toHaveProperty("disabled", true)
    type("Add a task")
    fireEvent.submit(field().closest("form")!)
    worker.reply({ type: "ready" })
    const id = await generate(worker, '<tool_call>{"name": "nope", "arguments": {}}</tool_call>')
    worker.reply({ type: "done", id })
    await settle()
    expect(screen.getByLabelText("Failed")).toBeTruthy()
    worker.reply({ type: "done", id: worker.sent.at(-1)!.id })
    await settle()

    fireEvent.click(screen.getByRole("button", { name: "New chat" }))
    expect(screen.queryByText("Add a task")).toBeNull()
  })

  it("shows what went wrong as an alert", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: true, cached: true })
    type("Hi")
    fireEvent.submit(field().closest("form")!)
    worker.reply({ type: "error", message: "Out of memory." })
    await settle()
    expect(screen.getByRole("alert").textContent).toBe("Out of memory.")
  })

  it("sends nothing empty", async () => {
    const worker = await chat()
    worker.reply({ type: "probe", supported: true, cached: true })
    fireEvent.submit(field().closest("form")!)
    expect(worker.sent).toHaveLength(1)
  })

  it("says that Chrome's model answers in the browser fallback", async () => {
    stubLanguageModel()
    const worker = await chat({ browserFallback: true })
    worker.reply({ type: "probe", supported: false, cached: false })
    await settle()
    expect(screen.getByRole("status").textContent).toMatch(
      /Chrome's built-in model.*stays on your device/
    )
  })
})

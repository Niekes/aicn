// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"
import { z } from "zod"

import { FakeWorker, stubBrowser, stubLanguageModel } from "./fakes"

const added = vi.fn()

async function load() {
  vi.resetModules()
  const module = await import("@/registry/new-york/hooks/use-local-agent")
  const tools = [
    module.defineTool({
      name: "add_task",
      description: "Adds a task.",
      input: z.object({ title: z.string() }),
      execute: ({ title }) => added(title),
    }),
  ]
  return { ...module, tools }
}

// Lets the agent loop run on: tool calls, the next step, the worker's next message.
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve)))

// The worker generates these tokens for the step the hook asked last.
async function generate(worker: FakeWorker, ...tokens: string[]) {
  await settle()
  const request = worker.sent.filter((message) => message.type === "generate").at(-1)!
  for (const text of tokens) worker.reply({ type: "token", id: request.id, text })
  worker.reply({ type: "done", id: request.id })
  await settle()
  return request as unknown as {
    id: number
    messages: { role: string; content: string }[]
    tools: object[]
  }
}

// A hook whose model is downloaded, the first message of which loads it.
async function downloaded(options: { instructions?: string } = {}) {
  const { useLocalAgent, tools } = await load()
  const hook = renderHook(() => useLocalAgent({ tools, ...options }))
  FakeWorker.last.reply({ type: "probe", supported: true, cached: true })
  return { ...hook, worker: FakeWorker.last }
}

async function sent(text: string, options: { instructions?: string } = {}) {
  const hook = await downloaded(options)
  act(() => hook.result.current.send(text))
  hook.worker.reply({ type: "ready" })
  return hook
}

beforeEach(() => {
  stubBrowser()
  added.mockReset().mockReturnValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("useLocalAgent", () => {
  it.each([
    ["a desktop", {}, false],
    ["an Android phone", { userAgent: "Mozilla/5.0 (Linux; Android 16) Mobile" }, true],
    ["an iPad, which calls itself a Mac", { maxTouchPoints: 5 }, true],
  ])("asks whether the engine runs on %s, with its model", async (_, agent, mobile) => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Macintosh)",
      maxTouchPoints: 0,
      ...agent,
    })
    const { useLocalAgent, tools, AGENT_MODELS } = await load()
    renderHook(() => useLocalAgent({ tools }))
    const { repo, revision } = AGENT_MODELS.small
    expect(FakeWorker.last.sent).toEqual([{ type: "probe", model: { repo, revision }, mobile }])
  })

  it("runs the large model if the page asks for it", async () => {
    const { useLocalAgent, tools, AGENT_MODELS } = await load()
    renderHook(() => useLocalAgent({ tools, model: "large" }))
    const { repo, revision } = AGENT_MODELS.large
    expect(FakeWorker.last.sent[0]).toMatchObject({ model: { repo, revision } })
  })

  it("says so where the browser cannot run the engine", async () => {
    const { useLocalAgent, tools } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools }))
    expect(result.current.status).toBe("checking")
    FakeWorker.last.reply({ type: "probe", supported: false, cached: false })
    await settle()
    expect(result.current).toMatchObject({ status: "unsupported", browser: false })
  })

  it("downloads the model only once asked to, and reports how far it got", async () => {
    const { useLocalAgent, tools, AGENT_MODELS } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools }))
    FakeWorker.last.reply({ type: "probe", supported: true, cached: false })
    expect(result.current.status).toBe("not-downloaded")
    act(() => result.current.send("Hello"))
    expect(FakeWorker.last.sent).toHaveLength(1)

    act(() => result.current.download())
    const { repo, revision } = AGENT_MODELS.small
    expect(FakeWorker.last.sent.at(-1)).toEqual({ type: "load", model: { repo, revision } })
    FakeWorker.last.reply({ type: "progress", progress: 0.25 })
    expect(result.current).toMatchObject({ status: "downloading", progress: 0.25 })
    FakeWorker.last.reply({ type: "ready" })
    expect(result.current.status).toBe("ready")
  })

  it("calls a tool, hands back its result and streams the answer", async () => {
    added.mockReturnValue({ id: 1 })
    const { result, worker } = await sent("Add a task to call the bank")
    expect(result.current.status).toBe("running")

    const first = await generate(
      worker,
      '<tool_call>{"name": "add_task", ',
      '"arguments": {"title": "Call the bank"}}</tool_call>'
    )
    expect(first.messages[0].role).toBe("system")
    expect(first.messages[0].content).toMatch(/You control a web page.*Today is \w+day, \d{4}-/)
    expect(first.messages[1]).toEqual({ role: "user", content: "Add a task to call the bank" })
    expect(first.tools).toEqual([
      {
        type: "function",
        function: expect.objectContaining({
          name: "add_task",
          description: "Adds a task.",
          parameters: expect.objectContaining({ required: ["title"] }),
        }),
      },
    ])
    expect(added).toHaveBeenCalledWith("Call the bank")

    const second = await generate(worker, "Added ", "it.")
    expect(second.messages.slice(-2)).toEqual([
      { role: "assistant", content: expect.stringContaining("add_task") },
      { role: "tool", content: '{"id":1}' },
    ])
    expect(result.current.status).toBe("ready")
    expect(result.current.messages).toEqual([
      { id: expect.any(Number), role: "user", text: "Add a task to call the bank" },
      {
        id: expect.any(Number),
        role: "tool",
        name: "add_task",
        input: { title: "Call the bank" },
        state: "done",
        result: '{"id":1}',
      },
      { id: expect.any(Number), role: "assistant", text: "Added it." },
    ])
  })

  it("starts its prompt with the page's instructions", async () => {
    const { worker } = await sent("Hi", { instructions: "You manage a task list." })
    const request = await generate(worker, "Hello.")
    expect(request.messages[0].content).toMatch(/^You manage a task list\. Always call a tool/)
  })

  it("never shows thinking, nor a tool call while it streams", async () => {
    const { result, worker } = await sent("Hi")
    await settle()
    const { id } = worker.sent.at(-1)!
    worker.reply({ type: "token", id, text: '<think>Hmm</think>Sure. <tool_call>{"na' })
    expect(result.current.messages.at(-1)).toMatchObject({ role: "assistant", text: "Sure." })
    worker.reply({
      type: "token",
      id,
      text: 'me": "add_task", "arguments": {"title": "A"}}</tool_call>',
    })
    worker.reply({ type: "done", id })
    await generate(worker, "Done.")
    expect(result.current.messages.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
    ])
  })

  it.each([
    [
      "arguments that do not fit",
      '{"name": "add_task", "arguments": {"title": 3}}',
      /Invalid arguments/,
    ],
    [
      "a tool that is not there",
      '{"name": "delete_all", "arguments": {}}',
      /There is no tool "delete_all"/,
    ],
    ["a call that is not JSON", "{name: add_task}", /not valid JSON: \{name: add_task\}/],
  ])("sends %s back to the model as an error", async (_, call, error) => {
    const { result, worker } = await sent("Add a task")
    await generate(worker, `<tool_call>${call}</tool_call>`)
    const retry = await generate(worker, "Sorry.")
    expect(JSON.parse(retry.messages.at(-1)!.content).error).toMatch(error)
    expect(result.current.messages[1]).toMatchObject({ role: "tool", state: "failed" })
    expect(added).not.toHaveBeenCalled()
  })

  it("sends a tool that throws back as an error", async () => {
    added.mockImplementation(() => {
      throw new Error("The list is full.")
    })
    const { worker } = await sent("Add a task")
    await generate(
      worker,
      '<tool_call>{"name": "add_task", "arguments": {"title": "A"}}</tool_call>'
    )
    const retry = await generate(worker, "The list is full.")
    expect(retry.messages.at(-1)).toEqual({
      role: "tool",
      content: '{"error":"The list is full."}',
    })
  })

  it("gives up after five steps without an answer", async () => {
    const { result, worker } = await sent("Add tasks forever")
    for (let step = 0; step < 5; step++)
      await generate(
        worker,
        '<tool_call>{"name": "add_task", "arguments": {"title": "A"}}</tool_call>'
      )
    expect(worker.sent.filter((m) => m.type === "generate")).toHaveLength(5)
    expect(added).toHaveBeenCalledTimes(5)
    expect(result.current).toMatchObject({
      status: "ready",
      error: "Stopped after 5 steps without an answer.",
    })
  })

  it("stops: the calls of the stopped step do not run", async () => {
    const { result, worker } = await sent("Add a task")
    await settle()
    const { id } = worker.sent.at(-1)!
    worker.reply({
      type: "token",
      id,
      text: '<tool_call>{"name": "add_task", "arguments": {"title": "A"}}</tool_call>',
    })
    act(() => result.current.stop())
    expect(worker.sent.at(-1)).toEqual({ type: "stop" })
    worker.reply({ type: "token", id, text: "more" })
    worker.reply({ type: "done", id })
    await settle()
    expect(added).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ status: "ready", error: undefined })
    expect(worker.sent.filter((m) => m.type === "generate")).toHaveLength(1)
  })

  it("stops while the model loads", async () => {
    const { result, worker } = await downloaded()
    act(() => result.current.send("Hi"))
    expect(result.current.status).toBe("loading")
    act(() => result.current.stop())
    worker.reply({ type: "ready" })
    await settle()
    expect(worker.sent.some((m) => m.type === "generate")).toBe(false)
    expect(result.current.status).toBe("ready")
  })

  it("ignores Stop when it is not answering, and an empty message", async () => {
    const { result, worker } = await downloaded()
    act(() => result.current.stop())
    act(() => result.current.send("   "))
    expect(worker.sent.map((m) => m.type)).toEqual(["probe"])
  })

  it("answers one conversation at a time on the page", async () => {
    const { useLocalAgent, tools } = await load()
    const one = renderHook(() => useLocalAgent({ tools }))
    const other = renderHook(() => useLocalAgent({ tools }))
    FakeWorker.last.reply({ type: "probe", supported: true, cached: true })
    act(() => one.result.current.send("Hi"))
    expect(other.result.current.status).toBe("busy")
    act(() => other.result.current.send("Hello"))
    expect(other.result.current.messages).toEqual([])
    act(() => other.result.current.stop())
    expect(FakeWorker.last.sent.some((m) => m.type === "stop")).toBe(false)
  })

  it("stays loading while the cached model reports progress, and goes back to downloaded", async () => {
    const { result, worker } = await downloaded()
    act(() => result.current.send("Hi"))
    worker.reply({ type: "progress", progress: 0.5 })
    expect(result.current.status).toBe("loading")
    worker.reply({ type: "error", message: "Out of memory." })
    await settle()
    expect(result.current).toMatchObject({ status: "downloaded", error: "Out of memory." })
  })

  it("goes back to where it stood when the model fails to load", async () => {
    const { result, worker } = await downloaded()
    act(() => result.current.send("Hi"))
    expect(worker.sent.at(-1)).toMatchObject({ type: "load" })
    worker.reply({ type: "error", message: "Out of memory." })
    await settle()
    expect(result.current).toMatchObject({ status: "downloaded", error: "Out of memory." })
  })

  it("reports a generation that fails", async () => {
    const { result, worker } = await sent("Hi")
    await settle()
    worker.reply({ type: "error", message: "Device lost." })
    await settle()
    expect(result.current).toMatchObject({ status: "ready", error: "Device lost." })
  })

  it("drops tokens of a generation that is gone", async () => {
    const { result, worker } = await sent("Hi")
    worker.reply({ type: "token", id: 99, text: "stale" })
    await generate(worker, "Hello.")
    expect(result.current.messages.at(-1)).toMatchObject({ text: "Hello." })
  })

  it("starts a new conversation, and forgets the old one", async () => {
    const { result, worker } = await sent("Hi")
    await generate(worker, "Hello.")
    act(() => result.current.reset())
    expect(result.current.messages).toEqual([])
    act(() => result.current.send("Again"))
    const request = await generate(worker, "Hello again.")
    expect(request.messages.slice(1)).toEqual([{ role: "user", content: "Again" }])
  })

  it("keeps the conversation while it runs, and drops it when it goes away", async () => {
    const { result, worker, unmount } = await sent("Hi")
    act(() => result.current.reset())
    expect(result.current.messages).toHaveLength(1)
    unmount()
    expect(worker.sent.at(-1)).toEqual({ type: "stop" })
  })
})

describe("useLocalAgent with WebMCP", () => {
  const registerTool = vi.fn()

  beforeEach(() => {
    registerTool.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(document, "modelContext", {
      value: { registerTool },
      configurable: true,
    })
  })

  afterEach(() => {
    delete (document as { modelContext?: unknown }).modelContext
  })

  it("registers the tools for agents of the browser, until it goes away", async () => {
    const { useLocalAgent, tools } = await load()
    const { unmount } = renderHook(() => useLocalAgent({ tools, webmcp: true }))
    const [tool, { signal }] = registerTool.mock.calls[0]
    expect(tool).toMatchObject({
      name: "add_task",
      description: "Adds a task.",
      inputSchema: expect.objectContaining({ required: ["title"] }),
    })
    await tool.execute({ title: "From outside" })
    expect(added).toHaveBeenCalledWith("From outside")
    await expect(tool.execute({ title: 1 })).rejects.toThrow()

    unmount()
    expect(signal.aborted).toBe(true)
  })

  it("leaves the page's agent working when the browser refuses a tool", async () => {
    registerTool.mockRejectedValue(new Error("NotAllowedError"))
    const { useLocalAgent, tools } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools, webmcp: true }))
    await settle()
    expect(result.current.status).toBe("checking")
  })

  it("registers nothing unless asked to", async () => {
    const { useLocalAgent, tools } = await load()
    renderHook(() => useLocalAgent({ tools }))
    expect(registerTool).not.toHaveBeenCalled()
  })

  it("skips quietly where the browser has no WebMCP", async () => {
    delete (document as { modelContext?: unknown }).modelContext
    const { useLocalAgent, tools } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools, webmcp: true }))
    expect(result.current.status).toBe("checking")
  })
})

describe("useLocalAgent with the browser fallback", () => {
  async function unsupported(browserFallback = true) {
    const { useLocalAgent, tools } = await load()
    const hook = renderHook(() => useLocalAgent({ tools, browserFallback }))
    FakeWorker.last.reply({ type: "probe", supported: false, cached: false })
    await settle()
    return hook
  }

  it("answers with the browser's model where the engine cannot run", async () => {
    const { create, session } = stubLanguageModel()
    const { result } = await unsupported()
    expect(result.current).toMatchObject({ status: "browser-fallback", browser: true })

    session.prompt
      .mockResolvedValueOnce([
        { type: "text", value: "On it." },
        { type: "tool-call", value: { callId: "c1", name: "add_task", arguments: { title: "A" } } },
      ])
      .mockResolvedValueOnce([
        { type: "tool-call", value: { callId: "c2", name: "add_task", arguments: {} } },
      ])
      .mockResolvedValueOnce([{ type: "text", value: "Added it." }])
    act(() => result.current.send("Add a task"))
    await settle()

    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0]).toMatchObject({
      expectedOutputs: [{ type: "text" }, { type: "tool-call" }],
      initialPrompts: [{ role: "system", content: expect.stringContaining("Today is") }],
      tools: [{ name: "add_task", description: "Adds a task.", inputSchema: expect.any(Object) }],
    })
    expect(session.prompt.mock.calls[0][0]).toBe("Add a task")
    const [[success]] = session.prompt.mock.calls[1][0].map(
      (m: { content: unknown[] }) => m.content
    )
    expect(success).toMatchObject({
      type: "tool-response",
      value: {
        init: { callId: "c1", name: "add_task", result: [{ type: "object", value: "Done." }] },
      },
    })
    const [[failure]] = session.prompt.mock.calls[2][0].map(
      (m: { content: unknown[] }) => m.content
    )
    expect(failure.value.init).toMatchObject({
      callId: "c2",
      errorMessage: expect.stringMatching(/Invalid/),
    })
    expect(result.current.messages.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "tool",
      "assistant",
    ])
    expect(result.current.status).toBe("browser-fallback")
  })

  it("answers with the browser's model until the engine's is downloaded, then with the engine", async () => {
    const { session } = stubLanguageModel()
    const { useLocalAgent, tools, AGENT_MODELS } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools, browserFallback: true }))
    FakeWorker.last.reply({ type: "probe", supported: true, cached: false })
    await settle()
    expect(result.current).toMatchObject({
      status: "browser-fallback",
      browser: true,
      engine: "not-downloaded",
    })

    session.prompt
      .mockResolvedValueOnce([
        { type: "tool-call", value: { callId: "c1", name: "add_task", arguments: { title: "A" } } },
      ])
      .mockResolvedValueOnce([{ type: "text", value: "Added it." }])
    act(() => result.current.send("Add a task"))
    await settle()
    expect(added).toHaveBeenCalledWith("A")

    act(() => result.current.download())
    const { repo, revision } = AGENT_MODELS.small
    expect(FakeWorker.last.sent.at(-1)).toEqual({ type: "load", model: { repo, revision } })
    FakeWorker.last.reply({ type: "progress", progress: 0.5 })
    expect(result.current).toMatchObject({
      status: "browser-fallback",
      engine: "downloading",
      progress: 0.5,
    })

    // Once the model is ready, the engine takes the next message, and the conversation so far.
    FakeWorker.last.reply({ type: "ready" })
    expect(result.current).toMatchObject({ status: "ready", browser: false, engine: "ready" })
    act(() => result.current.send("Thanks"))
    const request = await generate(FakeWorker.last, "You are welcome.")
    expect(request.messages.slice(1)).toEqual([
      { role: "user", content: "Add a task" },
      {
        role: "assistant",
        content: '<tool_call>\n{"name":"add_task","arguments":{"title":"A"}}\n</tool_call>',
      },
      { role: "tool", content: '"Done."' },
      { role: "assistant", content: "Added it." },
      { role: "user", content: "Thanks" },
    ])
  })

  it("does not download the browser's model where the engine can run", async () => {
    stubLanguageModel("downloadable")
    const { useLocalAgent, tools } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools, browserFallback: true }))
    FakeWorker.last.reply({ type: "probe", supported: true, cached: false })
    await settle()
    expect(result.current).toMatchObject({ status: "not-downloaded", browser: false })
  })

  it("leaves the engine to answer once its model is cached", async () => {
    stubLanguageModel()
    const { useLocalAgent, tools } = await load()
    const { result } = renderHook(() => useLocalAgent({ tools, browserFallback: true }))
    FakeWorker.last.reply({ type: "probe", supported: true, cached: true })
    await settle()
    expect(result.current).toMatchObject({ status: "downloaded", browser: false })
  })

  it("drops the browser's session when stopped", async () => {
    const { session } = stubLanguageModel()
    const { result } = await unsupported()
    session.prompt.mockImplementation(
      (_: unknown, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("Aborted")))
        )
    )
    act(() => result.current.send("Hi"))
    await settle()
    act(() => result.current.stop())
    await settle()
    expect(session.destroy).toHaveBeenCalled()
    expect(result.current).toMatchObject({ status: "browser-fallback", error: undefined })
  })

  it("downloads the browser's model once asked to", async () => {
    const { create } = stubLanguageModel("downloadable")
    const { result } = await unsupported()
    expect(result.current.status).toBe("not-downloaded")

    let finish = () => {}
    create.mockImplementationOnce(async ({ monitor }) => {
      const target = new EventTarget()
      monitor!(target)
      target.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 0.5 }))
      await new Promise<void>((resolve) => (finish = resolve))
      return { prompt: vi.fn(), destroy: vi.fn() }
    })
    act(() => result.current.download())
    await settle()
    expect(result.current).toMatchObject({ status: "downloading", progress: 0.5 })
    await act(async () => finish())
    await settle()
    expect(result.current.status).toBe("browser-fallback")
  })

  it("says what went wrong when the browser's download fails", async () => {
    const { create } = stubLanguageModel("downloadable")
    const { result } = await unsupported()
    create.mockRejectedValueOnce(new Error("Not enough space."))
    act(() => result.current.download())
    await settle()
    expect(result.current).toMatchObject({ status: "not-downloaded", error: "Not enough space." })
  })

  it.each([
    ["the page did not turn it on", "available", false],
    ["the browser's model cannot call tools", "unavailable", true],
  ])("stays unsupported where %s", async (_, availability, browserFallback) => {
    stubLanguageModel(availability)
    const { result } = await unsupported(browserFallback)
    expect(result.current).toMatchObject({ status: "unsupported", browser: false })
  })

  it("stays unsupported where the browser rejects the tool options", async () => {
    stubLanguageModel()
    ;(
      globalThis as unknown as { LanguageModel: { availability: () => Promise<never> } }
    ).LanguageModel.availability = () => Promise.reject(new TypeError("tool-call"))
    const { result } = await unsupported()
    expect(result.current.status).toBe("unsupported")
  })
})

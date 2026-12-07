"use client"

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { z } from "zod"

/** A model the agent runs: Qwen3 in ONNX with q4f16 weights, pinned to one revision (ADR-0010). */
export type AgentModel = {
  /** The repository on Hugging Face. */
  repo: string
  /** The commit of the repository the agent loads. */
  revision: string
  /** The download, in bytes. */
  size: number
  license: string
  /** Prompts of `scripts/benchmark-agent.mjs` it gets right, of 20. */
  passed: number
  /** The median time of one step, in seconds, in Chrome on an Apple M-series GPU. */
  stepSeconds: number
  /** When a page should pick it. */
  use: string
}

/** The models of the agent, by role; the page picks one with `model`, the small one by default. */
export const AGENT_MODELS = {
  small: {
    repo: "onnx-community/Qwen3-0.6B-ONNX",
    revision: "79346d370dfae34801d26993fda9ae2372900fd0",
    size: 583375674,
    license: "Apache-2.0",
    passed: 5,
    stepSeconds: 1.4,
    use: "The default: a small download and quick steps, but it gets most changes to existing items wrong.",
  },
  large: {
    repo: "onnx-community/Qwen3-4B-ONNX",
    revision: "ca652ef636e8b121ff4a1607c37ab578cb866987",
    size: 2846504830,
    license: "Apache-2.0",
    passed: 12,
    stepSeconds: 5.7,
    use: "Where the change must be right more than quick, on a desktop GPU with several GB of memory.",
  },
} satisfies Record<string, AgentModel>

// A message runs at most this many steps before the agent gives up on an answer.
const MAX_STEPS = 5

/** Where the engine of the page and the conversation of a hook stand. */
export type LocalAgentStatus =
  | "checking"
  | "unsupported"
  | "browser-fallback"
  | "not-downloaded"
  | "downloaded"
  | "downloading"
  | "loading"
  | "ready"
  | "busy"
  | "running"

/** An action the page offers the agent: a name, what it does, its input and what runs it. */
export type AgentTool<Schema extends z.ZodType = z.ZodType> = {
  /** The name the model calls it by, such as `add_task`. */
  name: string
  /** What it does and when to use it, for the model. */
  description: string
  /** The input it takes; the model's arguments are checked against it before `execute`. */
  input: Schema
  /** Runs the tool; what it returns goes back to the model as JSON. */
  execute(input: z.output<Schema>): unknown
}

/** A tool, with its input typed from its schema. */
export function defineTool<Schema extends z.ZodType>(tool: AgentTool<Schema>) {
  return tool
}

/** A message of the conversation, as the chat shows it. */
export type AgentMessage =
  | { id: number; role: "user" | "assistant"; text: string }
  | {
      id: number
      role: "tool"
      name: string
      input: unknown
      state: "running" | "done" | "failed"
      /** What went back to the model, as JSON. */
      result?: string
    }

type Draft = AgentMessage extends infer M ? (M extends AgentMessage ? Omit<M, "id"> : never) : never

type EngineStatus = Exclude<LocalAgentStatus, "browser-fallback" | "busy" | "running">
// The browser's own model, as `LanguageModel.availability()` names where it stands.
type Nano = "unavailable" | "downloadable" | "downloading" | "available"

type Shared = {
  engine: EngineStatus
  nano: Nano
  progress: number
  error?: string | undefined
  // The hook whose conversation runs; one at a time on the page.
  running?: string | undefined
  chats: Record<string, AgentMessage[]>
}

type Call = { callId?: string | undefined; name: string; arguments: unknown }
type Result = {
  callId?: string | undefined
  name: string
  content: string
  result?: unknown
  error?: string
}
type Reply = { answer: string; calls: Call[] }
type Input = { text: string } | { results: Result[] }
type Turn = {
  owner: string
  tools: AgentTool[]
  instructions?: string | undefined
  browser: boolean
  signal: AbortSignal
  onText: (answer: string) => void
}

let shared: Shared = { engine: "checking", nano: "unavailable", progress: 0, chats: {} }
let worker: Worker | undefined
let model: { repo: string; revision: string } = AGENT_MODELS.small
const listeners = new Set<() => void>()
const snapshot = () => shared
const EMPTY: AgentMessage[] = []

function update(next: Partial<Shared>) {
  shared = { ...shared, ...next }
  for (const listener of listeners) listener()
}

let ids = 0

function post(owner: string, message: Draft) {
  const id = ++ids
  const chat = [...(shared.chats[owner] ?? []), { ...message, id } as AgentMessage]
  update({ chats: { ...shared.chats, [owner]: chat } })
  return id
}

function edit(owner: string, id: number, change: Partial<AgentMessage>) {
  const chat = shared.chats[owner]?.map((m) =>
    m.id === id ? ({ ...m, ...change } as AgentMessage) : m
  )
  if (chat) update({ chats: { ...shared.chats, [owner]: chat } })
}

// What the model may send: a field with a default is optional.
const schemaOf = (input: z.ZodType) => z.toJSONSchema(input, { io: "input" })

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function prompt(instructions = "You control a web page through tools.") {
  const today = new Date()
  const date = today.toLocaleDateString("en-CA")
  const weekday = today.toLocaleDateString("en-US", { weekday: "long" })
  return [
    instructions,
    "Always call a tool to change the page; never just describe a change.",
    "Call a tool to read the page before you answer about it. Answer briefly.",
    `Today is ${weekday}, ${date}.`,
  ].join(" ")
}

// Qwen thinks in <think>, which the template turns off and the chat never shows, and calls
// tools in <tool_call>; while it streams, a call still open is hidden too.
const THINK = /<think>[\s\S]*?(?:<\/think>|$)/g
const CALL = /<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g

function parse(raw: string): Reply {
  const text = raw.replace(THINK, "")
  const calls = Array.from(text.matchAll(CALL), ([, body]) => {
    try {
      const { name, arguments: input } = JSON.parse(body!)
      return { name: String(name), arguments: input }
    } catch {
      return { name: "", arguments: body!.trim() }
    }
  })
  return { answer: text.replace(CALL, "").trim(), calls }
}

// The engine: the model in the worker, which takes the whole conversation every step.
const histories = new Map<string, { role: string; content: string }[]>()
let generation:
  | {
      id: number
      raw: string
      onText: (answer: string) => void
      resolve: (raw: string) => void
      reject: (error: Error) => void
    }
  | undefined
let requests = 0

// The conversation as the engine's chat template takes it, whichever engine answered.
function remember(owner: string, input: Input) {
  const history = histories.get(owner) ?? []
  histories.set(owner, history)
  if ("text" in input) history.push({ role: "user", content: input.text })
  else for (const { content } of input.results) history.push({ role: "tool", content })
  return history
}

function workerStep(turn: Turn, input: Input) {
  const history = remember(turn.owner, input)
  const tools = turn.tools.map(({ name, description, input: schema }) => ({
    type: "function",
    function: { name, description, parameters: schemaOf(schema) },
  }))
  return new Promise<Reply>((resolve, reject) => {
    const id = ++requests
    const done = (raw: string) => {
      history.push({ role: "assistant", content: raw })
      resolve(parse(raw))
    }
    generation = { id, raw: "", onText: turn.onText, resolve: done, reject }
    const messages = [{ role: "system", content: prompt(turn.instructions) }, ...history]
    worker!.postMessage({ type: "generate", id, messages, tools })
  })
}

// The browser fallback: Chrome's built-in model, whose session keeps the conversation.
type Content =
  | { type: "text"; value: string }
  | { type: "tool-call"; value: { callId: string; name: string; arguments: unknown } }
type Session = {
  prompt(input: unknown, options: { signal: AbortSignal }): Promise<Content[]>
  destroy(): void
}
type LanguageModelClass = {
  availability(options: object): Promise<Nano>
  create(options: object): Promise<Session>
}
type ToolResponse = new (init: object) => object

const browserModel = () => (globalThis as { LanguageModel?: LanguageModelClass }).LanguageModel
// Tool calls out, tool results in, besides text.
const NANO = {
  expectedInputs: [{ type: "text" }, { type: "tool-response" }],
  expectedOutputs: [{ type: "text" }, { type: "tool-call" }],
}
const sessions = new Map<string, Session>()

function toolResponse({ callId, name, result, error }: Result) {
  const { LanguageModelToolSuccess, LanguageModelToolError } = globalThis as unknown as Record<
    "LanguageModelToolSuccess" | "LanguageModelToolError",
    ToolResponse
  >
  const value =
    error === undefined
      ? new LanguageModelToolSuccess({ callId, name, result: [{ type: "object", value: result }] })
      : new LanguageModelToolError({ callId, name, errorMessage: error })
  return { type: "tool-response", value }
}

async function browserStep(turn: Turn, input: Input): Promise<Reply> {
  const session =
    sessions.get(turn.owner) ??
    (await browserModel()!.create({
      ...NANO,
      initialPrompts: [{ role: "system", content: prompt(turn.instructions) }],
      tools: turn.tools.map(({ name, description, input: schema }) => ({
        name,
        description,
        inputSchema: schemaOf(schema),
      })),
    }))
  sessions.set(turn.owner, session)
  const asked =
    "text" in input ? input.text : [{ role: "user", content: input.results.map(toolResponse) }]
  const contents = await session.prompt(asked, { signal: turn.signal })
  const answer = contents.flatMap((c) => (c.type === "text" ? [c.value] : [])).join("")
  turn.onText(answer.trim())
  const calls = contents.flatMap((c) => (c.type === "tool-call" ? [c.value] : []))
  // In the engine's own words, should it take the conversation over once its model is ready.
  const written = calls.map(({ name, arguments: args }) => {
    return `<tool_call>\n${JSON.stringify({ name, arguments: args })}\n</tool_call>`
  })
  remember(turn.owner, input).push({ role: "assistant", content: [answer, ...written].join("") })
  return { answer: answer.trim(), calls }
}

function forget(owner: string) {
  histories.delete(owner)
  sessions.get(owner)?.destroy()
  sessions.delete(owner)
}

// The agent loop, the same for either engine.
async function run(tools: AgentTool[], call: Call): Promise<Result> {
  const { callId, name } = call
  const failed = (error: string) => ({ callId, name, error, content: JSON.stringify({ error }) })
  const tool = tools.find((candidate) => candidate.name === name)
  if (!name) return failed(`The tool call is not valid JSON: ${String(call.arguments)}`)
  if (!tool) return failed(`There is no tool "${name}"; call one of the tools you were given.`)
  const input = tool.input.safeParse(call.arguments)
  if (!input.success) return failed(`Invalid arguments: ${z.prettifyError(input.error)}`)
  try {
    const result = (await tool.execute(input.data)) ?? "Done."
    return { callId, name, result, content: JSON.stringify(result) }
  } catch (error) {
    return failed(message(error))
  }
}

async function runAll(turn: Turn, calls: Call[]) {
  const results: Result[] = []
  for (const call of calls) {
    if (turn.signal.aborted) break
    const id = post(turn.owner, {
      role: "tool",
      name: call.name || "invalid call",
      input: call.arguments,
      state: "running",
    })
    const result = await run(turn.tools, call)
    edit(turn.owner, id, {
      state: result.error === undefined ? "done" : "failed",
      result: result.content,
    })
    results.push(result)
  }
  return results
}

// One step: the model answers, or calls tools. The answer shows as it streams.
function step(turn: Turn, input: Input) {
  let id: number | undefined
  const onText = (answer: string) => {
    if (!answer || turn.signal.aborted) return
    if (id === undefined) id = post(turn.owner, { role: "assistant", text: answer })
    else edit(turn.owner, id, { text: answer })
  }
  return (turn.browser ? browserStep : workerStep)({ ...turn, onText }, input)
}

async function converse(turn: Turn, text: string) {
  post(turn.owner, { role: "user", text })
  update({ running: turn.owner, error: undefined })
  try {
    if (!turn.browser) await ready()
    let input: Input = { text }
    for (let count = 0; count < MAX_STEPS; count++) {
      if (turn.signal.aborted) return
      const reply = await step(turn, input)
      // Stopped: tools that ran stay applied, the calls of the stopped step do not run.
      if (turn.signal.aborted || !reply.calls.length) return
      input = { results: await runAll(turn, reply.calls) }
    }
    update({ error: `Stopped after ${MAX_STEPS} steps without an answer.` })
  } catch (error) {
    if (!turn.signal.aborted) update({ error: message(error) })
  } finally {
    // A session stopped between a tool call and its result cannot go on.
    if (turn.signal.aborted && turn.browser) forget(turn.owner)
    update({ running: undefined })
  }
}

// The engine's model loads once, before the first message that needs it.
let waiting: { resolve: () => void; reject: (error: Error) => void } | undefined

function ready() {
  if (shared.engine === "ready") return
  return new Promise<void>((resolve, reject) => {
    waiting = { resolve, reject }
    load()
  })
}

function load() {
  update({
    engine: shared.engine === "downloaded" ? "loading" : "downloading",
    progress: 0,
    error: undefined,
  })
  worker?.postMessage({ type: "load", model })
}

// The engine's model where it can run; elsewhere the browser's, for the browser fallback.
function download() {
  if (shared.engine !== "unsupported") return load()
  update({ nano: "downloading", progress: 0, error: undefined })
  browserModel()!
    .create({
      ...NANO,
      monitor: (monitor: EventTarget) =>
        monitor.addEventListener("downloadprogress", (event) =>
          update({ progress: (event as ProgressEvent).loaded })
        ),
    })
    .then(
      (session) => {
        session.destroy()
        update({ nano: "available" })
      },
      (error: unknown) => update({ nano: "downloadable", error: message(error) })
    )
}

const FALLBACK: Partial<Record<EngineStatus, EngineStatus>> = {
  downloading: "not-downloaded",
  loading: "downloaded",
}

function failed(text: string) {
  const error = new Error(text)
  generation?.reject(error)
  generation = undefined
  waiting?.reject(error)
  waiting = undefined
  // Back to where it stood, so the reader can try again.
  update({ engine: FALLBACK[shared.engine] ?? shared.engine, error: text })
}

async function probed(supported: boolean, cached: boolean) {
  update({ engine: !supported ? "unsupported" : cached ? "downloaded" : "not-downloaded" })
  const nano = await browserModel()
    ?.availability(NANO)
    .catch(() => "unavailable" as const)
  if (nano) update({ nano })
}

function received({ data }: MessageEvent) {
  if (data.type === "probe") {
    void probed(data.supported, data.cached)
  } else if (data.type === "progress") {
    // Transformers.js reports progress while it reads a cached model too: that is no download.
    update({
      engine: shared.engine === "loading" ? "loading" : "downloading",
      progress: data.progress,
    })
  } else if (data.type === "ready") {
    update({ engine: "ready" })
    waiting?.resolve()
    waiting = undefined
  } else if (data.type === "error") {
    failed(data.message)
  } else {
    generated(data)
  }
}

// Tokens and the end of a generation; those of a generation stopped and gone are dropped.
function generated(data: { type: string; id: number; text?: string }) {
  const current = generation
  if (current?.id !== data.id) return
  if (data.type === "token") {
    current.raw += data.text
    current.onText(parse(current.raw).answer)
  } else {
    generation = undefined
    current.resolve(current.raw)
  }
}

// A phone or a tablet; iPadOS calls itself a Mac, with a touch screen.
function onPhoneOrTablet() {
  const agent = navigator.userAgent
  return (
    /Mobi|Android|iPhone|iPad/.test(agent) ||
    (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)
  )
}

// The first hook of the page starts the worker, with its model.
function subscribe(listener: () => void, wanted: keyof typeof AGENT_MODELS) {
  listeners.add(listener)
  if (!worker) {
    const { repo, revision } = AGENT_MODELS[wanted]
    model = { repo, revision }
    worker = new Worker(new URL("./local-agent.worker.ts", import.meta.url), { type: "module" })
    worker.onmessage = received
    worker.postMessage({ type: "probe", model, mobile: onPhoneOrTablet() })
  }
  return () => listeners.delete(listener)
}

// Until the engine's model is downloaded, the browser's answers - if it needs no download itself.
const UNTIL_READY = new Set<EngineStatus>(["not-downloaded", "downloading"])

function statusOf(state: Shared, owner: string, browserFallback: boolean) {
  const browser =
    browserFallback &&
    ((state.engine === "unsupported" && state.nano !== "unavailable") ||
      (UNTIL_READY.has(state.engine) && state.nano === "available"))
  let status: LocalAgentStatus = state.engine
  // A message waits while the model loads from the cache.
  if (state.running === owner) status = state.engine === "loading" ? "loading" : "running"
  else if (state.running) status = "busy"
  else if (browser) status = NANO_STATUS[state.nano as Exclude<Nano, "unavailable">]
  return { status, browser, engine: state.engine }
}

const NANO_STATUS = {
  downloadable: "not-downloaded",
  downloading: "downloading",
  available: "browser-fallback",
} as const

const SENDABLE = new Set<LocalAgentStatus>(["downloaded", "ready", "browser-fallback"])
let controller: AbortController | undefined

function send(base: Omit<Turn, "signal" | "onText">, text: string, browserFallback: boolean) {
  const { status } = statusOf(shared, base.owner, browserFallback)
  if (!SENDABLE.has(status) || !text.trim()) return
  controller = new AbortController()
  void converse({ ...base, signal: controller.signal, onText: () => {} }, text.trim())
}

function stop(owner: string) {
  if (shared.running !== owner) return
  controller?.abort()
  worker?.postMessage({ type: "stop" })
}

function reset(owner: string) {
  if (shared.running !== owner) drop(owner)
}

function drop(owner: string) {
  forget(owner)
  const { [owner]: _, ...chats } = shared.chats
  update({ chats, error: undefined })
}

// WebMCP: the same tools, for agents of the browser, as long as the hook is mounted.
type ModelContext = { registerTool(tool: object, options: { signal: AbortSignal }): Promise<void> }

function useWebMCP(tools: AgentTool[], on: boolean) {
  useEffect(() => {
    const context = (document as Document & { modelContext?: ModelContext }).modelContext
    if (!on || !context) return
    const registration = new AbortController()
    for (const tool of tools) {
      const registered = context.registerTool(
        {
          name: tool.name,
          description: tool.description,
          inputSchema: schemaOf(tool.input),
          execute: async (input: unknown) => tool.execute(tool.input.parse(input)),
        },
        { signal: registration.signal }
      )
      // A browser that refuses a tool leaves the page's own agent working.
      registered.catch(() => {})
    }
    return () => registration.abort()
  }, [tools, on])
}

// This hook's conversation: its id, and the tools and instructions of the latest render, with
// which a message goes out.
function useConversation(tools: AgentTool[], instructions: string | undefined) {
  const owner = useId()
  const latest = useRef({ tools, instructions })
  useLayoutEffect(() => {
    latest.current = { tools, instructions }
  })
  // A conversation that goes away stops, and its history with it.
  useEffect(
    () => () => {
      stop(owner)
      drop(owner)
    },
    [owner]
  )
  return { owner, latest }
}

export type UseLocalAgentOptions = {
  /** What the agent may do on the page. Keep the array stable, outside the component. */
  tools: AgentTool[]
  /**
   * The agent's role, at the start of its system prompt.
   * @defaultValue "You control a web page through tools."
   */
  instructions?: string | undefined
  /**
   * The model, by role, from `AGENT_MODELS`; the first hook of the page picks it.
   * @defaultValue "small"
   */
  model?: keyof typeof AGENT_MODELS
  /**
   * Registers the tools with WebMCP (`document.modelContext`), for agents of the browser.
   * @defaultValue false
   */
  webmcp?: boolean
  /**
   * Answers with the browser's built-in model (Chrome's Prompt API), if it calls tools, where the
   * engine cannot run, and until its model is downloaded where it can. It runs on the device too.
   * @defaultValue false
   */
  browserFallback?: boolean
}

export type UseLocalAgentResult = {
  /** Where the engine and this hook's conversation stand. */
  status: LocalAgentStatus
  /** Where the engine stands, apart from this conversation: its model download, for one. */
  engine: LocalAgentStatus
  /** Whether the browser's built-in model answers, not the engine. */
  browser: boolean
  /** How much of the model download is done, from 0 to 1. */
  progress: number
  /** The conversation so far: messages, answers and tool calls. */
  messages: AgentMessage[]
  /** What went wrong last, if anything. */
  error?: string | undefined
  /** Starts the one-time download of the engine's model - or the browser's, where the engine
   * cannot run - once the user confirmed it. */
  download: () => void
  /** Sends a message; the agent calls tools, then answers. */
  send: (text: string) => void
  /** Stops the agent; tools that already ran stay applied. */
  stop: () => void
  /** Starts a new conversation. */
  reset: () => void
}

/**
 * An agent that runs a language model in the browser and controls the page through its tools.
 * Every hook of the page shares one model, and one conversation runs at a time.
 */
export function useLocalAgent({
  tools,
  instructions,
  model: wanted = "small",
  webmcp = false,
  browserFallback = false,
}: UseLocalAgentOptions): UseLocalAgentResult {
  const { owner, latest } = useConversation(tools, instructions)
  useWebMCP(tools, webmcp)
  const subscribeTo = useCallback((listener: () => void) => subscribe(listener, wanted), [wanted])
  const state = useSyncExternalStore(subscribeTo, snapshot, snapshot)
  const { status, browser, engine } = statusOf(state, owner, browserFallback)

  return {
    status,
    engine,
    browser,
    progress: state.progress,
    messages: state.chats[owner] ?? EMPTY,
    error: state.error,
    download,
    send: (text) => send({ owner, ...latest.current, browser }, text, browserFallback),
    stop: () => stop(owner),
    reset: () => reset(owner),
  }
}

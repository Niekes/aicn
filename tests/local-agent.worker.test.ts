import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"

const MODEL = { repo: "onnx-community/Qwen3-0.6B-ONNX", revision: "abc123" }

const is_cached = vi.fn()
const generate = vi.fn()
const apply_chat_template = vi.fn()
const tokenizer = Object.assign(
  vi.fn(() => ({ input_ids: "Hi" })),
  { apply_chat_template }
)
const interrupt = vi.fn()
const reset = vi.fn()
const fromTokenizer = vi.fn(async () => tokenizer)
const fromModel = vi.fn()

vi.mock("@huggingface/transformers", () => ({
  ModelRegistry: { is_cached },
  AutoTokenizer: { from_pretrained: fromTokenizer },
  AutoModelForCausalLM: { from_pretrained: fromModel },
  InterruptableStoppingCriteria: class {
    interrupt = interrupt
    reset = reset
  },
  // Hands each piece of the output to the callback, as the real one does while it decodes.
  TextStreamer: class {
    callback: (text: string) => void
    constructor(_: unknown, { callback_function }: { callback_function: (text: string) => void }) {
      this.callback = callback_function
    }
  },
}))

const sent: { type: string; [key: string]: unknown }[] = []
const scope: {
  postMessage: (data: never) => void
  onmessage?: (event: { data: unknown }) => void
} = {
  postMessage: (data) => sent.push(data),
}

const browser = (features: string[]) => ({
  gpu: { requestAdapter: async () => ({ features: new Set(features) }) },
})

async function send(data: object) {
  scope.onmessage?.({ data })
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0))
  await new Promise((resolve) => setTimeout(resolve))
  return sent.splice(0)
}

async function loaded() {
  await send({ type: "load", model: MODEL })
  generate.mockReset()
}

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal("self", scope)
  vi.stubGlobal("navigator", browser(["shader-f16"]))
  is_cached.mockReset().mockResolvedValue(true)
  fromModel.mockReset().mockImplementation(async (_, { progress_callback }) => {
    progress_callback({ status: "progress", file: "onnx/model_q4f16.onnx", progress: 50 })
    progress_callback({ status: "progress_total", progress: 50 })
    return { generate }
  })
  generate.mockReset()
  interrupt.mockReset()
  await import("@/registry/new-york/hooks/local-agent.worker")
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the local agent worker", () => {
  it("finds the engine runnable and its model cached", async () => {
    expect(await send({ type: "probe", model: MODEL, mobile: false })).toEqual([
      { type: "probe", supported: true, cached: true },
    ])
    expect(is_cached).toHaveBeenCalledWith(MODEL.repo, {
      dtype: "q4f16",
      device: "webgpu",
      revision: "abc123",
    })
  })

  it.each([
    ["a phone or a tablet", ["shader-f16"], true],
    ["a GPU without 16-bit floats", [], false],
  ])("finds the engine not runnable on %s", async (_, features, mobile) => {
    vi.stubGlobal("navigator", browser(features))
    expect(await send({ type: "probe", model: MODEL, mobile })).toEqual([
      { type: "probe", supported: false, cached: false },
    ])
    expect(is_cached).not.toHaveBeenCalled()
  })

  it("finds no engine without WebGPU", async () => {
    vi.stubGlobal("navigator", {})
    expect(await send({ type: "probe", model: MODEL, mobile: false })).toMatchObject([
      { supported: false },
    ])
  })

  it("loads the model in 4 bits on the GPU, reports the download and compiles the shaders", async () => {
    expect(await send({ type: "load", model: MODEL })).toEqual([
      { type: "progress", progress: 0.5 },
      { type: "ready" },
    ])
    expect(fromTokenizer).toHaveBeenCalledWith(MODEL.repo, { revision: "abc123" })
    expect(fromModel).toHaveBeenCalledWith(
      MODEL.repo,
      expect.objectContaining({ dtype: "q4f16", device: "webgpu", revision: "abc123" })
    )
    expect(generate).toHaveBeenCalledWith({ input_ids: "Hi", max_new_tokens: 1 })
  })

  it("streams the tokens of a step, without thinking", async () => {
    await loaded()
    apply_chat_template.mockReturnValue({ input_ids: "prompt" })
    generate.mockImplementation(async ({ streamer }) => {
      streamer.callback("Hello")
      streamer.callback(" there.")
    })
    const messages = [{ role: "user", content: "Hi" }]
    const tools = [{ type: "function", function: { name: "add_task" } }]
    expect(await send({ type: "generate", id: 7, messages, tools })).toEqual([
      { type: "token", id: 7, text: "Hello" },
      { type: "token", id: 7, text: " there." },
      { type: "done", id: 7 },
    ])
    expect(apply_chat_template).toHaveBeenCalledWith(messages, {
      tools,
      add_generation_prompt: true,
      return_dict: true,
      enable_thinking: false,
    })
    expect(reset).toHaveBeenCalled()
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({ input_ids: "prompt", do_sample: false, max_new_tokens: 1024 })
    )
  })

  it("stops the generation at once, without waiting in line", async () => {
    await loaded()
    scope.onmessage?.({ data: { type: "stop" } })
    expect(interrupt).toHaveBeenCalled()
    expect(sent).toEqual([])
  })

  it("reports what failed", async () => {
    fromModel.mockRejectedValue(new Error("Out of memory."))
    expect(await send({ type: "load", model: MODEL })).toEqual([
      { type: "error", message: "Out of memory." },
    ])
    fromModel.mockRejectedValue("lost")
    expect(await send({ type: "load", model: MODEL })).toEqual([{ type: "error", message: "lost" }])
  })
})

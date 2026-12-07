import type {
  InterruptableStoppingCriteria,
  Message,
  PreTrainedModel,
  PreTrainedTokenizer,
  ProgressInfo,
} from "@huggingface/transformers"

// The worker scope, as far as this file uses it: the webworker lib clashes with the DOM lib of a
// project that typechecks its workers with the rest of its code.
declare const self: {
  postMessage(message: unknown): void
  onmessage: (event: MessageEvent) => void
}

// Weights in 4 bits, the rest in 16-bit floats, on the GPU.
const SETUP = { dtype: "q4f16", device: "webgpu" } as const
// An answer, or the tool calls of a step, fit well within this.
const MAX_TOKENS = 1024

let tokenizer: PreTrainedTokenizer | undefined
let model: PreTrainedModel | undefined
let stopping: InterruptableStoppingCriteria | undefined
// One message at a time: the model generates one answer at once.
let queue = Promise.resolve()

// A desktop browser with a GPU that computes in 16-bit floats; a phone or a tablet lacks the
// memory for the model, which the page tells, as a worker cannot see an iPad.
// The same check as the speech worker's: each item lands in a project on its own.
// fallow-ignore-next-line code-duplication
async function supported(mobile: boolean) {
  if (mobile) return false
  const adapter = await navigator.gpu?.requestAdapter()
  return !!adapter?.features.has("shader-f16")
}

// A repository on Hugging Face, pinned to one commit.
type Model = { repo: string; revision: string }

async function cached({ repo, revision }: Model) {
  const { ModelRegistry } = await import("@huggingface/transformers")
  return ModelRegistry.is_cached(repo, { ...SETUP, revision })
}

async function probe(wanted: Model, mobile: boolean) {
  const ok = await supported(mobile)
  self.postMessage({ type: "probe", supported: ok, cached: ok && (await cached(wanted)) })
}

async function load({ repo, revision }: Model) {
  const library = await import("@huggingface/transformers")
  tokenizer = await library.AutoTokenizer.from_pretrained(repo, { revision })
  model = await library.AutoModelForCausalLM.from_pretrained(repo, {
    ...SETUP,
    revision,
    // The model's files are nearly all of the download; the tokenizer's are kilobytes.
    progress_callback: (info: ProgressInfo) => {
      if (info.status === "progress_total")
        self.postMessage({ type: "progress", progress: info.progress / 100 })
    },
  })
  stopping = new library.InterruptableStoppingCriteria()
  // The first pass compiles the shaders: it runs now, not on the first message.
  await model.generate({ ...tokenizer("Hi"), max_new_tokens: 1 })
  self.postMessage({ type: "ready" })
}

async function generate(id: number, messages: Message[], tools: object[]) {
  const { TextStreamer } = await import("@huggingface/transformers")
  // Qwen3 answers without thinking first; the template takes the switch.
  const options = { tools, add_generation_prompt: true, return_dict: true, enable_thinking: false }
  const inputs = tokenizer!.apply_chat_template(
    messages,
    options as Parameters<PreTrainedTokenizer["apply_chat_template"]>[1]
  )
  stopping!.reset()
  const streamer = new TextStreamer(tokenizer!, {
    skip_prompt: true,
    callback_function: (text) => self.postMessage({ type: "token", id, text }),
  })
  await model!.generate({
    ...(inputs as object),
    max_new_tokens: MAX_TOKENS,
    do_sample: false,
    streamer,
    stopping_criteria: stopping!,
  })
  self.postMessage({ type: "done", id })
}

type Data = {
  type: string
  model: Model
  mobile: boolean
  id: number
  messages: Message[]
  tools: object[]
}

async function handle(data: Data) {
  if (data.type === "probe") await probe(data.model, data.mobile)
  else if (data.type === "load") await load(data.model)
  else await generate(data.id, data.messages, data.tools)
}

self.onmessage = ({ data }) => {
  // A stop cannot wait in line: it ends the generation in front of it.
  if (data.type === "stop") return stopping?.interrupt()
  // The same queue as the speech worker's: each item lands in a project on its own.
  // fallow-ignore-next-line code-duplication
  queue = queue
    .then(() => handle(data))
    .catch((error: unknown) => {
      self.postMessage({
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      })
    })
}

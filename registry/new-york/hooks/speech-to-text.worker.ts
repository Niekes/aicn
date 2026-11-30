/// <reference lib="webworker" />
import type { ParakeetModel } from "parakeet.js"

// Parakeet TDT 0.6B v3 (CC-BY-4.0, NVIDIA) in ONNX, pinned to one revision of the repository.
const REPO = "ysdede/parakeet-tdt-0.6b-v3-onnx"
const REVISION = "e5356bf6e24bdb7a269536b0e9e7869bc034b893"
// What parakeet.js downloads and runs on a GPU with 16-bit floats, and else on the CPU
// (ADR-0008): the files with their sizes in bytes at that revision.
const DECODER = { "decoder_joint-model.int8.onnx": 18202004, "vocab.txt": 102132 }
const SETUPS = {
  gpu: {
    options: { backend: "webgpu-hybrid", encoderQuant: "fp16" },
    files: { "encoder-model.fp16.onnx": 1238960452, ...DECODER },
  },
  cpu: {
    options: { backend: "wasm", encoderQuant: "int8" },
    files: { "encoder-model.int8.onnx": 652183999, ...DECODER },
  },
} as const
const total = (files: Record<string, number>) =>
  Object.values(files).reduce((sum, size) => sum + size, 0)

declare const self: DedicatedWorkerGlobalScope

let model: ParakeetModel | undefined
// One message at a time: a session of the model runs one transcription at once.
let queue = Promise.resolve()

let setup: (typeof SETUPS)[keyof typeof SETUPS] = SETUPS.gpu

// A desktop browser: its GPU if it computes in 16-bit floats, else its CPU. A phone or a tablet
// lacks the memory for the model, which the page tells, as a worker cannot see an iPad.
async function engine(mobile: boolean) {
  if (mobile) return undefined
  const adapter = await navigator.gpu?.requestAdapter()
  return adapter?.features.has("shader-f16") ? SETUPS.gpu : SETUPS.cpu
}

// Whether parakeet.js holds every file in its IndexedDB cache already.
// shortcut: reads the private cache layout of parakeet.js 1.4.4 and only checks that a blob
// is there per file, as 1.4.4 uses any cached blob; a parakeet.js that validates its cache and
// downloads again could load ~1.3 GB unconfirmed (ADR-0003): match its check before upgrading.
function cached() {
  return new Promise<boolean>((resolve) => {
    const request = indexedDB.open("parakeet-cache-db", 1)
    // The store parakeet.js creates itself: a database opened first without it would lack it.
    request.onupgradeneeded = () => request.result.createObjectStore("file-store")
    request.onerror = () => resolve(false)
    request.onsuccess = () => {
      const store = request.result.transaction("file-store").objectStore("file-store")
      const keys = Object.keys(setup.files).map((file) => `hf-${REPO}-${REVISION}--${file}`)
      let found = 0
      for (const key of keys) {
        store.count(key).onsuccess = (event) => {
          found += (event.target as IDBRequest<number>).result
          if (key === keys.at(-1)) resolve(found === keys.length)
        }
      }
    }
  })
}

async function load() {
  const { fromHub } = await import("parakeet.js")
  const loaded: Record<string, number> = {}
  model = await fromHub(REPO, {
    revision: REVISION,
    ...setup.options,
    decoderQuant: "int8",
    progress: ({ file, loaded: bytes }) => {
      loaded[file] = bytes
      self.postMessage({
        type: "progress",
        progress: Math.min(1, total(loaded) / total(setup.files)),
      })
    },
  })
  // The first pass compiles the shaders: it runs now, not on the first word.
  await model.transcribe(new Float32Array(16000), 16000)
  self.postMessage({ type: "ready" })
}

async function transcribe(id: number, audio: Float32Array) {
  const result = await model!.transcribe(audio, 16000, { returnTimestamps: true })
  const words = result.words.map((word) => ({
    text: word.text,
    start: word.start_time,
    end: word.end_time,
  }))
  self.postMessage({ type: "text", id, text: result.utterance_text, words })
}

async function handle(data: { type: string; id: number; audio: Float32Array; mobile: boolean }) {
  if (data.type === "probe") {
    const found = await engine(data.mobile)
    if (found) setup = found
    self.postMessage({
      type: "probe",
      supported: !!found,
      cached: !!found && (await cached()),
      size: total(setup.files),
      // A pass on the CPU takes seconds: the text comes once, at the end (ADR-0008).
      live: setup === SETUPS.gpu,
    })
  } else if (data.type === "load") {
    await load()
  } else {
    await transcribe(data.id, data.audio)
  }
}

self.onmessage = ({ data }) => {
  queue = queue
    .then(() => handle(data))
    .catch((error: unknown) => {
      self.postMessage({
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      })
    })
}

// The hook reaches these fakes through the globals they stand in for, which fallow cannot follow.
// fallow-ignore-file unused-class-member
import { act } from "@testing-library/react"
import { vi } from "vite-plus/test"

// The engine runs in a Web Worker: the tests stand in for it and answer its messages.
export class FakeWorker {
  static last: FakeWorker
  sent: { type: string; [key: string]: unknown }[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  constructor() {
    FakeWorker.last = this
  }
  postMessage(message: { type: string }) {
    this.sent.push(message)
  }
  reply(data: object) {
    act(() => this.onmessage?.({ data }))
  }
}

// The microphone: an audio graph whose worklet hands the tests' samples to the hook.
export const track = { stop: vi.fn() }
export class FakeNode {
  static last: FakeNode
  port: { onmessage: ((event: { data: Float32Array }) => void) | null } = { onmessage: null }
  constructor() {
    FakeNode.last = this
  }
  disconnect() {}
  speak(seconds: number) {
    this.port.onmessage?.({ data: new Float32Array(16000 * seconds).fill(0.1) })
  }
}
class FakeContext {
  audioWorklet = { addModule: async () => {} }
  createMediaStreamSource() {
    return { connect() {} }
  }
  close = vi.fn(async () => {})
}

// The browser of a desktop: the worker, the audio graph and a microphone.
export function stubBrowser() {
  track.stop.mockClear()
  vi.stubGlobal("Worker", FakeWorker)
  vi.stubGlobal("AudioContext", FakeContext)
  vi.stubGlobal("AudioWorkletNode", FakeNode)
  vi.stubGlobal("navigator", {
    userAgent: "Mozilla/5.0 (Macintosh)",
    maxTouchPoints: 0,
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) },
  })
}

// The browser's own speech recognition, as Safari and Chrome name it.
export class FakeRecognition {
  static last: FakeRecognition
  lang = ""
  continuous = false
  interimResults = false
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()
  constructor() {
    FakeRecognition.last = this
  }
  // Every result so far, the last one still provisional, as the browser hands them over.
  hear(...transcripts: string[]) {
    act(() => this.onresult?.({ results: transcripts.map((transcript) => [{ transcript }]) }))
  }
  fail(error: string) {
    act(() => this.onerror?.({ error }))
  }
  end() {
    act(() => this.onend?.())
  }
}

// Chrome's built-in model (the Prompt API): its answers are the tests' to give.
class ToolResponse {
  init: object
  constructor(init: object) {
    this.init = init
  }
}
export function stubLanguageModel(availability = "available") {
  const session = { prompt: vi.fn(), destroy: vi.fn() }
  const create = vi.fn<
    (options: { monitor?: (monitor: EventTarget) => void }) => Promise<typeof session>
  >(async () => session)
  vi.stubGlobal("LanguageModel", { availability: vi.fn(async () => availability), create })
  vi.stubGlobal("LanguageModelToolSuccess", class extends ToolResponse {})
  vi.stubGlobal("LanguageModelToolError", class extends ToolResponse {})
  return { create, session }
}

// siriwave draws on a canvas, which jsdom lacks: the tests see what it was asked to draw.
export const waves: FakeSiriWave[] = []
export class FakeSiriWave {
  amplitude = 1
  disposed = false
  constructor(public options: Record<string, unknown>) {
    waves.push(this)
  }
  setAmplitude(value: number) {
    this.amplitude = value
  }
  dispose() {
    this.disposed = true
  }
}

// The canvas that turns a CSS color into "r,g,b": here, a lookup of the colors the tests use.
const PIXELS: Record<string, number[]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  lime: [0, 255, 0],
  blue: [0, 0, 255],
  "oklch(0.7 0.1 240)": [0, 160, 230],
}
export function stubCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    const context = {
      fillStyle: "",
      fillRect() {},
      getImageData: () => ({ data: new Uint8ClampedArray([...PIXELS[context.fillStyle], 255]) }),
    }
    return context as never
  })
}

// A page with a dark or light background and the chart colors red, lime and blue.
export function theme(background: string, reducedMotion = false) {
  const root = document.documentElement.style
  root.setProperty("--background", background)
  root.setProperty("--chart-1", "red")
  root.setProperty("--chart-2", "lime")
  root.setProperty("--chart-3", "blue")
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }))
}

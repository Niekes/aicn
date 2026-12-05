// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"

import { FakeNode, FakeRecognition, FakeWorker, stubBrowser } from "./fakes"

// siriwave draws on a canvas, which jsdom lacks: the tests see what it was asked to draw.
const waves = vi.hoisted(() => [] as { options: Record<string, unknown>; amplitude: number }[])
vi.mock("siriwave", () => ({
  default: class {
    options: Record<string, unknown>
    amplitude = 1
    disposed = false
    constructor(options: Record<string, unknown>) {
      this.options = options
      waves.push(this)
    }
    setAmplitude(value: number) {
      this.amplitude = value
    }
    dispose() {
      this.disposed = true
    }
  },
}))

// The canvas that turns a CSS color into "r,g,b": here, a lookup of the colors the tests use.
const PIXELS: Record<string, number[]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  lime: [0, 255, 0],
  blue: [0, 0, 255],
  "oklch(0.7 0.1 240)": [0, 160, 230],
}
function stubCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    const context = {
      fillStyle: "",
      fillRect() {},
      getImageData: () => ({ data: new Uint8ClampedArray([...PIXELS[context.fillStyle], 255]) }),
    }
    return context as never
  })
}

function theme(background: string, reducedMotion = false) {
  const root = document.documentElement.style
  root.setProperty("--background", background)
  root.setProperty("--chart-1", "red")
  root.setProperty("--chart-2", "lime")
  root.setProperty("--chart-3", "blue")
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }))
}

async function mount(props: { browserFallback?: boolean; className?: string } = {}) {
  vi.resetModules()
  const { SpeechWaveInput } = await import("@/registry/new-york/ui/speech-wave-input")
  function Form() {
    const [value, setValue] = useState("Hello")
    return <SpeechWaveInput aria-label="Message" value={value} onChange={setValue} {...props} />
  }
  render(<Form />)
  return { worker: FakeWorker.last, field: screen.getByLabelText<HTMLTextAreaElement>("Message") }
}

const mic = () => screen.getByRole("button", { name: /dictation/ })

async function dictate(worker: FakeWorker) {
  worker.reply({ type: "probe", supported: true, cached: true, live: true })
  fireEvent.click(mic())
  worker.reply({ type: "ready" })
  await act(async () => {})
}

beforeEach(() => {
  stubBrowser()
  stubCanvas()
  theme("black")
  waves.length = 0
  vi.useFakeTimers({ toFake: ["setTimeout", "requestAnimationFrame", "cancelAnimationFrame"] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("SpeechWaveInput", () => {
  it("shows a wave instead of live text and puts the final text at the cursor", async () => {
    const { worker, field } = await mount()
    expect(waves).toHaveLength(0)
    field.setSelectionRange(5, 5)
    await dictate(worker)
    expect(screen.getByRole("status").textContent).toMatch(/^Listening… The text comes when/)
    const [wave] = waves
    expect(wave.options).toMatchObject({ style: "ios9", amplitude: 0, speed: 0.2 })

    act(() => FakeNode.last.speak(1))
    act(() => vi.advanceTimersToNextFrame())
    expect(wave.amplitude).toBe(3)
    // No pass while the reader speaks.
    act(() => vi.advanceTimersByTime(3000))
    expect(worker.sent.map((m) => m.type)).toEqual(["probe", "load"])

    fireEvent.click(screen.getByRole("button", { name: "Stop dictation" }))
    act(() => vi.advanceTimersToNextFrame())
    expect(wave.amplitude).toBe(0)
    expect(screen.getByRole("status").textContent).toBe("Transcribing…")
    worker.reply({ type: "text", id: worker.sent.at(-1)!.id, text: "world", words: [] })
    expect(field.value).toBe("Hello world")
    expect(wave).toMatchObject({ disposed: true })
  })

  it("glows on a dark page, with siriwave's white base line", async () => {
    const { worker } = await mount()
    await dictate(worker)
    expect(waves[0].options).toMatchObject({
      globalCompositeOperation: "lighter",
      curveDefinition: [
        { color: "255,255,255", supportLine: true },
        { color: "255,0,0" },
        { color: "0,255,0" },
        { color: "0,0,255" },
      ],
    })
  })

  it("paints over a light page, without the white base line", async () => {
    theme("white")
    const { worker } = await mount()
    await dictate(worker)
    expect(waves[0].options).toMatchObject({
      globalCompositeOperation: "source-over",
      curveDefinition: [{ color: "255,0,0" }, { color: "0,255,0" }, { color: "0,0,255" }],
    })
  })

  it("takes its colors from --wave-1 to --wave-3 where the page sets them", async () => {
    document.documentElement.style.setProperty("--wave-2", "oklch(0.7 0.1 240)")
    const { worker } = await mount()
    await dictate(worker)
    document.documentElement.style.removeProperty("--wave-2")
    expect(waves[0].options.curveDefinition).toContainEqual({ color: "0,160,230" })
  })

  it("only grows and shrinks, without travelling, for a reader who reduces motion", async () => {
    theme("black", true)
    const { worker } = await mount()
    await dictate(worker)
    expect(waves[0].options).toMatchObject({ speed: 0 })
  })

  it("keeps the browser's live text out of the field", async () => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)
    const { worker, field } = await mount({ browserFallback: true })
    worker.reply({ type: "probe", supported: false, cached: false, live: true })
    await act(async () => fireEvent.click(mic()))
    FakeRecognition.last.hear("world")
    expect(field.value).toBe("Hello")
    expect(waves).toHaveLength(1)
  })
})

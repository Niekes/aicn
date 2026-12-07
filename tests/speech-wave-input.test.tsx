// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState, type CSSProperties } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"

import {
  FakeNode,
  FakeRecognition,
  FakeWorker,
  stubBrowser,
  stubCanvas,
  theme,
  waves,
} from "./fakes"

// The fakes module the tests import, also after vi.resetModules().
const fakes = await vi.hoisted(() => import("./fakes"))
vi.mock("siriwave", () => ({ default: fakes.FakeSiriWave }))

async function mount(
  props: { browserFallback?: boolean; className?: string; style?: CSSProperties } = {}
) {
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

  it("takes its colors from --wave-1 to --wave-3 set on the input", async () => {
    const { worker } = await mount({ style: { "--wave-2": "oklch(0.7 0.1 240)" } as CSSProperties })
    await dictate(worker)
    expect(waves[0].options.curveDefinition).toContainEqual({ color: "0,160,230" })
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

// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react"
import type { CSSProperties } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test"

import { SpeechWave } from "@/registry/new-york/ui/speech-wave"
import { stubCanvas, theme, waves } from "./fakes"

// The fakes module the tests import, also after vi.resetModules().
const fakes = await vi.hoisted(() => import("./fakes"))
vi.mock("siriwave", () => ({ default: fakes.FakeSiriWave }))

beforeEach(() => {
  stubCanvas()
  theme("black")
  waves.length = 0
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("SpeechWave", () => {
  it("follows the level on every frame, and goes when it unmounts", () => {
    let level = 0
    const { unmount } = render(<SpeechWave level={() => level} />)
    const [wave] = waves
    expect(wave.options).toMatchObject({ style: "ios9", amplitude: 0, speed: 0.2 })

    level = 0.5
    act(() => vi.advanceTimersToNextFrame())
    expect(wave.amplitude).toBe(1.5)

    unmount()
    expect(wave.disposed).toBe(true)
  })

  it("glows on a dark page, with siriwave's white base line", () => {
    render(<SpeechWave level={() => 0} />)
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

  it("paints over a light page, without the white base line", () => {
    theme("white")
    render(<SpeechWave level={() => 0} />)
    expect(waves[0].options).toMatchObject({
      globalCompositeOperation: "source-over",
      curveDefinition: [{ color: "255,0,0" }, { color: "0,255,0" }, { color: "0,0,255" }],
    })
  })

  it("takes its colors from --wave-1 to --wave-3, set on itself or above it", () => {
    render(
      <SpeechWave level={() => 0} style={{ "--wave-2": "oklch(0.7 0.1 240)" } as CSSProperties} />
    )
    expect(waves[0].options.curveDefinition).toContainEqual({ color: "0,160,230" })
  })

  it("only grows and shrinks, without travelling, for a reader who reduces motion", () => {
    theme("black", true)
    render(<SpeechWave level={() => 0} />)
    expect(waves[0].options).toMatchObject({ speed: 0 })
  })
})

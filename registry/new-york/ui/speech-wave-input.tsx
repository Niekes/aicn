"use client"

import { useEffect, useRef, type RefObject } from "react"
import SiriWave from "siriwave"

import { cn } from "@/lib/utils"
import { DictationInput, type SpeechInputProps } from "@/registry/new-york/ui/speech-input"

export type SpeechWaveInputProps = SpeechInputProps

// siriwave takes "r,g,b": a pixel painted in any CSS color gives it, oklch tokens included.
function rgb(color: string) {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  return Array.from(context.getImageData(0, 0, 1, 1).data.subarray(0, 3))
}

// The curves in --wave-1 to --wave-3, else the theme's chart colors, read as the dictation starts.
function curves(field: HTMLElement) {
  const style = getComputedStyle(field)
  const token = (name: string) => style.getPropertyValue(name).trim()
  const dark = rgb(token("--background")).reduce((sum, channel) => sum + channel) < 3 * 128
  const colors = [1, 2, 3].map((n) => ({
    color: rgb(token(`--wave-${n}`) || token(`--chart-${n}`)).join(","),
  }))
  return {
    // "lighter" glows on a dark page and washes out on a light one.
    globalCompositeOperation: dark ? ("lighter" as const) : ("source-over" as const),
    // siriwave paints its base line white, which a light page cannot show.
    curveDefinition: dark ? [{ color: "255,255,255", supportLine: true }, ...colors] : colors,
  }
}

// siriwave's ios9 curves fill about a third of their height at amplitude 1: speech fills it.
const GAIN = 3

// Draws the wave into the strip and follows the level on every frame, until the cleanup.
function follow(strip: HTMLElement, field: HTMLElement, level: () => number) {
  // shortcut: the wave keeps the strip's width from the start; resize it if readers resize.
  const wave = new SiriWave({
    container: strip,
    style: "ios9",
    amplitude: 0,
    // With reduced motion the curves grow and shrink, but do not travel.
    speed: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 0.2,
    ...curves(field),
  })
  let frame = requestAnimationFrame(function step() {
    wave.setAmplitude(level() * GAIN)
    frame = requestAnimationFrame(step)
  })
  return () => {
    cancelAnimationFrame(frame)
    wave.dispose()
  }
}

function Wave({
  field,
  level,
}: {
  field: RefObject<HTMLTextAreaElement | null>
  level: () => number
}) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => follow(strip.current!, field.current!, level), [field, level])
  return (
    <div
      ref={strip}
      aria-hidden
      data-slot="speech-wave"
      className="pointer-events-none absolute inset-x-3 bottom-1 h-16"
    />
  )
}

/**
 * A textarea that takes dictation without live text: a wave follows the reader's voice, and the
 * final text lands at the cursor when the dictation stops. Speech recognition runs in the browser.
 * The curves take `--wave-1` to `--wave-3`, else `--chart-1` to `--chart-3`.
 */
export function SpeechWaveInput({ className, ...props }: SpeechWaveInputProps) {
  return <DictationInput {...props} className={cn("pb-18", className)} wave={Wave} />
}

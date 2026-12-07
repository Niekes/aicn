"use client"

import type { RefObject } from "react"

import { cn } from "@/lib/utils"
import { DictationInput, type SpeechInputProps } from "@/registry/new-york/ui/speech-input"
import { SpeechWave } from "@/registry/new-york/ui/speech-wave"

export type SpeechWaveInputProps = SpeechInputProps

// The curves take the colors set on the textarea, as the input's className goes there.
function Wave({
  field,
  level,
}: {
  field: RefObject<HTMLTextAreaElement | null>
  level: () => number
}) {
  return <SpeechWave level={level} colors={field} className="absolute inset-x-3 bottom-1 h-16" />
}

/**
 * A textarea that takes dictation without live text: a wave follows the reader's voice, and the
 * final text lands at the cursor when the dictation stops. Speech recognition runs in the browser.
 * The curves take `--wave-1` to `--wave-3`, else `--chart-1` to `--chart-3`.
 */
export function SpeechWaveInput({ className, ...props }: SpeechWaveInputProps) {
  return <DictationInput {...props} className={cn("pb-18", className)} wave={Wave} />
}

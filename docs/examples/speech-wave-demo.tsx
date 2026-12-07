import { useState } from "react"

import { Button } from "@/components/ui/button"
import { SpeechWave } from "@/components/ui/speech-wave"
import { useSpeechToText } from "@/hooks/use-speech-to-text"

export default function SpeechWaveDemo() {
  const [note, setNote] = useState("")
  const speech = useSpeechToText({ onFinal: setNote, browserFallback: true, wave: true })
  const recording = speech.status === "recording"

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-center gap-3">
        {speech.status === "not-downloaded" ? (
          <Button variant="outline" size="sm" onClick={speech.download}>
            Download the model (~{(speech.downloadSize / 1e9).toFixed(1)} GB)
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={
              !["ready", "downloaded", "browser-fallback", "recording"].includes(speech.status)
            }
            onClick={recording ? speech.stop : speech.start}
          >
            {recording ? "Stop" : "Speak"}
          </Button>
        )}
        {recording && <SpeechWave level={speech.level} className="h-10 w-52" />}
      </div>
      {note && <p>{note}</p>}
    </div>
  )
}

import { useState } from "react"

import { SpeechWaveInput } from "@/components/ui/speech-wave-input"

export default function SpeechWaveInputDemo() {
  const [message, setMessage] = useState("")

  return (
    <SpeechWaveInput
      aria-label="Message"
      placeholder="Type, or click the microphone and speak."
      value={message}
      onChange={setMessage}
      browserFallback
    />
  )
}

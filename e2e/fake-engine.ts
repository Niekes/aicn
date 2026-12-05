// No model runs here: a worker stands in for the engine. It hears the microphone's
// audio, as the real one does, and says "Hello world." once that audio is not silent.
export function fakeEngine() {
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    postMessage(data: { type: string; id?: number; audio?: Float32Array }) {
      const reply = (message: object) => setTimeout(() => this.onmessage?.({ data: message }), 10)
      if (data.type === "probe")
        reply({ type: "probe", supported: true, cached: false, live: true, size: 1257264588 })
      if (data.type === "load") {
        reply({ type: "progress", progress: 0.5 })
        reply({ type: "ready" })
      }
      if (data.type === "transcribe") {
        const audio = data.audio!
        const loud = audio.some((sample) => Math.abs(sample) > 0.05)
        const text = loud ? "Hello world." : ""
        reply({ type: "text", id: data.id, text, words: [] })
      }
    }
  }
  Object.assign(window, { Worker: FakeWorker })
}

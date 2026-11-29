import { useState } from "react"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { defineTool, useLocalAgent } from "@/hooks/use-local-agent"

let paint: (color: string) => void = () => {}

// One tool: the agent recolours the box.
const tools = [
  defineTool({
    name: "set_color",
    description: "Paints the box in a CSS color.",
    input: z.object({ color: z.string().describe("A CSS color, such as 'teal' or '#ff8800'.") }),
    execute: ({ color }) => {
      paint(color)
      return `The box is ${color} now.`
    },
  }),
]

export default function UseLocalAgentDemo() {
  const [color, setColor] = useState("lightgray")
  paint = setColor
  const [draft, setDraft] = useState("Paint the box like the sea")
  const agent = useLocalAgent({ tools, browserFallback: true })
  const answer = agent.messages.filter((message) => message.role === "assistant").at(-1)
  const running = agent.status === "running"

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="h-16 rounded-md border transition-colors" style={{ background: color }} />
      <div className="flex items-center gap-2">
        {agent.status === "not-downloaded" && (
          <Button variant="outline" size="sm" onClick={agent.download}>
            Download the model{agent.browser ? "" : " (~570 MB)"}
          </Button>
        )}
        <input
          aria-label="Message"
          className="h-8 flex-1 rounded-md border bg-transparent px-2"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={!running && !["ready", "downloaded", "browser-fallback"].includes(agent.status)}
          onClick={running ? agent.stop : () => agent.send(draft)}
        >
          {running ? "Stop" : "Send"}
        </Button>
      </div>
      <span className="text-muted-foreground">
        {agent.status}
        {agent.status === "downloading" && ` ${Math.round(agent.progress * 100)}%`}
        {agent.error && ` - ${agent.error}`}
      </span>
      {answer?.role === "assistant" && <p>{answer.text}</p>}
    </div>
  )
}

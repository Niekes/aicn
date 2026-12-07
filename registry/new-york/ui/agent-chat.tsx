"use client"

import { useState } from "react"
import { ArrowUp, Check, LoaderCircle, RotateCcw, Square, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import {
  AGENT_MODELS,
  useLocalAgent,
  type AgentMessage,
  type LocalAgentStatus,
  type UseLocalAgentOptions,
  type UseLocalAgentResult,
} from "@/registry/new-york/hooks/use-local-agent"

export type AgentChatProps = UseLocalAgentOptions & {
  /**
   * The hint in the empty message field.
   * @defaultValue "Ask the agent to change the page…"
   */
  placeholder?: string
  /** Classes for the chat's outer element. */
  className?: string
}

const NOTICE: Partial<Record<LocalAgentStatus, string>> = {
  unsupported: "The agent needs a desktop computer whose browser runs WebGPU with 16-bit floats.",
  loading: "Loading the model…",
  busy: "Another chat on this page is answering.",
}
const BROWSER_NOTICE = "Runs Chrome's built-in model instead of Qwen. It stays on your device."

const CAN_SEND = new Set<LocalAgentStatus>(["downloaded", "ready", "browser-fallback"])

function DownloadPrompt({ size, onConfirm }: { size: string; onConfirm: () => void }) {
  return (
    <div data-slot="agent-chat-download" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">
        Download the model{size}? It downloads once and stays in this browser.
      </span>
      <Button size="sm" onClick={onConfirm}>
        Download
      </Button>
    </div>
  )
}

function DownloadProgress({ progress }: { progress: number }) {
  const percent = Math.round(progress * 100)
  return (
    <div
      data-slot="agent-chat-progress"
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      <Progress value={percent} aria-label="Downloading the model" className="flex-1" />
      <span>{percent}%</span>
    </div>
  )
}

const TOOL_STATE = {
  running: <LoaderCircle className="size-3 animate-spin" aria-label="Running" />,
  done: <Check className="size-3" aria-label="Done" />,
  failed: <X className="size-3 text-destructive" aria-label="Failed" />,
}

function ToolCard({ message }: { message: Extract<AgentMessage, { role: "tool" }> }) {
  return (
    <details data-slot="agent-chat-tool" className="rounded-md border text-xs">
      <summary className="flex cursor-pointer items-center gap-2 px-2 py-1">
        {TOOL_STATE[message.state]}
        <span className="font-mono">{message.name}</span>
      </summary>
      <pre className="overflow-x-auto border-t px-2 py-1">
        {JSON.stringify(message.input, null, 2)}
      </pre>
      {message.result && (
        <pre className="overflow-x-auto border-t px-2 py-1 text-muted-foreground">
          {message.result}
        </pre>
      )}
    </details>
  )
}

function Messages({ messages, running }: { messages: AgentMessage[]; running: boolean }) {
  // The agent is at work until its answer starts to show.
  const working = running && messages.at(-1)?.role !== "assistant"
  return (
    <div
      role="log"
      aria-label="Conversation"
      className="flex max-h-96 min-h-24 flex-col gap-2 overflow-y-auto text-sm"
    >
      {messages.map((message) =>
        message.role === "tool" ? (
          <ToolCard key={message.id} message={message} />
        ) : (
          <p
            key={message.id}
            className={cn(
              "max-w-[85%] rounded-lg px-3 py-2 whitespace-pre-wrap",
              message.role === "user" ? "self-end bg-primary text-primary-foreground" : "bg-muted"
            )}
          >
            {message.text}
          </p>
        )
      )}
      {working && <LoaderCircle className="size-4 animate-spin" aria-label="Working" />}
    </div>
  )
}

function Status({
  status,
  browser,
  error,
}: {
  status: LocalAgentStatus
  browser: boolean
  error?: string | undefined
}) {
  const message = error ?? (browser ? BROWSER_NOTICE : NOTICE[status])
  return message ? (
    <p
      data-slot="agent-chat-status"
      role={error ? "alert" : "status"}
      className={cn("text-sm text-muted-foreground", error && "text-destructive")}
    >
      {message}
    </p>
  ) : null
}

// Stop while the agent answers, Send otherwise.
function SendButton({
  running,
  disabled,
  onStop,
}: {
  running: boolean
  disabled: boolean
  onStop: () => void
}) {
  const className = "absolute top-1.5 right-1.5 size-8"
  return running ? (
    <Button
      type="button"
      size="icon"
      variant="destructive"
      className={className}
      aria-label="Stop"
      onClick={onStop}
    >
      <Square />
    </Button>
  ) : (
    <Button type="submit" size="icon" className={className} aria-label="Send" disabled={disabled}>
      <ArrowUp />
    </Button>
  )
}

function Composer({
  status,
  placeholder,
  onSend,
  onStop,
}: {
  status: LocalAgentStatus
  placeholder: string
  onSend: (text: string) => void
  onStop: () => void
}) {
  const [draft, setDraft] = useState("")
  const ready = CAN_SEND.has(status) && draft.trim() !== ""
  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault()
    if (!ready) return
    onSend(draft)
    setDraft("")
  }
  return (
    <form className="relative" onSubmit={submit}>
      <Textarea
        aria-label="Message"
        rows={2}
        value={draft}
        placeholder={placeholder}
        className="pr-12"
        onChange={(event) => setDraft(event.target.value)}
        // Enter sends, Shift+Enter breaks the line.
        onKeyDown={(event) => event.key === "Enter" && !event.shiftKey && submit(event)}
      />
      <SendButton running={status === "running"} disabled={!ready} onStop={onStop} />
    </form>
  )
}

// Below the conversation: the download, its progress, or where the agent stands.
// "~580 MB", "~2.8 GB".
function megabytes(bytes: number) {
  const digits = new Intl.NumberFormat("en", { maximumSignificantDigits: 2 })
  return bytes < 1e9 ? `~${digits.format(bytes / 1e6)} MB` : `~${digits.format(bytes / 1e9)} GB`
}

// Below the conversation: the download, its progress, and where the agent stands. While the
// browser's model answers, the engine's download is still offered.
function Notice({ agent, size }: { agent: UseLocalAgentResult; size: string }) {
  const downloads = agent.browser && agent.engine !== "unsupported" ? agent.engine : agent.status
  return (
    <>
      {downloads === "not-downloaded" && <DownloadPrompt size={size} onConfirm={agent.download} />}
      {downloads === "downloading" && <DownloadProgress progress={agent.progress} />}
      <Status status={agent.status} browser={agent.browser} error={agent.error} />
    </>
  )
}

/**
 * A chat with an agent that runs a language model in the browser and controls the page through
 * its tools: the tool calls show as cards, the answer streams in.
 */
export function AgentChat({
  placeholder = "Ask the agent to change the page…",
  className,
  ...options
}: AgentChatProps) {
  const agent = useLocalAgent(options)
  // Chrome sizes and keeps its own model.
  const model = AGENT_MODELS[options.model ?? "small"]
  const size = agent.engine === "unsupported" ? "" : ` (${megabytes(model.size)})`

  return (
    <div data-slot="agent-chat" className={cn("flex flex-col gap-3", className)}>
      <Messages messages={agent.messages} running={agent.status === "running"} />
      <Notice agent={agent} size={size} />
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Composer
            status={agent.status}
            placeholder={placeholder}
            onSend={agent.send}
            onStop={agent.stop}
          />
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="New chat"
          disabled={!agent.messages.length || agent.status === "running"}
          onClick={agent.reset}
        >
          <RotateCcw />
        </Button>
      </div>
    </div>
  )
}

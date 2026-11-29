import { useState, useSyncExternalStore } from "react"
import { Trash2 } from "lucide-react"
import { z } from "zod"

import { AgentChat } from "@/components/ui/agent-chat"
import { Button } from "@/components/ui/button"
import { defineTool } from "@/hooks/use-local-agent"

type Priority = "low" | "medium" | "high"
type Task = { id: number; title: string; priority: Priority; due?: string; done: boolean }
type View = {
  status: "all" | "open" | "done"
  priority: "all" | Priority
  sort: "created" | "due" | "priority" | "title"
}

// The task list lives outside React, so the tools can read and change it from anywhere.
let state = {
  tasks: [
    { id: 1, title: "Book the flights", priority: "high", due: "2026-12-04", done: false },
    { id: 2, title: "Renew the passport", priority: "medium", due: "2026-12-12", done: false },
    { id: 3, title: "Buy a birthday present", priority: "low", done: true },
  ] as Task[],
  view: { status: "all", priority: "all", sort: "created" } as View,
}
let nextId = 4
const listeners = new Set<() => void>()

function set(change: Partial<typeof state>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function find(id: number) {
  const task = state.tasks.find((candidate) => candidate.id === id)
  if (!task) throw new Error(`There is no task ${id}.`)
  return task
}

function change(id: number, update: Partial<Task>) {
  const task = { ...find(id), ...update }
  set({ tasks: state.tasks.map((other) => (other.id === id ? task : other)) })
  return task
}

const RANK = { high: 0, medium: 1, low: 2 }
const ORDER: Record<View["sort"], (a: Task, b: Task) => number> = {
  created: (a, b) => a.id - b.id,
  due: (a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"),
  priority: (a, b) => RANK[a.priority] - RANK[b.priority],
  title: (a, b) => a.title.localeCompare(b.title),
}

function visible({ tasks, view }: typeof state) {
  return tasks
    .filter((task) => view.status === "all" || task.done === (view.status === "done"))
    .filter((task) => view.priority === "all" || task.priority === view.priority)
    .sort(ORDER[view.sort])
}

const id = z.number().int().describe("The id of the task, from get_tasks.")
const priority = z.enum(["low", "medium", "high"])
const due = z.iso.date().describe("The due date, YYYY-MM-DD.")

const addTask = defineTool({
  name: "add_task",
  description: "Adds a task.",
  input: z.object({
    title: z.string().min(1),
    priority: priority.default("medium"),
    due: due.optional(),
  }),
  execute: (input) => {
    const task = { id: nextId++, done: false, ...input }
    set({ tasks: [...state.tasks, task] })
    return task
  },
})

const deleteTask = defineTool({
  name: "delete_task",
  description: "Deletes a task.",
  input: z.object({ id }),
  execute: ({ id }) => {
    find(id)
    set({ tasks: state.tasks.filter((task) => task.id !== id) })
    return `Deleted task ${id}.`
  },
})

// Every action of the page, once: the agent and the browser's agents (WebMCP) use these.
const tools = [
  defineTool({
    name: "get_tasks",
    description: "Lists every task and how the list is filtered and sorted.",
    input: z.object({}),
    execute: () => state,
  }),
  addTask,
  defineTool({
    name: "update_task",
    description: "Changes the title, priority or due date of a task.",
    input: z.object({
      id,
      title: z.string().min(1).optional(),
      priority: priority.optional(),
      due: due.optional(),
    }),
    execute: ({ id, ...update }) => change(id, update),
  }),
  deleteTask,
  defineTool({
    name: "toggle_done",
    description: "Marks a task done, or open again.",
    input: z.object({ id, done: z.boolean() }),
    execute: ({ id, done }) => change(id, { done }),
  }),
  defineTool({
    name: "set_filter",
    description:
      "Shows only open or done tasks, or only those of a priority; 'all' shows every one.",
    input: z.object({
      status: z.enum(["all", "open", "done"]).optional(),
      priority: z.enum(["all", "low", "medium", "high"]).optional(),
    }),
    execute: (filter) => set({ view: { ...state.view, ...filter } }),
  }),
  defineTool({
    name: "sort_tasks",
    description: "Sorts the list by when the tasks were created, by due date, priority or title.",
    input: z.object({ by: z.enum(["created", "due", "priority", "title"]) }),
    execute: ({ by }) => set({ view: { ...state.view, sort: by } }),
  }),
]

const INSTRUCTIONS =
  "You manage the task list on this page. Tasks have an id, a title, a priority (low, medium, high), an optional due date and are open or done."

const control = "h-8 rounded-md border bg-transparent px-2 text-sm"

function Select<Value extends string>(props: {
  label: string
  value: Value
  options: Value[]
  onChange: (value: Value) => void
}) {
  return (
    <select
      aria-label={props.label}
      className={control}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value as Value)}
    >
      {props.options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  )
}

function AddTask() {
  const [title, setTitle] = useState("")
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (title.trim()) addTask.execute({ title: title.trim(), priority: "medium" })
        setTitle("")
      }}
    >
      <input
        aria-label="New task"
        placeholder="New task"
        className={`${control} flex-1`}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button size="sm" type="submit">
        Add
      </Button>
    </form>
  )
}

function TaskList() {
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  )
  const view = current.view
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Select
          label="Status"
          value={view.status}
          options={["all", "open", "done"]}
          onChange={(status) => set({ view: { ...view, status } })}
        />
        <Select
          label="Priority"
          value={view.priority}
          options={["all", "high", "medium", "low"]}
          onChange={(priority) => set({ view: { ...view, priority } })}
        />
        <Select
          label="Sort"
          value={view.sort}
          options={["created", "due", "priority", "title"]}
          onChange={(sort) => set({ view: { ...view, sort } })}
        />
      </div>
      <ul aria-label="Tasks" className="flex flex-col divide-y rounded-md border text-sm">
        {visible(current).map((task) => (
          <li key={task.id} className="flex items-center gap-2 px-3 py-2">
            <input
              type="checkbox"
              aria-label={`Done: ${task.title}`}
              checked={task.done}
              onChange={(event) => change(task.id, { done: event.target.checked })}
            />
            <span className={task.done ? "flex-1 text-muted-foreground line-through" : "flex-1"}>
              {task.title}
            </span>
            <span className="text-xs text-muted-foreground">
              {task.priority}
              {task.due && ` · ${task.due}`}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={`Delete ${task.title}`}
              onClick={() => deleteTask.execute({ id: task.id })}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <AddTask />
    </div>
  )
}

export default function AgentChatDemo() {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <TaskList />
      <AgentChat
        tools={tools}
        instructions={INSTRUCTIONS}
        placeholder="Add a high-priority task to call the bank tomorrow"
        webmcp
        browserFallback
      />
    </div>
  )
}

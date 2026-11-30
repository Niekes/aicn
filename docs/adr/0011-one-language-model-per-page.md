# One language model per page

Context: the agent of `use-local-agent` runs a language model in the
browser - Qwen3 in ONNX with 4-bit weights, 0.6B or 4B (ADR-0010) - through
Transformers.js on WebGPU, and lets it change the page through tools that
the page defines. A page may show more than one chat, and may dictate with
the speech engine of ADR-0001 too. Two copies of a model this size do not
fit the memory of most GPUs.

Decision: one language model per page, beside the speech engine, never in
its place. `use-local-agent.ts` keeps its own worker, model state and
conversations in module state, read through `useSyncExternalStore`, as
`use-speech-to-text.ts` does; every hook of the page shares the model the
first one names, and while one conversation answers, the others read
`busy`. The worker only generates: the agent loop - parse the
`<tool_call>`, check the arguments against the tool's zod schema, run it,
hand back the result, at most five steps - runs on the page, where the
tools have to run anyway, and is written once for the engine and the
browser fallback. The tools are defined once and registered with WebMCP
too, if the page asks. The download is confirmed (ADR-0003), the device
rules are those of ADR-0005, and the browser fallback - Chrome's Prompt API,
on the device - takes over as ADR-0009 says: where the engine cannot run,
and until its model is downloaded where it can, if Chrome's model needs no
download of its own there. The conversation is kept in the engine's chat
format whichever model answers, so the engine takes it over.

Two models, as ADR-0010 says: Qwen3 0.6B as the small model, Qwen3 4B as
the large one, each pinned to a revision in `AGENT_MODELS` beside the hook,
picked with `model="small" | "large"`. A word error rate does not measure an
agent: `scripts/benchmark-agent.mjs` runs 20 prompts on the task list of the
demo in real Chrome, and a prompt is right only if the list ends up as
asked. The large model must get at least 20 % fewer prompts wrong than the
small one, with a median step under about 6 s on an Apple M-series GPU - an
agent's step is waited for once per message, not live. Measured: 0.6B 5 of
20 right, 1.4 s a step; 4B 12 of 20, 5.7 s.

What would reopen it: a page that needs two models at once, a browser model
with tool use good enough to make the download unnecessary, or a model
between the two that clears the bar in less time.

## Considered Options

- **A model per hook.** Rejected: a second chat would load the model twice.
- **The loop in the worker.** Rejected: the tools change the page, which a
  worker cannot reach, and the browser fallback runs on the page only.
- **ajv for the arguments.** Rejected: zod defines the schema once, for the
  chat template, WebMCP and the check, and needs no `new Function`, which a
  strict CSP forbids.
- **Qwen3 1.7B, small or large.** Rejected after a run in Chrome: its
  `q4f16` export is one 1.43 GB file, and creating the session runs out of
  the 4 GB of WebAssembly memory (`std::bad_alloc`). With graph optimization
  off it loads, but a prompt of about 1,000 tokens - the demo's seven tools -
  fails (`table index is out of bounds`).
- **A speed bar of 3 s per step.** Rejected: no candidate is both clearly
  better than 0.6B and that quick; 4B is better by far.
- **A browser fallback that leaves the device.** Not needed: Chrome's Prompt
  API runs Gemini Nano on the device; it is opt-in, as in ADR-0006.

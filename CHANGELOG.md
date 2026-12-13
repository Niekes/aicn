# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.3] - 2026-12-13

### Fixed

- The browser fallback no longer hangs in `finishing` when the browser never
  ends after a stop, as iOS Safari may: after 3 s it hands over the text heard
  so far, or reports `recognition-failed` if it heard nothing (#34).

## [0.5.2] - 2026-12-08

### Fixed

- The speech worker passes the React hooks lint rule, which read its store
  callback, `use`, as React's `use()` (#31).

## [0.5.1] - 2026-12-07

### Fixed

- Every item typechecks in a project with `exactOptionalPropertyTypes` and
  `noUncheckedIndexedAccess` on, as the registry now checks itself.

## [0.5.0] - 2026-12-07

### Added

- `speech-wave`, `SpeechWave`: the wave of Speech Wave Input on its own, for
  a dictation UI of your own; Speech Wave Input uses it (#24).
- `useSpeechToText` reports `opening` while the browser opens the microphone
  and may ask the reader for it; a stop or a cancel then drops the dictation.
  Speech Input waits with a spinner and says so (#21).
- A guide to serving the speech runtime from your own site, offline (#23).

### Changed

- **Breaking:** `useSpeechToText`'s `error` is `{ code, message }`, with
  `code` one of `no-mic`, `recognition-off`, `recognition-failed` and
  `engine-failed`, so a page can translate it (#22).
- The workers declare the `self` they use instead of referencing the
  webworker lib, which clashes with the DOM lib of a project that
  typechecks them with the rest of its code (#25).

### Fixed

- A microphone refused after the reader cancelled reports no error (#21).
- A retry of the download or the load clears the last error (#21).

## [0.4.0] - 2026-12-05

### Added

- `speech-wave-input`, `SpeechWaveInput`: a speech input without live text.
  While you speak, a wave (siriwave's iOS 9 style) follows how loud you are,
  in `--wave-1` to `--wave-3` or the theme's chart colors; the text comes
  once, at the stop. `useSpeechToText` takes `wave` for it, which skips the
  passes while recording, and returns `level`, the loudness from 0 to 1.

## [0.3.0] - 2026-11-30

### Added

- `use-local-agent`, `useLocalAgent`: an agent that runs a language model in
  the browser - Qwen3 0.6B, or 4B with `model="large"` (q4f16) - through
  Transformers.js on WebGPU, in a
  Web Worker - and changes the page through tools the page defines once with
  `defineTool` and a zod schema. The arguments are checked before a tool
  runs, errors go back to the model, five steps at most; the tools can be
  registered with WebMCP (`webmcp`). The model downloads once the reader
  confirms it; `browserFallback` uses Chrome's built-in model where it
  cannot run, and until it is downloaded. One model per page (ADR-0011).
- `agent-chat`, `AgentChat`: the chat for it - the download, the tool calls
  as cards, the streamed answer, Stop and a new chat. Its docs page shows a
  task list the agent controls.
- The engine runs on the CPU where WebGPU with `shader-f16` is missing: an
  8-bit encoder of 0.7 GB on WebAssembly, in Chrome, Edge, Safari and Firefox
  on the desktop (ADR-0008). There is no live text there; the text comes when
  the dictation stops. `useSpeechToText` returns `live` and `downloadSize`.

### Changed

- The registry is renamed `aicn`, local-first AI components for shadcn/ui.
  Install with `npx shadcn add niekes/aicn/<item>`; the docs move to
  <https://aicn.niekes.com>. GitHub redirects the old repository, not
  the old docs.
- Every component runs on the device in the current Chrome, Edge, Safari and
  Firefox on the desktop (ADR-0007); the end-to-end test runs in all four.
- The engine runs Parakeet Ultra, moondream's post-trained Parakeet TDT
  0.6B v3: fewer word errors on every set its card names, most in other
  languages than English, in noise and on long recordings. The download is
  about 1.2 GB instead of 1.3 GB on the GPU; a reader who confirmed the old
  model is asked again, as the new one is not in the cache yet, and the old
  model is removed from the browser's storage on the next visit.

## [0.2.0] - 2026-11-26

### Added

- `browserFallback`, an option of `SpeechInput` and `useSpeechToText`, off by
  default: where the engine cannot run - a phone, a tablet, an iPad, a
  browser without WebGPU and `shader-f16` - the dictation goes to the
  browser's own speech recognition (Web Speech API), with the status
  `browser-fallback` and a note that the audio may leave the device. The
  examples of the docs turn it on.

## [0.1.0] - 2026-11-26

### Added

- `speech-input`, `SpeechInput`: a textarea that takes dictation. The mic
  button records, the live text shows at the cursor while the reader speaks,
  and the final text lands there on stop; Escape cancels. Controlled by
  `value` and `onChange`, so it works with react-hook-form.
- `use-speech-to-text`, `useSpeechToText`: the hook behind it - the
  microphone, a Web Worker and Parakeet TDT 0.6B v3 on WebGPU, one engine
  per page and one dictation at a time. The model downloads once the reader
  confirms it.

### Changed

- The engine runs in every desktop browser whose GPU has WebGPU with 16-bit
  floats (`shader-f16`), no longer only in Chrome and Edge: Firefox runs it,
  with live text every 3 s, and Safari, which keeps the model cached only if
  the page stays in view while it downloads. Phones and tablets, iPad included, stay left out.

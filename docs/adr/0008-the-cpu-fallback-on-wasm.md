# The CPU fallback on WASM

Context: ADR-0007 asks every component to run on the device in the four
desktop browsers. The engine needs WebGPU with `shader-f16` (ADR-0005); a
desktop without it - an older GPU, WebGPU turned off - got a plain textarea.
ADR-0004 rejected WASM as too slow for live text. The fp16 encoder cannot run
on the CPU, but the pinned revision has an int8 encoder of 652 MB, and
parakeet.js runs it with `backend: "wasm"`. On an Apple M5, one pass over
3.7 s / 28 s of speech, from the cache:

| Browser  | One thread    | Threads (cross-origin isolated) |
| -------- | ------------- | ------------------------------- |
| Chromium | 1.1 s / 8.4 s | 0.36 s / 2.3 s                  |
| Firefox  | 1.2 s / 8.9 s | 0.51 s / 3.1 s                  |
| WebKit   | 1.2 s / 8.8 s | 0.37 s / 2.6 s                  |

All three wrote both recordings word for word but one, "Spee" for the clipped
first word of the long one. In WebKit, the load right
after the download failed twice ("Load failed"); loading from the cache then
took 2 s. One Firefox download broke off ("Error in input stream") and
succeeded when tried again. Memory was not measured.

Decision: where the GPU has no `shader-f16`, or there is no WebGPU, the
worker loads the int8 encoder on WASM, with the same int8 decoder. It is the
same engine: the same model, local, behind the same download prompt, which
names the smaller size. A pass over a dictation takes seconds there, so
there is no live text: one pass when the dictation stops, and the input says
the text comes then. The page needs no headers; where it is cross-origin
isolated, onnxruntime-web uses threads by itself, three to four times
faster. Phones and tablets stay excluded. It is always on: it sends nothing
off the device, and the download is confirmed (ADR-0003).

What would reopen it: passes on the CPU short enough for live text, a
memory limit hit by long dictations, which one pass covers whole, or a
Safari that cannot load the model after the download until a reload.

## Considered Options

- **The fp32 encoder on a GPU without `shader-f16`.** Rejected: a 2.4 GB
  download, for GPUs none of the four desktop browsers measured lacks.
- **Live text on the CPU, a pass whenever the last one ends.** Rejected: a
  pass over up to a minute of audio takes about 20 s on one thread, and the
  stop waits for it and for the last pass.
- **An option to turn the CPU off.** Not built: a page that does not want
  the download already gets the reader's confirmation first.

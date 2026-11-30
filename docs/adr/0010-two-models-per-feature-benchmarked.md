# Two models per feature, benchmarked

Status: proposed. Reopens the "one model" part of [ADR-0001](0001-one-engine-parakeet-on-webgpu.md); its "no engine interface" stands.

Context: one model per feature leaves a page no choice between a small
download and the best accuracy. For speech input, Parakeet Redux (about
360 MB) and Parakeet Ultra (about 1.2 GB) both run on parakeet.js, the
runtime the engine already uses, and the 1.3 GB model it started with (v3) is beaten by
Ultra on every set its card names.

Decision: every feature of the registry ships at least two models, three
where a third earns its place: a small model, good enough to be the
default, and a large model that must be clearly better. Clearly better means
at least 20 % fewer word errors (relative) than the small model on the
project's own test set, with a live pass still under about 1 s; a large
model that misses either does not ship. Models of one feature share one
runtime where they can, so a model is data, not code. Each model's metadata
(repository, pinned revision, files with their sizes, languages, download
size and memory, error rates, speed per browser, and when to use it) sits in
one typed list beside its hook; the model download check, the size the
reader confirms and the docs table all read it. A Playwright script runs
every model on a fixed audio set in real Chrome and Safari and writes the
numbers into that list; it runs by hand on a machine with a GPU, not in CI.
The page's developer picks the model with a prop that names the role,
`model="small" | "large"`, so a model can be replaced without breaking a
page; the small model is the default; the reader does not choose.

For speech input, the test set is fixed before any measurement: clips of
5 to 30 s from FLEURS (CC-BY-4.0) in English, German and one more language,
at least two clips in background noise and one recording of about a minute,
each group with about as many words as the others. The 20 % counts word
errors over the whole set.
Speech input ships two models: the 1.3 GB model it started with (v3) is beaten on every
set and is no third. Parakeet Ultra replaces it first, as the large model,
in a change of its own. Parakeet Redux becomes the small model, and so the
default, only once it passes the measurement; pages without `model` then
download about 360 MB instead of 1.3 GB and hear worse in noise, which the
changelog names as a change of behaviour.

What would reopen it: a feature where no second model clears the bar, or
models of one feature that cannot share a runtime.

## Considered Options

- **One model per feature (ADR-0001).** Rejected: no choice between size
  and accuracy, and nothing to measure a model against.
- **The reader picks the model.** Rejected: the reader already confirms the
  download (ADR-0003); a second decision is the developer's to make.
- **Benchmarks in CI.** Rejected: CI machines have no GPU to measure on.

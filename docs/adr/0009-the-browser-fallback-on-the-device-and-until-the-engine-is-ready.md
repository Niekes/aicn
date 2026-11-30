# The browser fallback on the device, and until the engine is ready

Status: proposed. Reopens the cloud part and the "only where the engine cannot run" part of [ADR-0006](0006-the-browser-fallback-opt-in.md).

Context: ADR-0006 named `processLocally` in Chrome as what would reopen it.
Chrome now ships it: `SpeechRecognition.available({ langs, processLocally: true })`
says whether the language pack is on the device, and a recognition with
`processLocally = true` keeps the audio local. Separately, a desktop that can
run the engine has no dictation at all until the reader confirms and finishes
the 1.2 GB model download (ADR-0003).

Decision: with `browserFallback` on, the browser fallback asks for on-device
recognition where `available()` says `"available"`, and the input warns that
the audio may leave the device only when it does not run on the device. The
browser fallback also takes the dictation on a desktop that can run the
engine while the model download is unconfirmed or unfinished; once the model
is ready, the engine takes the next dictation, never a running one.

`browserFallback` stays off by default, on the device or not: installs keep
today's behaviour until on-device recognition is confirmed on the iPad. The
browser fallback never calls `install()`: a language pack that is not already
on the device means the dictation runs as in ADR-0006, so there is no second
download for the reader to confirm.

What would reopen it: `processLocally` missing or broken where the browser
fallback matters most (Safari on the iPad), or `install()` that never settles.

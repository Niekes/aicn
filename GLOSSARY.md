# aicn

Shared language for the registry of local AI components. The terms here
describe what the reader does and sees, not how the code does it.

## Speech input

**Dictation**:
One recording, from the click on the microphone until it is stopped or
cancelled. One input dictates at a time on a page.
_Avoid_: recording session, utterance, take

**Live text**:
The provisional text shown during a dictation, at the cursor, while the
reader speaks. It may still change.
_Avoid_: partial, interim result, preview

**Final text**:
The text after the last pass, when the dictation is stopped. It replaces the
live text and becomes part of the input's value.
_Avoid_: result, transcript, committed text

**Wave**:
The animation of the reader's voice during a dictation, shown in place of the
live text; it follows how loud the reader speaks and lies flat in silence.
_Avoid_: waveform, visualizer, Siri wave

**Waiting for the microphone**:
The start of a dictation while the browser opens the microphone and may ask
the reader for permission; nothing is recorded yet, and stopping it drops the
dictation.
_Avoid_: permission prompt, connecting

**Model download**:
The one-time loading of the model into the browser's cache, which the reader
confirms before it starts.
_Avoid_: install, setup, fetch

**Model**:
One set of weights the engine can run for a feature, with its metadata:
size, languages, accuracy, speed, and when to use it.
_Avoid_: checkpoint, variant, flavour

**Small model**:
The default model of a feature: the smallest download that is good enough.
_Avoid_: lite, fast model, tiny

**Large model**:
The bigger model of a feature, offered only because it is clearly more
accurate than the small model.
_Avoid_: pro, full model, best model

**Engine**:
The model and the runtime that turn a dictation into text, or that run the
agent.
_Avoid_: backend, provider, recognizer, ASR

**Browser fallback**:
The browser's own model, if the page turns it on: it takes over where the
engine cannot run, and until the engine's model download is confirmed and
finished where it can. For a dictation it is the browser's speech
recognition, on the device where the browser offers that, else the audio may
go to the browser's maker; for the agent it is the browser's language model,
which runs on the device.
_Avoid_: native engine, Web Speech engine, cloud mode

## Agent

**Agent**:
The language model and the loop around it, which reads a message, calls
tools to change the page, and answers.
_Avoid_: assistant, bot, copilot

**Tool**:
An action the page offers the agent: a name, a description, an input schema
and the function that runs it. Browser agents reach the same tools through
WebMCP.
_Avoid_: function, action, command

**Tool call**:
One request of the agent to run a tool, with its arguments; the chat shows it
as a card, with what went back to the model.
_Avoid_: invocation, function call

**Step**:
One pass of the model over the conversation, which ends in tool calls or an
answer. A message runs at most five.
_Avoid_: turn, iteration, round

**Answer**:
The agent's text to the reader after its last step.
_Avoid_: response, completion, reply

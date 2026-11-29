# Every component in the four desktop browsers

Context: the registry is renamed `aicn`, local-first AI components for
shadcn/ui. A page that installs a component has readers in Chrome, Edge,
Safari and Firefox; a component that runs in one browser alone is no
building block for it. ADR-0004 let the engine run in Chromium only;
ADR-0005 measured Safari and Firefox and let them in, Firefox slower. Phones
and tablets lack the memory for the models measured so far.

Decision: every component runs on the device in the current stable Chrome,
Edge, Safari and Firefox on the desktop: the reader gets its output there
without anything leaving the machine. Speed is a quality the docs name, not
a condition: Firefox, about 3 s a pass, still counts. Elsewhere - a phone, a
tablet, a GPU the engine cannot use - the component stays a plain control
that works without it and says why. A component that cannot meet this does
not join the registry. The Playwright test drives the demo in all four (WebKit
for Safari, with a fake microphone and a fake worker); the real engine is
tried by hand in each before a release.

What would reopen it: a fifth desktop browser with a real share of readers,
or a component worth having that one of the four cannot run.

## Considered Options

- **Every browser, phones included.** Rejected: no model measured fits a
  phone, so no component would join.
- **The last two versions of each browser.** Rejected: a matrix one
  maintainer cannot keep up; the current stable one is what readers run.
- **Chromium first, the others when they catch up.** Rejected: that is
  ADR-0004, and the other browsers caught up.

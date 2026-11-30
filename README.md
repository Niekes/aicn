<p align="center">
  <a href="https://github.com/sponsors/niekes"><img src="https://img.shields.io/badge/Sponsor_aicn-EA4AAA?logo=githubsponsors&logoColor=white&style=for-the-badge" alt="Sponsor aicn"></a>
</p>

<p align="center">
  <strong>Local-first AI components for <a href="https://ui.shadcn.com">shadcn/ui</a>.</strong><br>
  The model runs in the browser: nothing leaves the machine, and there is no server to pay for.<br>
  Free and open source, kept alive by one maintainer and the people who sponsor the work.
</p>

<p align="center">
  <a href="https://github.com/niekes/aicn/actions/workflows/main.yml"><img src="https://github.com/niekes/aicn/actions/workflows/main.yml/badge.svg" alt="Build"></a>
  <a href="https://github.com/niekes/aicn/actions/workflows/main.yml"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fniekes%2Faicn%2Fmain%2F.github%2Fbadges%2Fcoverage.json" alt="Coverage"></a>
  <a href="https://fallow.tools/docs/explanations/health/"><img src="https://raw.githubusercontent.com/niekes/aicn/main/.github/badges/health.svg" alt="fallow health"></a>
  <a href="https://ui.shadcn.com/docs/registry"><img src="https://img.shields.io/badge/shadcn-registry-000000?logo=shadcnui&logoColor=white" alt="shadcn registry"></a>
  <a href="https://www.npmjs.com/package/parakeet.js"><img src="https://img.shields.io/npm/v/parakeet.js?label=parakeet.js" alt="parakeet.js version"></a>
  <a href="https://github.com/niekes/aicn/blob/main/LICENSE"><img src="https://img.shields.io/github/license/niekes/aicn" alt="License"></a>
  <img src="https://img.shields.io/badge/TypeScript-Ready-blue" alt="TypeScript">
  <a href="https://github.com/niekes/aicn"><img src="https://img.shields.io/github/stars/niekes/aicn" alt="GitHub stars"></a>
  <a href="https://github.com/sponsors/niekes"><img src="https://img.shields.io/github/sponsors/niekes?logo=GitHub+Sponsors&logoColor=%23EA4AAA&style=flat" alt="GitHub Sponsors"></a>
</p>

<p align="center">
  <a href="https://aicn.niekes.com/docs">Docs</a> ·
  <a href="https://aicn.niekes.com/docs/installation">Installation</a> ·
  <a href="https://aicn.niekes.com/docs/components">Components</a> ·
  <a href="https://aicn.niekes.com/docs/how-it-works">How it works</a>
</p>

---

<table>
    <tr style="background-color: #f6f8fa">
        <td><a target="_blank" href="https://aicn.niekes.com/docs/components/speech-input"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/examples/speech-input-dark.gif"><img src="assets/examples/speech-input-light.gif" alt="Speech Input"></picture></a></td>
    </tr>
</table>

A textarea that takes dictation: the words show at the cursor while you talk, and the final text lands there when you stop. [Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra), moondream's post-trained [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), runs in Chrome, Edge, Firefox and Safari on the desktop: on the GPU through WebGPU, else on the CPU through WebAssembly, without live text. The model is about 1.2 GB, 0.7 GB for the CPU: it downloads once the reader confirms it, and stays in the browser.

## Sponsor aicn

**aicn** is free, and it always will be. There is no company behind it — just one maintainer working in spare time — so the cost of keeping it alive is paid for by the people who depend on it.

If aicn saves you time, [become a sponsor](https://github.com/sponsors/niekes).

| Tier        | What you get                                                                                |
| ----------- | ------------------------------------------------------------------------------------------- |
| **$5/mo**   | Your name in the [sponsors list](#sponsors) and my sincere thanks                           |
| **$25/mo**  | The above, plus your logo in the README and on the docs site, and priority issue triage     |
| **$100/mo** | The above, plus direct email access for feature requests and a mention in the release notes |

Where the money goes:

- **Issue triage and bug fixes.** Sponsorship buys a reply within a couple of days instead of whenever I get to it.
- **Components that keep up.** Keeping the registry in step with shadcn/ui, React, Tailwind CSS, WebGPU and the models.
- **The documentation site.** Hosting, builds and the live examples.
- **Time for new work.** More local AI components, and faster inference on more devices.

Prefer a one-off? The [sponsor page](https://github.com/sponsors/niekes) also takes one-time contributions.

**Need a company sponsorship or an invoice?** [Get in touch](mailto:s@niekes.com).

## Sponsors

Thank you to the people who make this possible. Sponsors at $25/mo and above get their logo in this README and on the docs site; everyone gets their name below.

<!-- New sponsors go below this line, one per line. -->

## Using aicn

```bash
npx shadcn@latest add niekes/aicn/speech-input        # the textarea that takes dictation
npx shadcn@latest add niekes/aicn/use-speech-to-text  # the hook behind it, for a UI of your own
```

Everything else lives in the [documentation](https://aicn.niekes.com/docs): [installation](https://aicn.niekes.com/docs/installation), the [components](https://aicn.niekes.com/docs/components) and [how it works](https://aicn.niekes.com/docs/how-it-works). For an AI assistant, [llms.txt](https://aicn.niekes.com/llms.txt) lists every page and [llms-full.txt](https://aicn.niekes.com/llms-full.txt) holds them all.

aicn is not affiliated with shadcn/ui.

## Licenses

The code is [BSD-3-Clause](LICENSE). The model is moondream's Parakeet Ultra, based on NVIDIA's Parakeet TDT 0.6B v3, both licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/): credit it on a page that uses it. parakeet.js is MIT. See [NOTICE](NOTICE).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=niekes/aicn&type=date&legend=bottom-right)](https://www.star-history.com/#niekes/aicn&type=date&legend=bottom-right)

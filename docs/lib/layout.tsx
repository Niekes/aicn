import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared"

export const githubUrl = "https://github.com/niekes/aicn"

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: "aicn" },
    githubUrl,
    links: [{ text: "Sponsor", url: "https://github.com/sponsors/niekes", external: true }],
  }
}

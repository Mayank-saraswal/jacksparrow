# Hedwigs interaction research and design decisions

23 December 2026 · [Application audit](assistant-research.md) · [Delivery and measurements](assistant-delivery.md) · [Architecture](architecture.md)

## Evidence

Firecrawl retrieved the following public sources. Social posts helped shortlist libraries. They do not establish a popularity ranking, user preference or the accessibility of this app.

| Source | Observation | Decision |
|---|---|---|
| [BenjaminUIX on X, 30 November](https://x.com/BenjaminUIX/status/2127429133726839125) | Names shadcn/ui, coss ui and other libraries for common and specialized controls. | Check release notes and the actual interactions behind the examples before introducing dependencies. |
| [Zernonia on X, 22 December](https://x.com/zernonia/status/2135393599089184914) | Discusses separating the behavior of a component from its framework-specific rendering. | Treat the drawer, tab focus, input and state restoration as behaviors we can exercise with keyboard and touch layouts. Keep custom art, type and navigation. |
| [Base UI releases](https://base-ui.com/react/overview/releases/v1-10-0) and [the published package](https://www.npmjs.com/package/@base-ui/react/v/1.10.0) | The 18 December 1.10.0 release addresses mobile drawer gestures and keyboard handling. The package is MIT-licensed and supports this React 19 app. | Pin 1.10.0 in Bun. Import [Drawer](https://base-ui.com/react/components/drawer) and [Tabs](https://base-ui.com/react/components/tabs) through their public subpaths. Keep the rest of the existing component system. |
| [coss drawer](https://coss.com/ui/docs/components/drawer), [shadcn changelog](https://ui.shadcn.com/docs/changelog) and [AI Elements](https://ui.shadcn.com/docs/ai-elements) | Styled controls and chat building blocks offer starting points. | Direct primitives let us implement our own motion, focus styling and breakpoints. No registry code or agent traces in default chat. |
| [Motion performance guide](https://motion.dev/docs/react-reduce-bundle-size), [NumberFlow](https://number-flow.barvian.me/) | Both offer more complex animation options. Motion documents ways to limit client code. | The selected tab follows its measured bounds with CSS. Simple transforms and reduced motion suffice here. Leave the existing calendar animation independent. |
| [DM Sans](https://github.com/google/fonts/tree/main/ofl/dmsans), [Newsreader](https://github.com/google/fonts/tree/main/ofl/newsreader) | The families include variable faces and OFL terms. | Self-host WOFF2 and include their licenses. Use Newsreader for the greeting and display type, DM Sans for controls and reading. |

## Interaction plan and implementation

1. Make the first useful action a real request. A tab-local draft stays out of the URL, is consumed once, expires after 15 minutes and waits for a manual send after authentication. A blocked storage write offers a copy-and-open fallback. Avoid writing sensitive text into shared previews or running a model while someone explores the examples.
2. Pair a custom illustrated valley and folded bird with a concise headline. Carry the mark and typography into the quieter workspace. Keep example answers explicitly labeled. Check [desktop](screens/desktop-landing.png), [mobile](screens/mobile-landing.png), [320px dark mode](screens/mobile-narrow-dark.png) and [the menu](screens/mobile-menu.png).
3. Replace ad hoc navigation toggling with a controlled modal drawer. Keep the desktop links visible. Support Escape, focus return, visible focus, safe-area insets and a clickable close control. Follow the selected example using ArrowLeft and ArrowRight with a named panel. See [sample](screens/mobile-examples.png) and [browser assertions](../tests/browser.mjs).
4. Reconcile the existing inbox feature with the chat home. The incoming feature relied on an unavailable insight model. The merged implementation reads recent personal Gmail priorities and uses a local dismissal receipt. It leaves message state unchanged. Reuse the existing approval route to act.
5. Make unfinished work understandable on mobile and desktop. Explicit questions have a return link, a deadline and a cancel action. A reminder still missing a time cannot be activated from the watch controls. The same pending item appears in the attention summary. Test competing replies, a reconnect and an answer sent to the wrong conversation.

## Assumptions to verify

The artwork and typography are design choices. No user study has established an improvement in activation. Chromium checks exercise synthetic accounts and CSS viewport sizes. Production font delivery, assistive technologies, on-screen keyboards, real swipe physics, physical phones and returning through a live OAuth session still need device validation. Measure first input latency and successful first requests separately from authenticated completion and notification ratings.

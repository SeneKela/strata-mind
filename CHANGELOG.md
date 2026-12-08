# Changelog

## 1.0.3

Maintenance release. No change to how maps are generated or edited.

- **Type safety:** removed an unnecessary frontmatter type assertion in the controller; the optional 1.13+ settings methods are probed through a typed helper instead of `Partial<Pick<…>>` casts.
- **Repository:** broader `.gitignore` and `.eslintignore` (build output, caches, coverage, local vaults, environment files).

## 1.0.2

Fixes from the Obsidian community-directory review. No change to how maps are generated or edited.

- **Settings** use Obsidian's declarative settings API: they appear in Obsidian's settings search (1.13+) and use the native look. Older Obsidian versions get the same settings through a built-in fallback.
- **Dependencies:** removed `zod` (security advisory below 4.6.6). The model output is now validated by a small built-in checker with the same repair messages. Removed `builtin-modules` (Node's own `node:module` is used). `main.js` is about 56 KB smaller.
- **Popout windows:** all timers use `window.setTimeout` / `window.clearTimeout`, and DOM type checks use Obsidian's cross-window `instanceOf`.
- **Code quality:** no unbound methods, no unnecessary type assertions, no promise passed where a void callback is expected, no deprecated API (`setDynamicTooltip`, global `JSX` namespace).
- **Tooling:** type-aware lint and a deprecated-API check run in CI and before every release.

## 1.0.1

- Repository: full TypeScript source, tests and build configuration published; recognized MIT `LICENSE` (third-party credits in `NOTICE`).
- Releases: built from source by GitHub Actions, with GitHub artifact attestations for `main.js`, `styles.css` and `manifest.json`.
- CSS: no `!important` and no `:has()`; animations run only when the system doesn't ask for reduced motion.
- No inline style writes. README documents the only clipboard use.

## 1.0.0

First public release: one-click mind maps from any note with a local model through Ollama, live streaming and Stop, sync with the note, canvas editing, AI summaries, click-to-source, version history, map preview in notes, `.canvas` and Markdown export, guided Ollama setup, result cache, and Strata Links integration.

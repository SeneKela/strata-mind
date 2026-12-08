# Releasing 1.0.3 (includes the 1.0.2 review fixes)

| Review item | Fix |
|---|---|
| `builtin-modules` should be replaced | Removed. `esbuild.config.mjs` uses Node's `builtinModules` from `node:module`. |
| `setTimeout` / `clearTimeout` (cache.ts, stream.ts) | `window.setTimeout` / `window.clearTimeout` everywhere; ESLint `no-restricted-globals` blocks regressions. |
| Unnecessary assertions (cache.ts:124, MindNode.tsx:95) | Removed; `no-unnecessary-type-assertion` is on. |
| `instanceof HTMLElement` (controller.ts) | `node.instanceOf(HTMLElement)`; other DOM checks no longer use `instanceof`. ESLint rule blocks regressions. |
| `getSettingDefinitions()` missing / `display` deprecated | Settings are declared with the declarative API (search on 1.13+). `display()` stays only as a fallback renderer for Obsidian < 1.13 and is never called by the plugin itself. |
| `setDynamicTooltip` deprecated | Removed (sliders use `displayFormat`). |
| Unbound methods (App, Banners, EmptyState, History, Inspector, ItemPicker, RunButton, Toolbar, useFlowProjection) | Props and host interfaces use function-typed properties; store/view members are arrow functions. `unbound-method` is on. |
| Promise in void callback (onboarding.ts) | Listener calls `void this.applyUrl(…)`; `no-misused-promises` is on. |
| Global `JSX` namespace | `ReactElement` everywhere; ESLint rule + deprecated-API check block regressions. |
| `zod` advisory (< 4.6.6) | `zod` removed; validation is hand-written in `src/ai/schema.ts` (tests cover the error messages). |

`npm run lint` = type-aware ESLint (`plugin:@typescript-eslint/recommended-type-checked` + the rules above) **and** `scripts/check-deprecated.mjs`, which fails on any API marked `@deprecated` in the installed `obsidian` typings (1.14.4).

## Steps

1. Replace the repository contents with this folder (keep your `.git` folder). Commit `package-lock.json` as is (it points to registry.npmjs.org): the reproducible-build check depends on it.
2. Commit and push to `main`, wait for **CI** to pass.
3. Tag and push: `git tag 1.0.3 && git push origin 1.0.3`.
4. The **Release** workflow publishes `main.js`, `manifest.json`, `styles.css` with attestations.
5. Re-run the scan in the community directory.

The prebuilt plugin zip delivered with this repository is what CI is expected to produce from this source; use it only for a manual install test. For the directory, always publish the CI-built release (it's the one the byte-for-byte build check and the attestations refer to).

# Launch checklist — Strata Mind 1.0.0

This file is for you, not for users. Delete it from the repo once you've submitted the plugin.

## 1. Repository

- [ ] Create a **public** GitHub repo, e.g. `strata-mind`. The plugin source (`src/`, `tests/`, `package.json`, `esbuild.config.mjs`…) comes from `strata-mind-source-0.9.0.zip`.
- [ ] Copy every file from this kit to the repo root, replacing existing files: `README.md`, `LICENSE`, `CHANGELOG.md`, `manifest.json`, `versions.json`, `.github/`.
- [ ] In `package.json`, set `"version": "1.0.0"`.
- [ ] `.gitignore` must exclude `node_modules/`, the root `/main.js` and `/styles.css` (they are build output, attached to releases), and `cache.json`.
- [ ] Add the screenshots below in `docs/`.

## 2. Screenshots for the README

The directory page shows an excerpt of the README with its images. Take these from a real vault (light theme, window about 1400×850):

| File | What to show |
|---|---|
| `docs/hero.png` | A note on the left, its map on the right, with a few people/projects nodes. |
| `docs/editing.png` | A selected node with its panel open (summary + Strata Links item) and the version history panel. |

## 3. Code fixes reviewers usually request

These are common review comments from Obsidian's plugin guidelines that apply to the current code. Fix them before the first release so the review goes faster.

- [ ] **No plugin-name heading in settings.** Guideline: no top-level heading with the plugin name. In `src/settingsTab.ts`, delete the "Strata Mind / Mind maps from your notes…" header block (`sm-set-header`) and its CSS.
- [ ] **Section headings through the API.** Replace the custom `sm-set-group-title` divs with `new Setting(el).setName("Maps").setHeading()`. Keep the first group ("Model") without a heading, as the guidelines suggest for general settings. Use no "settings" in headings (already done).
- [ ] **No direct `style` writes.** In `src/ui/onboarding.ts`, the download progress sets `this.pullFill.style.width`. Use `this.pullFill.setCssProps({ "--sm-progress": … })` and `width: var(--sm-progress)` in CSS.
- [ ] **Private APIs, documented and guarded.** `app.setting` (opening the settings tab) and `app.plugins` (finding Strata Links) aren't public. Both are already optional-chained so they fail safely. Keep a one-line comment on each, because reviewers ask.
- [ ] **Console.** Only `console.debug` behind the *Debug logging* setting; nothing is logged by default. ✔
- [ ] **Commands.** IDs don't include the plugin ID, and there are no default hotkeys. ✔
- [ ] **Mobile.** No Node/Electron APIs (only `fetch`, `requestUrl`, `navigator.clipboard`), so `isDesktopOnly: false` is correct. ✔
- [ ] **Description.** 184 characters, starts with an action, ends with a period, doesn't contain "Obsidian". ✔
- [ ] **minAppVersion 1.7.2.** Uses `fileManager.trashFile` (1.6.6) and awaits `workspace.revealLeaf` (1.7.2), and matches Strata Links. ✔
- [ ] **Network and file disclosures in the README.** Ollama URL, ollama.com link, cache.json, reading Strata Links' data, edits made to notes. ✔

## 4. Test on a clean vault

- [ ] A new vault with only Strata Mind: the setup window opens; a map generates; Stop works.
- [ ] With Strata Links 4.7+: people, projects and accounts appear with badges; the picker links an item.
- [ ] Turn auto-sync on, edit the note: the map updates once and doesn't restart mid-run.
- [ ] Reopen Obsidian: an unchanged note regenerates instantly (cache), and maps reopen with their layout.
- [ ] Mobile (optional): Ollama on a computer on the same network.
- [ ] Disable and re-enable the plugin: no duplicate header icons, no errors in the console.

## 5. Release

```bash
npm ci && npm run lint && npm test && npm run build
git add -A && git commit -m "Strata Mind 1.0.0"
git tag 1.0.0          # no "v" prefix: the tag must equal manifest.json's version
git push origin main --tags
```

The included GitHub Action builds and creates a **draft** release with `main.js`, `manifest.json` and `styles.css`. Open it on GitHub, check the three files are attached, and click **Publish**.

## 6. Submit to the community directory

1. Go to **community.obsidian.md** and sign in with your Obsidian account.
2. Link your GitHub account (this proves you own the repo).
3. Add the plugin and point it to the repo. The directory checks `manifest.json`, the release and its files.
4. Use this text if you're asked for a summary:

> Strata Mind turns any note into an editable mind map using a local AI model through Ollama. No cloud and no telemetry: note text only goes to the user's own Ollama server. Maps are saved as .mindmap files next to the note, stay in sync as the note changes, and keep the user's edits. Optional integration with Strata Links shows people, projects and accounts as linked nodes.

5. Answer review comments in the submission thread; fix them in the code, then publish a new release with a higher version (e.g. `1.0.1`), adding it to `versions.json`.

## 7. After publishing

For every update, bump `version` in `manifest.json` and `package.json`, add `"x.y.z": "<minAppVersion>"` to `versions.json`, add a `CHANGELOG.md` entry, then tag and push. Obsidian picks up new releases automatically.

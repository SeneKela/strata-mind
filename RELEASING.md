# Fixing the community-directory scan and releasing 1.0.1

This file is for maintainers. It explains how each scan result is addressed.

| Scan result | Fix in this repository |
|---|---|
| **Source code — No source files** | The repo now contains the full source (`src/`), tests (`tests/`), `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.mjs`. Only the build output (`/main.js`, `/styles.css`) is git-ignored; it's attached to releases. |
| **License — not recognized** | `LICENSE` is now the unmodified MIT text, which GitHub's license detector (Licensee) recognizes. The Apache-2.0 credit for the avatar code moved to `NOTICE`. `package.json` declares `"license": "MIT"`. |
| **Releases — missing artifact attestations** | `.github/workflows/release.yml` builds from source and runs `actions/attest-build-provenance` on `main.js`, `styles.css` and `manifest.json` before publishing the release. |
| **CSS lint — `!important`** | Removed everywhere; theme overrides use more specific selectors. `tests/lint.test.ts` fails the build if one comes back. |
| **CSS lint — `:has`** | Replaced by a `has-action` class on banners. Also guarded by `tests/lint.test.ts`. |
| **Behavior — Clipboard access** (recommendation) | Only `navigator.clipboard.writeText`, behind an explicit command. Disclosed in the README; never reads the clipboard. |

## Steps

1. **Replace the repository contents** with this folder (keep the `.git` folder of your repo).
   Check that GitHub now shows `src/`, `tests/`, `package.json` and `LICENSE` at the root, and that the repo's *About* box says **MIT license**.
2. **Done:** the banner URL in `esbuild.config.mjs` and the *Verify a release* command in the README both use `SeneKela`.
3. **Done:** the README's two screenshots (`docs/hero.png`, `docs/editing.png`) are not available yet, so the two `![…](docs/…)` lines were removed to keep the README free of broken references. Re-add the screenshots and those two image lines once the artwork exists.
4. **Repository settings:** *Settings → Actions → General → Workflow permissions* → **Read and write permissions**. Attestations need a **public** repository (or GitHub Enterprise Cloud for private ones).
5. Delete the old `1.0.0` release if it only contained hand-uploaded files (optional, but keeps history clean).
6. Release 1.0.1:
   ```bash
   npm ci && npm run lint && npm test && npm run build   # optional local check
   git add -A && git commit -m "Strata Mind 1.0.1: source, MIT license, attestations, CSS fixes"
   git push origin main
   git tag 1.0.1 && git push origin 1.0.1
   ```
7. Wait for the **Release** workflow to finish. The release page should list three assets, and the repo's *Attestations* tab (under Actions) should show three attestations.
8. In the community directory, **re-run the scan** on your submission.

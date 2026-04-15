# QA Checklist (Pre-Launch)

Run date: 2026-04-15

## Automated checks

| Check | Result | Notes |
|---|---|---|
| JS syntax (`script.js`) | PASS | `node --check` clean |
| Main pages load (`/`, `/index.html`) | PASS | HTTP 200 on local static server |
| Deep-link route on plain static server (`/transfer/from-.../to-...?amount=...`) | FAIL (expected in this setup) | Returns 404 without SPA rewrite/fallback server behavior |
| `404.html` parity with `index.html` | PASS | Files are identical (same length/content) |
| Lint diagnostics | PASS | No IDE lint issues in updated files |

## Manual checks (completed)

Validated in browser on target host:

1. **Estimator intro flow** - PASS
   - Fresh load (no query): only form-focused content shown.
   - Submit: results + follow-up sections appear.

2. **Deep-link behavior** - PASS
   - Open and reload `/transfer/from-angola/to-namibia?amount=300`.
   - Confirm no path duplication, no broken assets, correct corridor + amount.

3. **Row click behavior** - PASS
   - Bitcoin rows open Bitkit in new tab.
   - Non-Bitcoin rows open provider destination/search fallback.

4. **Responsive checks** - PASS
   - Mobile: table horizontal scroll, buttons/touch targets, top bar.
   - Desktop: spacing/hierarchy and ranking readability.

5. **Copy-link behavior** - PASS
   - “Copy share link” button updates text to success and resets.

6. **Launch screenshots** - PASS
   - Captured:
     - `assets/screenshots/desktop-home.png`
     - `assets/screenshots/desktop-filled.png`
     - `assets/screenshots/mobile-home.png`

## Launch readiness summary

- Code-level and manual checks: ready.
- Deep-link behavior validated on target host.
- Remaining action: publish launch build.

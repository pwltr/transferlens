# TransferLens — Execution Plan

Execution-only tracker. Product requirements live in `Docs/Spec.md`.  
Open questions and backlog risks live in `Docs/OpenIssues.md`.

## Current sprint (hackathon scope)

- [x] Prepare launch screenshots.
- [x] Publish launch build.

## Post-hackathon queue

- [ ] Low-confidence copy dampening and/or ranking guardrails.
- [ ] Method/payout lens (if data coverage supports it).
- [ ] Dynamic corridor-specific title/description updates.
- [ ] Real analytics backend wiring and payload verification.
- [ ] Multi-currency support (if/when data model expands).
- [ ] Expand live quote coverage beyond USD-origin corridors (requires amount-currency handling and/or FX conversion layer).

## Notes

- Local dev for deep links requires SPA fallback (for example: `npx serve -s .`).
- Automated and manual QA snapshot is in `Docs/QA-Checklist.md`.

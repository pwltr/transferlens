# TransferLens — Open Issues

Working list of unresolved items and post-launch risks.  
For implementation status, see `Docs/Plan.md`.  
For product requirements, see `Docs/Spec.md`.

## Remaining launch risks (hackathon)

### 1) Sample reliability vs ranking confidence

- **Issue:** Some corridor/provider rows are based on low sample counts.
- **Risk:** Top-ranked options may look overly definitive.
- **Hackathon decision:** Keep as-is for launch; treat as known limitation.
- **Follow-up:** Add low-confidence dampening and/or ranking guardrails post-hackathon.

### 2) Corridor spot-check coverage

- **Issue:** Not all priority corridors are manually validated yet.
- **Risk:** Outliers or import quirks may slip into launch.
- **Follow-up:** Spot-check 10 representative corridors before publish.

### 3) Analytics still placeholder-only

- **Issue:** Event hooks exist but backend is not wired.
- **Risk:** Limited launch measurement.
- **Follow-up:** Wire backend and validate event payloads in post-launch iteration.

## V1.1 backlog (important, not blocking launch)

### 7) Recipient readiness checklist

- Add a “Before you send” compatibility checklist in estimator results.

### 8) FX spread advanced input

- Add optional FX spread input to improve amount-received realism.

### 9) Region-aware guidance upgrade

- Upgrade from disclaimer-only to country selector + mapped next steps.

### 10) Shareable result artifact

- Add OG/share image generation for social distribution.

### 11) Measurement experiments

- Add controlled channel windows and landing variants for stronger attribution inference.

### 12) Trusted provider mode

- Add optional “trusted provider subset” mode (e.g. Wise + major banks) to reduce noise from obscure providers.

## V1.1 follow-up tracker

- [ ] Draft requirements for country selector + region-to-options mapping format.
- [ ] Define recipient readiness checklist content and placement in estimator results.
- [ ] Add FX spread advanced input design (field rules + copy + defaults).
- [ ] Define shareable result artifact spec (image layout + text truncation rules).
- [ ] Define channel experiment protocol (window duration, success criteria, reporting format).
- [ ] Convert each v1.1 item into a scoped build task with acceptance criteria.
- [ ] Define low-sample ranking guardrails (badge, sorting penalty, or filter toggle).
- [ ] Define trusted-provider subset policy and update cycle.

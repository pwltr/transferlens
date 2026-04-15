# TransferLens — Build-Ready Spec v2 (Provider Ranking)

## Product

- **Name:** `TransferLens`
- **Format:** Single page:
  - `index.html`: `Provider Ranking Estimator`
- **Primary goal:** Provide a credible corridor-level ranking of transfer options where Bitcoin rails are compared alongside real providers.

---

## URLs, SEO, CTA

- **Page slug:** `/transferlens`
- **Page title:** `TransferLens | Compare Transfer Options by Corridor`
- **Meta description:** `Compare transfer options for your corridor by modeled fee, speed, and confidence, with transparent assumptions and sources.`
- **Share URL pattern:** `/transfer/from-{from-slug}/to-{to-slug}?amount={usd}`
- **Primary CTA label:** `Get Bitkit`

---

## Tool: Provider Ranking Estimator

### Inputs

- `send_amount_usd` (number, required, min 10, max 50,000)
- `from_country` (required)
- `to_country` (required)

### Data model

- Corridor data comes from RPW latest period.
- Per corridor, importer stores:
  - `providers[]` from RPW `firm` + `firm_type`
  - provider-level `percent` (all-in cost %), `speed`, `sample_count`, `confidence`
  - corridor `last_updated` and `source_id`

### Ranking output

- Ranked list sorted by estimated fee at entered amount.
- Rows include:
  - rank
  - provider name
  - provider type
  - estimated fee
  - speed
  - confidence badge
- Include two synthetic comparator rows:
  - `Bitcoin Lightning` (modeled)
  - `Bitcoin Onchain` (modeled)

### Formula

- Provider estimate: `estimated_fee = amount * percent + fixed`
- RPW-derived provider rows currently use `cost_model = all_in_percent` and `fixed = 0`.
- Bitcoin rows use modeled assumptions defined in app code.

---

## Trust and copy rules

- Always show source and corridor `last_updated`.
- Always show confidence + sample count.
- Low-confidence dampening is a post-hackathon enhancement (not required for current launch).
- Keep global disclaimer visible:
  `Illustrative estimates only, not financial advice. Actual fees, FX rates, spreads, and settlement times vary by provider, corridor, amount, and market conditions. Bitcoin/Lightning outcomes depend on wallet compatibility, routing, and network conditions.`

---

## Analytics (aggregate only)

- `payment_advantage_view`
- `calculator_run`
- `estimator_run`
- `corridor_change`
- `bitkit_cta_click`
- `assumptions_open`

Core properties:
- `tool`
- `corridor`
- `amount_band`
- `source`

---

## Data governance

- Two-step ingestion:
  1. `scripts/download_worldbank_rpw.py`
  2. `scripts/import_worldbank_corridors.py`
- Refresh cadence target: biweekly.
- RPW XLSX cache stored locally and ignored in git.

---

## Out of scope (current version)

- Live provider quote APIs
- Personalized KYC/availability filtering
- FX spread decomposition per provider quote

---

## Definition of done

- Provider ranking renders for supported corridors.
- Bitcoin Lightning and Onchain rows appear in ranking.
- Confidence and sample count displayed per row.
- Source and update date displayed.
- Mobile and desktop layouts readable.

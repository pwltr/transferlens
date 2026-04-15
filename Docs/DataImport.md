# Corridor Data Import Workflow

Use this workflow to regenerate `data/corridors.json` from World Bank data without re-downloading every import run.

## Scripts

- `scripts/download_worldbank_rpw.py`
- `scripts/import_worldbank_corridors.py`

## What it does

- Download script fetches the latest RPW XLSX and saves it locally.
- Import script reads local XLSX and generates app-ready corridor JSON.
- Optional local CSV import fallback remains available.
- Detects common column names automatically.
- Creates/updates:
  - per-corridor entries,
  - per-method assumptions (`bank_transfer`, `remittance_app`, `card_linked`),
  - method-level source ids and `last_updated`,
  - global sources and dataset `last_updated`.

## Run (two-step workflow)

```bash
cd ~/Dev/synonymdev/rails-compare
python3 scripts/download_worldbank_rpw.py --output ./data/rpw_dataset.xlsx
python3 scripts/import_worldbank_corridors.py --input-xlsx ./data/rpw_dataset.xlsx --output ./data/corridors.json
```

## Run (local CSV fallback)

```bash
cd ~/Dev/synonymdev/rails-compare
python3 scripts/import_worldbank_corridors.py --input-csv ./data/worldbank.csv --output ./data/corridors.json
```

## Expected CSV input columns

Required (detected from common names):

- origin country code (2-letter): one of
  - `source_country`, `sending_country`, `from_country`, `origin_country`, `sourceCountryCode`, `sendingCountryCode`
- destination country code (2-letter): one of
  - `destination_country`, `receiving_country`, `to_country`, `destinationCountryCode`, `receivingCountryCode`

Optional (improves assumptions if present):

- `bank_cost_percent`
- `remittance_cost_percent` (or similar digital/remittance cost field)
- `card_cost_percent`

If optional columns are missing, conservative defaults are used.

## Notes

- This is an ingestion baseline, not a real-time sync.
- After import, quickly sanity-check:
  - sample corridor values,
  - dropdown behavior (`From`/`To`),
  - source links and dates in UI.
- Import script prints a summary (row counts, skipped rows, coverage by method type).

# 10-Corridor Validation (Hackathon Pass)

Run date: 2026-04-15  
Amount tested: `300 USD`

Model inputs used during run:
- mempool fee rate (`halfHourFee`): `1 sat/vB`
- mempool BTC/USD: `75,000`
- onchain tx size assumption: `256 vB`
- modeled onchain fee at run time: `~$0.19`

## Corridors tested

| Corridor | Provider rows | Total samples | Top 3 ranked options | Notes |
|---|---:|---:|---|---|
| `USA->PHL` | 14 | 57 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Wise ($3.57) | Mostly low confidence; onchain ranked #1 |
| `USA->IND` | 13 | 47 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Wells Fargo ($6.57) | Mostly low confidence; onchain ranked #1 |
| `USA->MEX` | 15 | 46 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Wise ($10.89) | Mostly low confidence; onchain ranked #1 |
| `GBR->PHL` | 10 | 45 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Paysend ($3.51) | Mostly low confidence; onchain ranked #1 |
| `FRA->MAR` | 15 | 40 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), TapTap Send ($6.09) | Mostly low confidence; onchain ranked #1 |
| `DEU->TUR` | 7 | 25 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Remitly ($8.01) | Mostly low confidence; onchain ranked #1 |
| `CMR->NGA` | 2 | 2 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Western Union ($13.56) | Very low sample corridor; onchain ranked #1 |
| `AGO->NAM` | 1 | 1 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Western Union ($31.41) | Very low sample corridor; onchain ranked #1 |
| `SAU->AFG` | 2 | 2 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Western Union ($12.27) | Very low sample corridor; onchain ranked #1 |
| `DEU->TJK` | 1 | 2 | Bitcoin Onchain ($0.19), Bitcoin Lightning ($0.31), Paysend ($8.85) | Very low sample corridor; onchain ranked #1 |

## Findings

1. **Onchain dominates all 10 corridors** under current low-fee mempool conditions.
2. This behavior is mathematically consistent with the current model, but likely too optimistic for hackathon UX expectations.
3. Spot-check data shape and rendering logic are otherwise consistent (rows render, sorting works, modeled rails included).

## Recommended adjustment (high priority)

Add an onchain model floor/band to avoid unrealistic rank dominance during temporary very-low-fee periods:

- Option A (simple): `onchain_fee_usd = max(live_estimate, 0.75)`  
- Option B (better): show onchain as a range and rank by midpoint:
  - low: `max(live_estimate, 0.50)`
  - high: `max(live_estimate * 1.6, 1.25)`

For hackathon stability, Option A is fastest and least invasive.

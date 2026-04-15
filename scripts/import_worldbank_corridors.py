#!/usr/bin/env python3
"""
Import corridor data into data/corridors.json from a local dataset file.

Recommended flow:
1) Download/update local XLSX once:
   python3 scripts/download_worldbank_rpw.py --output data/rpw_dataset.xlsx
2) Re-import repeatedly without re-downloading:
   python3 scripts/import_worldbank_corridors.py --input-xlsx data/rpw_dataset.xlsx
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Dict, Iterable, List, Tuple


DEFAULT_SOURCES = {
    "world_bank_rpwq4_2025": {
        "label": "World Bank Remittance Prices Worldwide (Q4 2025)",
        "url": "https://remittanceprices.worldbank.org/",
        "note": "Corridor averages vary by provider, amount, and payout method.",
    },
    "provider_public_pricing": {
        "label": "Public provider pricing pages",
        "url": "https://wise.com/",
        "note": "Used as indicative directional input where method-level data is sparse.",
    },
}

def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def parse_float(value: str) -> float | None:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    normalized = stripped.replace(",", "")
    try:
        return float(normalized)
    except ValueError:
        return None


def detect_columns(fieldnames: Iterable[str]) -> Dict[str, str]:
    """
    Best-effort detection for common World Bank exports.
    Override via CLI flags if this does not match your file.
    """
    lowered = {f.lower(): f for f in fieldnames}

    candidates = {
        "from_country": [
            "source_country",
            "sending_country",
            "from_country",
            "origin_country",
            "sending country",
            "source country",
            "sendingcountry",
            "sourcecountrycode",
            "sendingcountrycode",
            "source country code",
            "sending country code",
            "source_country_code",
            "sending_country_code",
            "source_code",
        ],
        "to_country": [
            "destination_country",
            "receiving_country",
            "to_country",
            "destination country",
            "receiving country",
            "receivingcountry",
            "destinationcountrycode",
            "receivingcountrycode",
            "destination country code",
            "receiving country code",
            "destination_country_code",
            "receiving_country_code",
            "destination_code",
        ],
        "from_country_name": ["source_name", "source country name", "sending_country_name"],
        "to_country_name": ["destination_name", "receiving_country_name"],
        "period": ["period", "data_collection_period"],
        "firm_type": ["firm_type", "provider_type", "service_provider_type"],
        "firm": ["firm", "provider", "service_provider_name"],
        "speed_actual": ["speed actual", "speed_actual", "speed"],
        "payment_instrument": ["payment instrument", "payment_instrument"],
        "total_cost_percent": ["cc1 total cost %", "total_cost_percent", "total cost %", "cost_percent"],
        "bank_cost_percent": ["bank_cost_percent", "bank_pct", "bank_percent"],
        "remittance_cost_percent": [
            "digital_cost_percent",
            "remittance_cost_percent",
            "online_cost_percent",
            "money_transfer_operator_cost_percent",
        ],
        "card_cost_percent": ["card_cost_percent", "card_pct", "debit_card_cost_percent"],
    }

    detected: Dict[str, str] = {}
    for logical_name, names in candidates.items():
        for n in names:
            if n in lowered:
                detected[logical_name] = lowered[n]
                break

    return detected


def label_for_corridor(from_code: str, to_code: str) -> str:
    return f"{from_code} -> {to_code}"


def _col_ref_to_index(col_ref: str) -> int:
    value = 0
    for ch in col_ref:
        if not ch.isalpha():
            break
        value = value * 26 + (ord(ch.upper()) - ord("A") + 1)
    return value - 1


def _xlsx_shared_strings(zf: zipfile.ZipFile) -> List[str]:
    path = "xl/sharedStrings.xml"
    if path not in zf.namelist():
        return []
    root = ET.fromstring(zf.read(path))
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    values: List[str] = []
    for si in root.findall("s:si", ns):
        parts = [t.text or "" for t in si.findall(".//s:t", ns)]
        values.append("".join(parts))
    return values


def _xlsx_sheet_rows(zf: zipfile.ZipFile, sheet_path: str, shared_strings: List[str]) -> List[List[str]]:
    root = ET.fromstring(zf.read(sheet_path))
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    rows: List[List[str]] = []
    for row in root.findall(".//s:sheetData/s:row", ns):
        values_by_col: Dict[int, str] = {}
        max_col = -1
        for cell in row.findall("s:c", ns):
            cell_ref = cell.attrib.get("r", "")
            col_index = _col_ref_to_index(re.sub(r"[0-9]", "", cell_ref))
            max_col = max(max_col, col_index)
            cell_type = cell.attrib.get("t")
            value_node = cell.find("s:v", ns)
            if value_node is None:
                inline_node = cell.find("s:is/s:t", ns)
                value = inline_node.text if inline_node is not None else ""
            else:
                raw = value_node.text or ""
                if cell_type == "s" and raw.isdigit():
                    idx = int(raw)
                    value = shared_strings[idx] if 0 <= idx < len(shared_strings) else ""
                else:
                    value = raw
            values_by_col[col_index] = value.strip()
        if max_col >= 0:
            row_values = [values_by_col.get(i, "") for i in range(max_col + 1)]
            rows.append(row_values)
    return rows


def load_rows_from_xlsx(input_xlsx: Path) -> Tuple[List[Dict[str, str]], Dict[str, str]]:
    with zipfile.ZipFile(input_xlsx) as zf:
        shared = _xlsx_shared_strings(zf)
        sheet_paths = sorted([name for name in zf.namelist() if name.startswith("xl/worksheets/sheet") and name.endswith(".xml")])
        best_rows: List[List[str]] = []
        best_columns: Dict[str, str] = {}
        best_header: List[str] = []

        for sheet_path in sheet_paths:
            rows = _xlsx_sheet_rows(zf, sheet_path, shared)
            if not rows:
                continue
            header_idx = next((i for i, r in enumerate(rows) if any(cell.strip() for cell in r)), None)
            if header_idx is None:
                continue
            header = [cell.strip() for cell in rows[header_idx]]
            columns = detect_columns(header)
            if "from_country" in columns and "to_country" in columns and len(rows) > len(best_rows):
                best_rows = rows[header_idx + 1 :]
                best_columns = columns
                best_header = header

    if not best_rows or not best_header:
        raise ValueError("Could not extract rows with detectable corridor columns from XLSX.")

    dict_rows: List[Dict[str, str]] = []
    for row in best_rows:
        row_padded = row + [""] * (len(best_header) - len(row))
        dict_rows.append({best_header[i]: row_padded[i] for i in range(len(best_header))})
    return dict_rows, best_columns


def build_method_data(
    bank_percent: float | None,
    remittance_percent: float | None,
    card_percent: float | None,
    bank_samples: int,
    remittance_samples: int,
    card_samples: int,
    stamp: str,
) -> Dict[str, Dict[str, object]]:
    # Conservative defaults aligned with current app behavior.
    bank_pct = clamp(bank_percent if bank_percent is not None else 2.5, 0.5, 8.0) / 100
    remittance_pct = clamp(remittance_percent if remittance_percent is not None else 1.8, 0.5, 8.0) / 100
    card_pct = clamp(card_percent if card_percent is not None else 3.2, 0.5, 10.0) / 100

    def confidence_for_samples(samples: int) -> str:
        if samples >= 20:
            return "high"
        if samples >= 8:
            return "medium"
        return "low"

    return {
        "bank_transfer": {
            "percent": round(bank_pct, 4),
            "fixed": 0.0,
            "speed": "24-72h",
            "source_id": "world_bank_rpwq4_2025",
            "last_updated": stamp,
            "sample_count": bank_samples,
            "confidence": confidence_for_samples(bank_samples),
            "cost_model": "all_in_percent",
        },
        "remittance_app": {
            "percent": round(remittance_pct, 4),
            "fixed": 0.0,
            "speed": "0.5-24h",
            "source_id": "world_bank_rpwq4_2025",
            "last_updated": stamp,
            "sample_count": remittance_samples,
            "confidence": confidence_for_samples(remittance_samples),
            "cost_model": "all_in_percent",
        },
        "card_linked": {
            "percent": round(card_pct, 4),
            "fixed": 0.0,
            "speed": "instant-24h",
            "source_id": "provider_public_pricing",
            "last_updated": stamp,
            "sample_count": card_samples,
            "confidence": confidence_for_samples(card_samples),
            "cost_model": "all_in_percent",
        },
    }


def load_rows(input_csv: Path) -> Tuple[List[Dict[str, str]], Dict[str, str]]:
    with input_csv.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        if not reader.fieldnames:
            raise ValueError("Input CSV has no header row.")
        columns = detect_columns(reader.fieldnames)
    return rows, columns


def build_corridors(
    rows: List[Dict[str, str]], columns: Dict[str, str]
) -> Tuple[List[Dict[str, object]], Dict[str, object]]:
    from_col = columns.get("from_country")
    to_col = columns.get("to_country")
    if not from_col or not to_col:
        raise ValueError(
            "Could not detect origin/destination columns. "
            "Please ensure headers include country code fields (e.g. sending/receiving country)."
        )

    stamp = dt.date.today().isoformat()
    period_col = columns.get("period")
    cost_col = columns.get("total_cost_percent")
    firm_type_col = columns.get("firm_type")
    firm_col = columns.get("firm")
    speed_actual_col = columns.get("speed_actual")
    payment_instrument_col = columns.get("payment_instrument")
    from_name_col = columns.get("from_country_name")
    to_name_col = columns.get("to_country_name")

    latest_period = None
    if period_col:
        periods = sorted({(row.get(period_col) or "").strip() for row in rows if (row.get(period_col) or "").strip()})
        latest_period = periods[-1] if periods else None

    accumulator: Dict[str, Dict[str, object]] = {}
    stats = {
        "rows_total": len(rows),
        "rows_in_latest_period": 0,
        "rows_skipped_invalid_country": 0,
        "rows_skipped_same_country": 0,
        "corridors_total_before_limit": 0,
        "corridors_with_bank_cost": 0,
        "corridors_with_remittance_cost": 0,
        "corridors_with_card_cost": 0,
        "latest_period": latest_period or "unknown",
    }

    for row in rows:
        if latest_period and period_col and (row.get(period_col) or "").strip() != latest_period:
            continue
        stats["rows_in_latest_period"] += 1

        from_code = (row.get(from_col) or "").strip().upper()
        to_code = (row.get(to_col) or "").strip().upper()
        if not (2 <= len(from_code) <= 3 and 2 <= len(to_code) <= 3):
            stats["rows_skipped_invalid_country"] += 1
            continue
        if from_code == to_code:
            stats["rows_skipped_same_country"] += 1
            continue

        corridor_id = f"{from_code}->{to_code}"
        from_name = (row.get(from_name_col) or "").strip() if from_name_col else ""
        to_name = (row.get(to_name_col) or "").strip() if to_name_col else ""

        if corridor_id not in accumulator:
            label = label_for_corridor(from_code, to_code)
            if from_name and to_name:
                label = f"{from_name} -> {to_name}"
            accumulator[corridor_id] = {
                "label": label,
                "bank_costs": [],
                "remittance_costs": [],
                "card_costs": [],
                "bank_inline": [],
                "remittance_inline": [],
                "card_inline": [],
                "providers": {},
            }

        entry = accumulator[corridor_id]

        inline_bank = parse_float(row.get(columns.get("bank_cost_percent", ""), ""))
        inline_remittance = parse_float(row.get(columns.get("remittance_cost_percent", ""), ""))
        inline_card = parse_float(row.get(columns.get("card_cost_percent", ""), ""))
        if inline_bank is not None:
            entry["bank_inline"].append(inline_bank)
        if inline_remittance is not None:
            entry["remittance_inline"].append(inline_remittance)
        if inline_card is not None:
            entry["card_inline"].append(inline_card)

        if not cost_col:
            continue
        total_cost = parse_float(row.get(cost_col, ""))
        if total_cost is None:
            continue

        firm_type = (row.get(firm_type_col) or "").strip().lower() if firm_type_col else ""
        payment_instrument = (row.get(payment_instrument_col) or "").strip().lower() if payment_instrument_col else ""

        if "bank" in firm_type:
            entry["bank_costs"].append(total_cost)
        else:
            entry["remittance_costs"].append(total_cost)

        if "card" in payment_instrument:
            entry["card_costs"].append(total_cost)

        firm_name = (row.get(firm_col) or "").strip() if firm_col else ""
        if firm_name:
            provider_key = firm_name.lower()
            if provider_key not in entry["providers"]:
                entry["providers"][provider_key] = {
                    "name": firm_name,
                    "firm_type": (row.get(firm_type_col) or "Unknown").strip() if firm_type_col else "Unknown",
                    "costs": [],
                    "speeds": {},
                }
            provider = entry["providers"][provider_key]
            provider["costs"].append(total_cost)
            speed_value = (row.get(speed_actual_col) or "").strip() if speed_actual_col else ""
            if speed_value:
                provider["speeds"][speed_value] = provider["speeds"].get(speed_value, 0) + 1

    def avg(values: List[float]) -> float | None:
        return sum(values) / len(values) if values else None

    def confidence_for_samples(samples: int) -> str:
        if samples >= 20:
            return "high"
        if samples >= 8:
            return "medium"
        return "low"

    corridors: List[Dict[str, object]] = []
    for corridor_id in sorted(accumulator.keys()):
        entry = accumulator[corridor_id]
        bank_cost_samples = len(entry["bank_costs"])
        remittance_cost_samples = len(entry["remittance_costs"])
        card_cost_samples = len(entry["card_costs"])
        bank_inline_samples = len(entry["bank_inline"])
        remittance_inline_samples = len(entry["remittance_inline"])
        card_inline_samples = len(entry["card_inline"])

        bank_pct = avg(entry["bank_costs"]) or avg(entry["bank_inline"])
        remittance_pct = avg(entry["remittance_costs"]) or avg(entry["remittance_inline"])
        card_pct = avg(entry["card_costs"]) or avg(entry["card_inline"])

        if bank_pct is not None:
            stats["corridors_with_bank_cost"] += 1
        if remittance_pct is not None:
            stats["corridors_with_remittance_cost"] += 1
        if card_pct is not None:
            stats["corridors_with_card_cost"] += 1

        providers = []
        for provider in entry["providers"].values():
            if not provider["costs"]:
                continue
            sample_count = len(provider["costs"])
            dominant_speed = "Unknown"
            if provider["speeds"]:
                dominant_speed = max(provider["speeds"].items(), key=lambda item: item[1])[0]
            providers.append(
                {
                    "name": provider["name"],
                    "firm_type": provider["firm_type"],
                    "percent": round(avg(provider["costs"]) / 100, 4),
                    "fixed": 0.0,
                    "speed": dominant_speed,
                    "sample_count": sample_count,
                    "confidence": confidence_for_samples(sample_count),
                    "source_id": "world_bank_rpwq4_2025",
                    "last_updated": stamp,
                    "cost_model": "all_in_percent",
                }
            )
        providers.sort(key=lambda p: p["percent"])

        from_code, to_code = corridor_id.split("->")
        corridors.append(
            {
                "id": corridor_id,
                "label": entry["label"] or label_for_corridor(from_code, to_code),
                "last_updated": stamp,
                "methods": build_method_data(
                    bank_pct,
                    remittance_pct,
                    card_pct,
                    bank_cost_samples if bank_cost_samples > 0 else bank_inline_samples,
                    remittance_cost_samples if remittance_cost_samples > 0 else remittance_inline_samples,
                    card_cost_samples if card_cost_samples > 0 else card_inline_samples,
                    stamp,
                ),
                "providers": providers,
            }
        )

    stats["corridors_total_before_limit"] = len(corridors)
    stats["corridors_generated"] = len(corridors)
    return corridors, stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate data/corridors.json from local RPW data.")
    parser.add_argument("--input-xlsx", default="data/rpw_dataset.xlsx", help="Path to local XLSX input file")
    parser.add_argument("--input-csv", help="Optional path to local CSV input file")
    parser.add_argument("--output", default="data/corridors.json", help="Path to output JSON file")
    args = parser.parse_args()

    output_json = Path(args.output).expanduser().resolve()
    rows: List[Dict[str, str]]
    columns: Dict[str, str]

    if args.input_csv:
        input_csv = Path(args.input_csv).expanduser().resolve()
        if not input_csv.exists():
            raise FileNotFoundError(f"Input CSV not found: {input_csv}")
        rows, columns = load_rows(input_csv)
    else:
        input_xlsx = Path(args.input_xlsx).expanduser().resolve()
        if not input_xlsx.exists():
            raise FileNotFoundError(
                f"Input XLSX not found: {input_xlsx}. Run scripts/download_worldbank_rpw.py first."
            )
        rows, columns = load_rows_from_xlsx(input_xlsx)

    corridors, stats = build_corridors(rows, columns)

    payload = {
        "last_updated": dt.date.today().isoformat(),
        "sources": DEFAULT_SOURCES,
        "corridors": corridors,
    }

    output_json.parent.mkdir(parents=True, exist_ok=True)
    with output_json.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
        f.write("\n")

    print(f"Generated {len(corridors)} corridors -> {output_json}")
    print("Detected columns:", columns)
    print(
        "Summary:",
        {
            "latest_period": stats["latest_period"],
            "rows_total": stats["rows_total"],
            "rows_in_latest_period": stats["rows_in_latest_period"],
            "rows_skipped_invalid_country": stats["rows_skipped_invalid_country"],
            "rows_skipped_same_country": stats["rows_skipped_same_country"],
            "corridors_before_limit": stats["corridors_total_before_limit"],
            "corridors_generated": stats["corridors_generated"],
            "corridors_with_bank_cost": stats["corridors_with_bank_cost"],
            "corridors_with_remittance_cost": stats["corridors_with_remittance_cost"],
            "corridors_with_card_cost": stats["corridors_with_card_cost"],
        },
    )


if __name__ == "__main__":
    main()

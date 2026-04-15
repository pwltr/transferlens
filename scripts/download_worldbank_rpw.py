#!/usr/bin/env python3
"""
Download the latest World Bank RPW XLSX dataset to a local file.

Usage:
  python3 scripts/download_worldbank_rpw.py --output data/rpw_dataset.xlsx
"""

from __future__ import annotations

import argparse
import re
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_DOWNLOAD_PAGE = "https://remittanceprices.worldbank.org/data-download"
DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}


def extract_rpw_xlsx_url(download_page_url: str) -> str:
    request = urllib.request.Request(download_page_url, headers=DEFAULT_HEADERS)
    with urllib.request.urlopen(request) as response:
        html = response.read().decode("utf-8", errors="ignore")
    match = re.search(r"(https?://[^\"'\s>]+\.xlsx|/sites/default/files/[^\"'\s>]+\.xlsx)", html)
    if not match:
        raise ValueError("Could not find dataset XLSX URL on the data-download page.")
    return urllib.parse.urljoin(download_page_url, match.group(0))


def download_file(url: str, output_path: Path) -> None:
    request = urllib.request.Request(url, headers=DEFAULT_HEADERS)
    with urllib.request.urlopen(request) as response:
        output_path.write_bytes(response.read())


def main() -> None:
    parser = argparse.ArgumentParser(description="Download latest World Bank RPW XLSX dataset.")
    parser.add_argument("--download-page-url", default=DEFAULT_DOWNLOAD_PAGE, help="RPW page to discover XLSX URL")
    parser.add_argument("--output", default="data/rpw_dataset.xlsx", help="Local path for downloaded XLSX")
    args = parser.parse_args()

    output_path = Path(args.output).expanduser().resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)

    xlsx_url = extract_rpw_xlsx_url(args.download_page_url)
    download_file(xlsx_url, output_path)

    print(f"Downloaded: {xlsx_url}")
    print(f"Saved to:   {output_path}")


if __name__ == "__main__":
    main()

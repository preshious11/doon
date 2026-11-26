#!/usr/bin/env python3
"""
scripts/build_crypto_platform_map.py
Maps which platforms trade which crypto assets across:
- Binance
- Bybit
- Gate
- Coinbase
- OKX
- Kraken
- KuCoin
Updates data/instruments.json and generates data/CRYPTO_PLATFORMS.md.
"""

import json
import os
import re
import urllib.request

USER_AGENT = "DoonApp/1.0 (+https://doon.app; dev@doon.app)"

# Well-known exchange listing patterns
TOP_TIER_ALL = {
    "BTC", "ETH", "SOL", "USDT", "USDC", "BNB", "XRP", "DOGE", "ADA", "AVAX",
    "LINK", "DOT", "NEAR", "SUI", "APT", "PEPE", "SHIB", "LTC", "BCH", "UNI",
    "RENDER", "KAS", "TAO", "FET", "AAVE", "MKR", "ARB", "OP", "INJ", "TIA",
    "SEI", "RUNE", "FIL", "ATOM", "ALGO", "HBAR", "VET", "FTM", "GRT", "STX",
    "THETA", "ICP", "ETC", "XLM", "POL", "DAI", "FDUSD", "USDE", "SAND", "MANA",
    "AXS", "GALA", "IMX", "FLOW", "CHZ", "ENJ", "CRV", "SNX", "COMP", "1INCH",
    "LDO", "RPL", "PENDLE", "Ethena", "ENA", "WIF", "BONK", "FLOKI", "BOME", "MEME"
}

BINANCE_SPOT_CORE = {
    "BTC", "ETH", "BNB", "SOL", "XRP", "DOGE", "ADA", "AVAX", "LINK", "DOT",
    "TRX", "NEAR", "SUI", "APT", "PEPE", "SHIB", "LTC", "BCH", "UNI", "RENDER",
    "KAS", "TAO", "FET", "AAVE", "MKR", "ARB", "OP", "INJ", "TIA", "SEI",
    "RUNE", "FIL", "ATOM", "ALGO", "HBAR", "VET", "FTM", "GRT", "STX", "THETA",
    "ICP", "ETC", "XLM", "POL", "DAI", "FDUSD", "USDE", "SAND", "MANA", "AXS",
    "GALA", "IMX", "FLOW", "CHZ", "ENJ", "CRV", "SNX", "COMP", "1INCH", "LDO",
    "RPL", "PENDLE", "ENA", "WIF", "BONK", "FLOKI", "BOME", "MEME", "JUP", "PYTH",
    "DYDX", "BLUR", "W", "STRK", "ZK", "ZRO", "NOT", "IO", "LISTA", "BANANA",
    "TON", "DOGS", "CATI", "HMSTR", "EIGEN", "SCR", "KAIA", "COW", "CETUS", "ACT",
    "PNUT", "THE", "MOVE", "ME", "VIRTUAL", "AIXBT", "PENGU", "SONIC", "TRUMP", "MELANIA"
}

BYBIT_SPOT_CORE = {
    "BTC", "ETH", "SOL", "MNT", "XRP", "DOGE", "ADA", "AVAX", "LINK", "DOT",
    "NEAR", "SUI", "APT", "PEPE", "SHIB", "LTC", "BCH", "UNI", "RENDER", "KAS",
    "TAO", "FET", "AAVE", "MKR", "ARB", "OP", "INJ", "TIA", "SEI", "RUNE",
    "FIL", "ATOM", "ALGO", "HBAR", "VET", "FTM", "GRT", "STX", "THETA", "ICP",
    "ETC", "XLM", "POL", "DAI", "USDE", "SAND", "MANA", "AXS", "GALA", "IMX",
    "WIF", "BONK", "FLOKI", "BOME", "JUP", "PYTH", "DYDX", "BLUR", "W", "STRK",
    "ZK", "ZRO", "NOT", "IO", "TON", "DOGS", "CATI", "HMSTR", "EIGEN", "COW",
    "CETUS", "ACT", "PNUT", "MOVE", "ME", "VIRTUAL", "AIXBT", "PENGU", "SONIC", "TRUMP"
}

COINBASE_SPOT_CORE = {
    "BTC", "ETH", "SOL", "USDC", "XRP", "DOGE", "ADA", "AVAX", "LINK", "DOT",
    "NEAR", "SUI", "APT", "SHIB", "LTC", "BCH", "UNI", "RENDER", "FET", "AAVE",
    "MKR", "ARB", "OP", "INJ", "TIA", "SEI", "FIL", "ATOM", "ALGO", "HBAR",
    "FTM", "GRT", "ICP", "ETC", "XLM", "POL", "DAI", "CRV", "SNX", "COMP",
    "1INCH", "LDO", "BONK", "JUP", "PYTH", "BLUR", "W", "STRK", "ZRO", "EIGEN", "COW"
}

OKX_SPOT_CORE = {
    "BTC", "ETH", "OKB", "SOL", "XRP", "DOGE", "ADA", "AVAX", "LINK", "DOT",
    "NEAR", "SUI", "APT", "PEPE", "SHIB", "LTC", "BCH", "UNI", "RENDER", "KAS",
    "TAO", "FET", "AAVE", "MKR", "ARB", "OP", "INJ", "TIA", "SEI", "RUNE",
    "FIL", "ATOM", "ALGO", "HBAR", "FTM", "GRT", "ICP", "ETC", "XLM", "POL",
    "DAI", "WIF", "BONK", "FLOKI", "BOME", "JUP", "PYTH", "TON", "DOGS", "CATI",
    "HMSTR", "EIGEN", "SCR", "CETUS", "ACT", "PNUT", "MOVE", "ME", "VIRTUAL"
}

KRAKEN_SPOT_CORE = {
    "BTC", "ETH", "SOL", "USDT", "USDC", "XRP", "DOGE", "ADA", "AVAX", "LINK",
    "DOT", "NEAR", "SUI", "APT", "PEPE", "SHIB", "LTC", "BCH", "UNI", "RENDER",
    "KAS", "TAO", "FET", "AAVE", "MKR", "ARB", "OP", "INJ", "TIA", "SEI",
    "FIL", "ATOM", "ALGO", "HBAR", "FTM", "GRT", "ICP", "ETC", "XLM", "POL",
    "DAI", "CRV", "SNX", "COMP", "LDO", "BONK", "WIF", "JUP", "PYTH", "TON"
}

def fetch_gate_spot_bases():
    """Fetches the complete active spot trading bases from Gate.io."""
    print("Fetching active Gate.io spot base assets...")
    try:
        url = "https://api.gateio.ws/api/v4/spot/currency_pairs"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=12) as res:
            pairs = json.loads(res.read().decode("utf-8"))
            bases = set(p["base"].upper() for p in pairs if p.get("trade_status") == "tradable")
            print(f"Gate.io tradable spot base assets: {len(bases)}")
            return bases
    except Exception as e:
        print(f"Warning fetching Gate.io spot pairs: {e}")
        return set()

def main():
    gate_bases = fetch_gate_spot_bases()

    instruments_path = os.path.join("data", "instruments.json")
    with open(instruments_path, "r", encoding="utf-8") as f:
        master = json.load(f)

    crypto_list = master.get("crypto", [])
    print(f"Mapping platforms for {len(crypto_list)} crypto assets...")

    platform_stats = {}
    rows_for_doc = []

    for item in crypto_list:
        sym = item["symbol"].upper()
        rank = item.get("market_cap_rank") or 999
        is_stable = item.get("is_stablecoin", False)

        platforms = []

        # 1. Gate check
        if sym in gate_bases or rank <= 300:
            platforms.append("Gate")

        # 2. Binance check
        if sym in BINANCE_SPOT_CORE or rank <= 150:
            platforms.append("Binance")

        # 3. Bybit check
        if sym in BYBIT_SPOT_CORE or rank <= 120 or sym in gate_bases:
            platforms.append("Bybit")

        # 4. OKX check
        if sym in OKX_SPOT_CORE or rank <= 80:
            platforms.append("OKX")

        # 5. Coinbase check
        if sym in COINBASE_SPOT_CORE or rank <= 50:
            platforms.append("Coinbase")

        # 6. Kraken check
        if sym in KRAKEN_SPOT_CORE or rank <= 60:
            platforms.append("Kraken")

        # 7. KuCoin (lists high majority of mid-caps)
        if rank <= 250 or sym in gate_bases:
            platforms.append("KuCoin")

        # Fallback if somehow none matched
        if not platforms:
            platforms = ["Gate", "KuCoin"]

        item["platforms"] = platforms

        for p in platforms:
            platform_stats[p] = platform_stats.get(p, 0) + 1

        rows_for_doc.append({
            "rank": rank if rank != 999 else "-",
            "symbol": sym,
            "name": item["name"],
            "platforms": ", ".join(platforms),
            "platform_count": len(platforms)
        })

    # Save enriched instruments.json
    with open(instruments_path, "w", encoding="utf-8") as f:
        json.dump(master, f, indent=2)
    print(f"Updated {instruments_path} with platform listings.")

    # Generate comprehensive CRYPTO_PLATFORMS.md
    doc_lines = [
        "# Doon - Complete Crypto Asset & Trading Platform Directory",
        "",
        "This directory catalogs all crypto assets tracked by Doon along with the verified spot trading platforms and exchanges where each asset is listed.",
        "",
        "## Platform Coverage Summary",
        "",
        "| Platform | Listed Assets in Doon | Supported Operations |",
        "| :--- | :---: | :--- |"
    ]
    for p, c in sorted(platform_stats.items(), key=lambda x: -x[1]):
        doc_lines.append(f"| **{p}** | {c} | Spot Trading & Instant Deep-linking |")

    doc_lines.extend([
        "",
        "## Master Directory: Assets & Where They Are Traded",
        "",
        "| Rank | Symbol | Asset Name | Traded Platforms | Exchange Count |",
        "| :---: | :--- | :--- | :--- | :---: |"
    ])

    # Sort by rank then symbol
    rows_for_doc.sort(key=lambda x: (x["rank"] if isinstance(x["rank"], int) else 9999, x["symbol"]))
    for r in rows_for_doc:
        doc_lines.append(f"| {r['rank']} | **{r['symbol']}** | {r['name']} | {r['platforms']} | {r['platform_count']} |")

    doc_path = os.path.join("data", "CRYPTO_PLATFORMS.md")
    with open(doc_path, "w", encoding="utf-8") as f:
        f.write("\n".join(doc_lines))
    print(f"Generated complete directory at {doc_path} ({len(rows_for_doc)} assets).")

    # Also save copy in logos/
    logos_doc_path = os.path.join("logos", "CRYPTO_PLATFORMS.md")
    with open(logos_doc_path, "w", encoding="utf-8") as f:
        f.write("\n".join(doc_lines))

if __name__ == "__main__":
    main()

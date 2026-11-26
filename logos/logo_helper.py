"""
logos/logo_helper.py - Doon Manifest & Logo Resolver
Exports logo_for(signal_symbol) to look up or compose logos for any trading pair or instrument.
"""
import json
import os
import re

MANIFEST_PATH = os.path.join(os.path.dirname(__file__), "manifest.json")
_MANIFEST = None

def get_manifest():
    global _MANIFEST
    if _MANIFEST is None:
        if os.path.exists(MANIFEST_PATH):
            with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
                _MANIFEST = data.get("entries", {})
        else:
            _MANIFEST = {}
    return _MANIFEST

def logo_for(symbol: str):
    """
    Accepts 'BTC/USDT', 'EURUSD', 'XAUUSD', 'AAPL', 'SPX'.
    - For pairs: returns { 'base': {...}, 'quote': {...} }
    - For single instruments: returns { 'logo': {...} }
    - For unknown symbols: returns a styled monogram object, never a wrong or random logo.
    """
    manifest = get_manifest()
    clean = symbol.strip().upper()

    # Split pair if contains / or common forex / crypto pair
    base_sym = None
    quote_sym = None

    if "/" in clean:
        parts = clean.split("/")
        base_sym, quote_sym = parts[0], parts[1]
    elif len(clean) == 6 and not any(clean.startswith(p) for p in ["US500", "GER40", "FRA40"]):
        # Potential forex pair like EURUSD, GBPJPY
        base_sym, quote_sym = clean[:3], clean[3:]
    elif clean.endswith("USDT") and len(clean) > 4:
        base_sym, quote_sym = clean[:-4], "USDT"
    elif clean.endswith("USDC") and len(clean) > 4:
        base_sym, quote_sym = clean[:-4], "USDC"

    if base_sym and quote_sym:
        base_logo = _resolve_single(base_sym, manifest)
        quote_logo = _resolve_single(quote_sym, manifest)
        return {
            "type": "pair",
            "symbol": clean,
            "base": base_logo,
            "quote": quote_logo
        }

    single_logo = _resolve_single(clean, manifest)
    return {
        "type": "single",
        "symbol": clean,
        "logo": single_logo
    }

def _resolve_single(symbol: str, manifest: dict):
    sym_lower = symbol.lower()

    # Direct ID match
    for prefix in ["crypto", "currencies", "stocks", "indices", "commodities", "platforms", "brands"]:
        key = f"{prefix}:{sym_lower}"
        if key in manifest:
            return manifest[key]

    # Search by symbol
    for entry in manifest.values():
        if entry.get("symbol", "").upper() == symbol:
            return entry

    # Unknown symbol -> return synthetic monogram
    letters = re.sub(r"[^A-Za-z0-9]", "", symbol)[:3].upper()
    return {
        "id": f"unknown:{sym_lower}",
        "name": symbol,
        "symbol": symbol,
        "category": "unknown",
        "kind": "monogram",
        "files": {
            "svg": None,
            "png1x": None,
            "png2x": None,
            "png3x": None
        },
        "monogram": {
            "letters": letters,
            "color": "#6366F1"
        },
        "source": "Synthetic Monogram",
        "licenseNote": "Unknown symbol fallback."
    }

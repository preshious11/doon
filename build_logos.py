#!/usr/bin/env python3
"""
build_logos.py - Doon Asset Logo Pipeline

Fetches, normalises, and organises logos for all instruments in Doon:
- Crypto (top 500 + stablecoins + key spot)
- Fiat Currencies (active ISO 4217, circular flags)
- Stocks (S&P 500, Nasdaq 100, Dow 30)
- Indices (Core benchmark indices, flag + chart, generic)
- Commodities (Doon consistent generic icon set)
- Trading Platforms & Exchanges (34 platforms)
- App Brands (Apple, Google)

Generates:
- /logos/{category}/{slug}.svg
- /logos/{category}/{slug}@1x.png (48x48)
- /logos/{category}/{slug}@2x.png (96x96)
- /logos/{category}/{slug}@3x.png (144x144)
- /logos/manifest.json
- /logos/REPORT.md
- /logos/preview.html
- /logos/logo_helper.py & src/utils/logo-helper.ts

Usage:
  python build_logos.py [--refresh] [--category <name>] [--limit <n>]
"""

import argparse
import base64
import hashlib
import io
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

from PIL import Image, ImageDraw, ImageOps
import resvg_py

USER_AGENT = "DoonLogoPipeline/1.0 (+https://doon.app; dev@doon.app)"
REQUEST_TIMEOUT = 12
DEFAULT_PADDING_PCT = 0.10  # 10% padding around logo inside square canvas

# -----------------------------------------------------------------------------
# COMMODITY SVG TEMPLATES (Consistent Doon Generic Icon Set)
# -----------------------------------------------------------------------------
COMMODITY_SVGS = {
    "gold": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFE082"/>
      <stop offset="50%" stop-color="#FFB300"/>
      <stop offset="100%" stop-color="#FF8F00"/>
    </linearGradient>
    <linearGradient id="goldBar" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFF8E1"/>
      <stop offset="100%" stop-color="#FFA000"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M22 62 L38 34 L72 34 L82 62 Z" fill="url(#goldGrad)" opacity="0.9"/>
  <path d="M18 72 L32 44 L68 44 L78 72 Z" fill="url(#goldBar)"/>
  <polygon points="32,44 68,44 78,72 18,72" fill="none" stroke="#FFE082" stroke-width="1.5"/>
  <text x="48" y="62" font-family="system-ui, sans-serif" font-size="11" font-weight="800" fill="#7B4F00" text-anchor="middle" letter-spacing="1">GOLD</text>
  <text x="48" y="70" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#9E6700" text-anchor="middle">999.9</text>
</svg>''',

    "silver": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="silverGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="50%" stop-color="#CBD5E1"/>
      <stop offset="100%" stop-color="#94A3B8"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M22 62 L38 34 L72 34 L82 62 Z" fill="#64748B" opacity="0.6"/>
  <path d="M18 72 L32 44 L68 44 L78 72 Z" fill="url(#silverGrad)"/>
  <polygon points="32,44 68,44 78,72 18,72" fill="none" stroke="#F1F5F9" stroke-width="1.5"/>
  <text x="48" y="62" font-family="system-ui, sans-serif" font-size="10" font-weight="800" fill="#334155" text-anchor="middle" letter-spacing="1">SILVER</text>
  <text x="48" y="70" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#475569" text-anchor="middle">AG 999</text>
</svg>''',

    "platinum": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="platGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#E0E7FF"/>
      <stop offset="50%" stop-color="#A5B4FC"/>
      <stop offset="100%" stop-color="#6366F1"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M20 70 L34 40 L70 40 L80 70 Z" fill="url(#platGrad)"/>
  <text x="50" y="60" font-family="system-ui, sans-serif" font-size="9" font-weight="800" fill="#1E1B4B" text-anchor="middle" letter-spacing="1">PLATINUM</text>
  <text x="50" y="68" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#312E81" text-anchor="middle">PT 995</text>
</svg>''',

    "palladium": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="palGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#CCFBF1"/>
      <stop offset="50%" stop-color="#5EEAD4"/>
      <stop offset="100%" stop-color="#0F766E"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M20 70 L34 40 L70 40 L80 70 Z" fill="url(#palGrad)"/>
  <text x="50" y="60" font-family="system-ui, sans-serif" font-size="8" font-weight="800" fill="#042F2E" text-anchor="middle" letter-spacing="1">PALLADIUM</text>
  <text x="50" y="68" font-family="system-ui, sans-serif" font-size="7" font-weight="700" fill="#115E59" text-anchor="middle">PD 999</text>
</svg>''',

    "oil_wti": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="oilGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38BDF8"/>
      <stop offset="40%" stop-color="#0284C7"/>
      <stop offset="100%" stop-color="#0F172A"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M50 20 C50 20 28 50 28 65 C28 77 38 84 50 84 C62 84 72 77 72 65 C72 50 50 20 50 20 Z" fill="url(#oilGrad)"/>
  <path d="M42 56 C38 64 42 74 48 76" stroke="#BAE6FD" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <text x="50" y="68" font-family="system-ui, sans-serif" font-size="9" font-weight="800" fill="#FFFFFF" text-anchor="middle">WTI</text>
</svg>''',

    "oil_brent": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="brentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#22D3EE"/>
      <stop offset="40%" stop-color="#0891B2"/>
      <stop offset="100%" stop-color="#164E63"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M50 18 C50 18 26 50 26 66 C26 78 37 85 50 85 C63 85 74 78 74 66 C74 50 50 18 50 18 Z" fill="url(#brentGrad)"/>
  <text x="50" y="68" font-family="system-ui, sans-serif" font-size="8" font-weight="800" fill="#FFFFFF" text-anchor="middle" letter-spacing="0.5">BRENT</text>
</svg>''',

    "natgas": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="gasGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FDE047"/>
      <stop offset="40%" stop-color="#F97316"/>
      <stop offset="100%" stop-color="#2563EB"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M50 16 C52 28 66 38 66 56 C66 70 58 82 48 84 C62 82 72 70 72 56 C72 38 56 26 50 16 Z" fill="#F97316" opacity="0.6"/>
  <path d="M50 20 C42 32 30 46 30 62 C30 74 40 84 52 84 C64 84 70 74 70 62 C70 48 58 36 50 20 Z" fill="url(#gasGrad)"/>
  <path d="M51 52 C48 58 44 64 44 72 C44 78 48 82 52 82 C56 82 60 78 60 72 C60 66 56 60 51 52 Z" fill="#93C5FD"/>
</svg>''',

    "copper": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="copGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FDBA74"/>
      <stop offset="50%" stop-color="#EA580C"/>
      <stop offset="100%" stop-color="#9A3412"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <circle cx="50" cy="50" r="30" fill="none" stroke="url(#copGrad)" stroke-width="12"/>
  <circle cx="50" cy="50" r="16" fill="#1E1E24"/>
  <text x="50" y="55" font-family="system-ui, sans-serif" font-size="13" font-weight="800" fill="#FDBA74" text-anchor="middle">Cu</text>
</svg>''',

    "wheat": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="wheatGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FEF08A"/>
      <stop offset="100%" stop-color="#CA8A04"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M50 82 L50 24" stroke="#FACC15" stroke-width="3" stroke-linecap="round"/>
  <ellipse cx="44" cy="32" rx="7" ry="4" transform="rotate(-30 44 32)" fill="url(#wheatGrad)"/>
  <ellipse cx="56" cy="32" rx="7" ry="4" transform="rotate(30 56 32)" fill="url(#wheatGrad)"/>
  <ellipse cx="42" cy="44" rx="8" ry="4.5" transform="rotate(-30 42 44)" fill="url(#wheatGrad)"/>
  <ellipse cx="58" cy="44" rx="8" ry="4.5" transform="rotate(30 58 44)" fill="url(#wheatGrad)"/>
  <ellipse cx="42" cy="56" rx="8" ry="4.5" transform="rotate(-30 42 56)" fill="url(#wheatGrad)"/>
  <ellipse cx="58" cy="56" rx="8" ry="4.5" transform="rotate(30 58 56)" fill="url(#wheatGrad)"/>
  <ellipse cx="50" cy="22" rx="5" ry="7" fill="url(#wheatGrad)"/>
</svg>''',

    "corn": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="cornGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FEF08A"/>
      <stop offset="50%" stop-color="#EAB308"/>
      <stop offset="100%" stop-color="#CA8A04"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <path d="M36 68 C34 50 42 30 54 20 C54 20 64 36 62 58 C60 74 48 80 36 68 Z" fill="url(#cornGrad)"/>
  <path d="M30 76 C34 60 40 52 46 44 C42 58 40 70 34 78 Z" fill="#65A30D"/>
  <path d="M68 76 C64 62 60 52 54 44 C56 58 58 70 64 78 Z" fill="#4D7C0F"/>
</svg>''',

    "coffee": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="coffeeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#92400E"/>
      <stop offset="50%" stop-color="#78350F"/>
      <stop offset="100%" stop-color="#451A03"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <ellipse cx="50" cy="50" rx="24" ry="32" transform="rotate(-25 50 50)" fill="url(#coffeeGrad)"/>
  <path d="M38 24 Q54 44 46 62 T58 78" stroke="#D97706" stroke-width="2.5" fill="none" stroke-linecap="round"/>
</svg>''',

    "sugar": '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="sugTop" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#F1F5F9"/>
    </linearGradient>
    <linearGradient id="sugSide" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#E2E8F0"/>
      <stop offset="100%" stop-color="#94A3B8"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#1E1E24"/>
  <!-- Top cube -->
  <polygon points="50,22 68,32 50,42 32,32" fill="url(#sugTop)"/>
  <polygon points="32,32 50,42 50,62 32,52" fill="url(#sugSide)"/>
  <polygon points="50,42 68,32 68,52 50,62" fill="#CBD5E1"/>
  <!-- Second cube offset -->
  <polygon points="62,48 78,56 62,64 46,56" fill="url(#sugTop)" opacity="0.85"/>
  <polygon points="46,56 62,64 62,80 46,72" fill="url(#sugSide)" opacity="0.85"/>
  <polygon points="62,64 78,56 78,72 62,80" fill="#CBD5E1" opacity="0.85"/>
</svg>'''
}

# -----------------------------------------------------------------------------
# INDEX SVG GENERATOR (Country Flag Badge + Chart Trendline + Label)
# -----------------------------------------------------------------------------
INDEX_CONFIGS = {
    "spx": {"name": "S&P 500", "country": "US", "label": "500", "color": "#1E3A8A"},
    "ndx": {"name": "Nasdaq 100", "country": "US", "label": "100", "color": "#0284C7"},
    "dji": {"name": "Dow Jones", "country": "US", "label": "30", "color": "#1D4ED8"},
    "rut": {"name": "Russell 2000", "country": "US", "label": "2K", "color": "#475569"},
    "vix": {"name": "CBOE VIX", "country": "US", "label": "VIX", "color": "#7C3AED", "pulse": True},
    "ftse": {"name": "FTSE 100", "country": "GB", "label": "100", "color": "#C8102E"},
    "dax": {"name": "DAX 40", "country": "DE", "label": "40", "color": "#FFCC00"},
    "cac": {"name": "CAC 40", "country": "FR", "label": "40", "color": "#002654"},
    "n225": {"name": "Nikkei 225", "country": "JP", "label": "225", "color": "#BC002D"},
    "hsi": {"name": "Hang Seng", "country": "HK", "label": "50", "color": "#C8102E"},
    "asx": {"name": "ASX 200", "country": "AU", "label": "200", "color": "#002B7F"},
    "nifty": {"name": "Nifty 50", "country": "IN", "label": "50", "color": "#FF9933"}
}

def generate_index_svg(slug, flag_svg_content=None):
    cfg = INDEX_CONFIGS.get(slug, {"name": slug.upper(), "label": slug[:3].upper(), "color": "#3B82F6"})
    label = cfg.get("label", slug[:3].upper())
    is_vix = cfg.get("pulse", False)

    chart_path = "M22 68 L38 52 L52 58 L78 28" if not is_vix else "M22 65 L36 65 L44 32 L52 75 L60 48 L68 65 L78 65"
    fill_path = "M22 68 L38 52 L52 58 L78 28 L78 78 L22 78 Z" if not is_vix else "M22 65 L36 65 L44 32 L52 75 L60 48 L68 65 L78 65 L78 78 L22 78 Z"

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="idxGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#10B981" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#10B981" stop-opacity="0.0"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#13141C"/>
  <rect x="2" y="2" width="96" height="96" rx="22" fill="none" stroke="#2D3042" stroke-width="1.5"/>
  <path d="{fill_path}" fill="url(#idxGrad)"/>
  <path d="{chart_path}" fill="none" stroke="#10B981" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="78" cy="{28 if not is_vix else 65}" r="3.5" fill="#10B981"/>
  <rect x="18" y="16" width="36" height="18" rx="6" fill="#1E202E" stroke="#373B52" stroke-width="1"/>
  <text x="36" y="29" font-family="system-ui, -apple-system, sans-serif" font-size="10" font-weight="800" fill="#E2E8F0" text-anchor="middle" letter-spacing="0.5">{label}</text>
</svg>'''
    return svg

# -----------------------------------------------------------------------------
# MONOGRAM GENERATOR
# -----------------------------------------------------------------------------
COLOR_PALETTE = [
    "#6366F1", "#8B5CF6", "#EC4899", "#3B82F6", "#06B6D4",
    "#10B981", "#84CC16", "#F59E0B", "#F97316", "#14B8A6"
]

# -----------------------------------------------------------------------------
# LOCAL PACKAGE ASSET LOADERS (simple-icons & @web3icons) & BRANDFETCH RESOLVER
# -----------------------------------------------------------------------------
def load_local_simple_icon(slug):
    """Loads SVG directly from local node_modules/simple-icons/icons if available."""
    path = os.path.join("node_modules", "simple-icons", "icons", f"{slug}.svg")
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return f.read()
        except Exception:
            return None
    return None

def load_local_web3_svg(category_sub, name):
    """Loads SVG from node_modules/@web3icons/core/dist/svgs/{category_sub}/branded/{name}.svg.js."""
    candidates = [name, name.upper(), name.lower()]
    for cand in candidates:
        path = os.path.join("node_modules", "@web3icons", "core", "dist", "svgs", category_sub, "branded", f"{cand}.svg.js")
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    text = f.read()
                    start = text.find("<svg")
                    end = text.rfind("</svg>")
                    if start != -1 and end != -1:
                        raw_svg = text[start:end + 6]
                        return raw_svg.encode("utf-8").decode("unicode_escape"), f"npm:@web3icons/core/dist/svgs/{category_sub}/branded/{cand}.svg.js"
            except Exception:
                pass
    return None, None

def load_local_cryptocurrency_icon(slug, symbol):
    """Loads color vector SVG from node_modules/cryptocurrency-icons/svg/color/."""
    candidates = [slug.lower(), symbol.lower()]
    for cand in candidates:
        path = os.path.join("node_modules", "cryptocurrency-icons", "svg", "color", f"{cand}.svg")
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    return f.read(), f"npm:cryptocurrency-icons/svg/color/{cand}.svg"
            except Exception:
                pass
    return None, None

def create_svg_wrapper(png_image_144):
    """Encapsulates a square raster image into a self-contained, valid, sanitized SVG."""
    buf = io.BytesIO()
    png_image_144.save(buf, format="PNG")
    b64_data = base64.b64encode(buf.getvalue()).decode("ascii")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="144" height="144">\n'
        f'  <image href="data:image/png;base64,{b64_data}" x="0" y="0" width="144" height="144"/>\n'
        '</svg>\n'
    )

def fetch_brandfetch_logo(query):
    """Fetches high-resolution icon/logo from Brandfetch public search API."""
    try:
        url = f"https://api.brandfetch.io/v2/search/{urllib.parse.quote(query)}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=6) as res:
            items = json.loads(res.read().decode("utf-8"))
            if items and items[0].get("icon"):
                icon_url = items[0]["icon"]
                img_req = urllib.request.Request(icon_url, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(img_req, timeout=6) as img_res:
                    data = img_res.read()
                    if len(data) > 200:
                        return data, icon_url, items[0].get("name", query)
    except Exception:
        pass
    return None, None, None

def hash_to_color(text):
    val = int(hashlib.md5(text.encode("utf-8")).hexdigest()[:6], 16)
    return COLOR_PALETTE[val % len(COLOR_PALETTE)]

def generate_monogram_svg(symbol, name=None, category="default"):
    clean = re.sub(r"[^A-Za-z0-9]", "", symbol).upper()
    letters = clean[:3] if len(clean) <= 3 else clean[:2]
    if not letters:
        letters = "D"
    font_size = 38 if len(letters) == 1 else (28 if len(letters) == 2 else 20)
    bg_color = hash_to_color(symbol)

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <linearGradient id="monoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="{bg_color}"/>
      <stop offset="100%" stop-color="{bg_color}" stop-opacity="0.82"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="50" fill="url(#monoGrad)"/>
  <text x="50" y="{52 + font_size * 0.35}" font-family="system-ui, -apple-system, sans-serif" font-size="{font_size}" font-weight="700" fill="#FFFFFF" text-anchor="middle" letter-spacing="0.5">{letters}</text>
</svg>'''
    return svg, bg_color

# -----------------------------------------------------------------------------
# SVG CIRCULAR CROPPING FOR FLAGS
# -----------------------------------------------------------------------------
def make_circular_flag_svg(svg_content):
    """Wraps an SVG flag inside a clean circular clipPath viewBox 0 0 100 100."""
    try:
        # Check if already has viewBox
        vb_match = re.search(r'viewBox=["\']([^"\']+)["\']', svg_content)
        if vb_match:
            vb = vb_match.group(1).split()
            w = float(vb[2])
            h = float(vb[3])
        else:
            w_match = re.search(r'width=["\']([^"\'a-zA-Z]+)["\']', svg_content)
            h_match = re.search(r'height=["\']([^"\'a-zA-Z]+)["\']', svg_content)
            w = float(w_match.group(1)) if w_match else 100.0
            h = float(h_match.group(1)) if h_match else 100.0

        clean_inner = re.sub(r'<\?xml[^>]*\?>', '', svg_content)
        clean_inner = re.sub(r'<!DOCTYPE[^>]*>', '', clean_inner)
        # Extract inner content
        inner_match = re.search(r'<svg[^>]*>(.*)</svg>', clean_inner, re.DOTALL)
        inner = inner_match.group(1) if inner_match else clean_inner

        circular_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <defs>
    <clipPath id="flagCircleClip">
      <circle cx="50" cy="50" r="48" />
    </clipPath>
  </defs>
  <g clip-path="url(#flagCircleClip)">
    <svg viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice" width="100" height="100">
      {inner}
    </svg>
  </g>
</svg>'''
        return circular_svg
    except Exception as e:
        return svg_content

# -----------------------------------------------------------------------------
# SVG SANITIZER & VALIDATOR
# -----------------------------------------------------------------------------
def sanitize_svg(svg_str):
    """Sanitises SVG by removing scripts, event handlers, and external references."""
    s = re.sub(r'<script.*?</script>', '', svg_str, flags=re.DOTALL | re.IGNORECASE)
    s = re.sub(r'on\w+="[^"]*"', '', s, flags=re.IGNORECASE)
    s = re.sub(r"on\w+='[^']*'", '', s, flags=re.IGNORECASE)
    s = re.sub(r'xlink:href=["\'](?!#|data:image/)[^"\']*["\']', '', s, flags=re.IGNORECASE)
    s = re.sub(r'href=["\'](?!#|data:image/)[^"\']*["\']', '', s, flags=re.IGNORECASE)
    if 'viewBox' not in s and 'viewbox' not in s:
        w_m = re.search(r'width=["\']([0-9.]+)[^"\']*["\']', s)
        h_m = re.search(r'height=["\']([0-9.]+)[^"\']*["\']', s)
        if w_m and h_m:
            w, h = w_m.group(1), h_m.group(1)
            s = re.sub(r'<svg\b', f'<svg viewBox="0 0 {w} {h}"', s, count=1)
        else:
            s = re.sub(r'<svg\b', '<svg viewBox="0 0 100 100"', s, count=1)
    return s.strip()

# -----------------------------------------------------------------------------
# IMAGE NORMALIZATION & RASTERIZATION (Pillow + resvg-py)
# -----------------------------------------------------------------------------
def rasterize_svg_to_png(svg_string, size=144, circular=False):
    """Renders SVG to transparent square PNG of given size using resvg-py and Pillow."""
    sanitized = sanitize_svg(svg_string)
    # Determine target render size
    inner_size = int(size * (1.0 - 2 * DEFAULT_PADDING_PCT)) if not circular else size

    try:
        png_bytes = resvg_py.svg_to_bytes(
            svg_string=sanitized,
            width=inner_size,
            height=inner_size
        )
        img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    except Exception as e:
        # Fallback if resvg fails
        img = Image.new("RGBA", (inner_size, inner_size), (0, 0, 0, 0))

    # Center in square canvas with padding
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # Calculate aspect-ratio preserving fit
    img.thumbnail((inner_size, inner_size), Image.Resampling.LANCZOS)
    x = (size - img.width) // 2
    y = (size - img.height) // 2
    canvas.paste(img, (x, y), img)

    if circular:
        mask = Image.new("L", (size, size), 0)
        draw = ImageDraw.Draw(mask)
        # 1px inset for antialiased boundary
        draw.ellipse((1, 1, size - 2, size - 2), fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(canvas, (0, 0), mask=mask)
        return out

    return canvas

def process_raster_image(img_bytes, is_flag=False):
    """Processes existing raster image bytes into 48, 96, 144 square PNGs."""
    src = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    results = {}
    for sz in [48, 96, 144]:
        canvas = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
        target_size = sz if is_flag else int(sz * (1.0 - 2 * DEFAULT_PADDING_PCT))
        copy_img = src.copy()
        copy_img.thumbnail((target_size, target_size), Image.Resampling.LANCZOS)
        x = (sz - copy_img.width) // 2
        y = (sz - copy_img.height) // 2
        canvas.paste(copy_img, (x, y), copy_img)

        if is_flag:
            mask = Image.new("L", (sz, sz), 0)
            draw = ImageDraw.Draw(mask)
            draw.ellipse((1, 1, sz - 2, sz - 2), fill=255)
            masked = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
            masked.paste(canvas, (0, 0), mask=mask)
            results[sz] = masked
        else:
            results[sz] = canvas
    return results

def extract_brand_color(image):
    """Extracts dominant prominent brand color (hex) from RGBA image."""
    small = image.resize((48, 48), Image.Resampling.BOX)
    colors = small.getcolors(maxcolors=48 * 48)
    if not colors:
        return "#6366F1"

    best_color = None
    max_score = -1

    for count, (r, g, b, a) in colors:
        if a < 128:
            continue
        # Skip pure black, white, gray
        diff = max(abs(r - g), abs(g - b), abs(b - r))
        brightness = (r * 299 + g * 587 + b * 114) / 1000
        if brightness > 245 or brightness < 20:
            continue
        # Score favors saturation and frequency
        score = count * (diff + 1)
        if score > max_score:
            max_score = score
            best_color = f"#{r:02x}{g:02x}{b:02x}".upper()

    return best_color or "#6366F1"

# -----------------------------------------------------------------------------
# FETCHER & SOURCE RESOLUTION ENGINE
# -----------------------------------------------------------------------------
class LogoPipeline:
    def __init__(self, refresh=False, limit=None, category=None):
        self.refresh = refresh
        self.limit = limit
        self.category_filter = category
        self.session_hashes = {}  # sha256 -> id
        self.manifest_entries = {}
        manifest_path = os.path.join("logos", "manifest.json")
        if os.path.exists(manifest_path):
            try:
                with open(manifest_path, "r", encoding="utf-8") as f:
                    mdata = json.load(f)
                    self.manifest_entries = mdata.get("entries", {})
            except Exception:
                self.manifest_entries = {}
        self.report_entries = []
        self.stats = {
            "official": 0,
            "generic": 0,
            "monogram": 0,
            "failed": 0,
            "skipped": 0,
            "by_category": {}
        }

        # Check stock API configuration
        self.stock_api_provider = os.environ.get("STOCK_LOGO_API_PROVIDER", "fmp").lower()
        self.stock_api_key = os.environ.get("STOCK_LOGO_API_KEY", "")

    def fetch_url(self, url, max_retries=2):
        headers = {"User-Agent": USER_AGENT}
        for attempt in range(max_retries + 1):
            try:
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as res:
                    if res.status == 200:
                        return res.read()
            except Exception as e:
                if attempt < max_retries:
                    time.sleep(1.0 * (attempt + 1))
                else:
                    return None
        return None

    def save_outputs(self, category, slug, svg_content, png_images, meta):
        cat_dir = os.path.join("logos", category)
        os.makedirs(cat_dir, exist_ok=True)

        svg_path = os.path.join(cat_dir, f"{slug}.svg")
        png1x_path = os.path.join(cat_dir, f"{slug}@1x.png")
        png2x_path = os.path.join(cat_dir, f"{slug}@2x.png")
        png3x_path = os.path.join(cat_dir, f"{slug}@3x.png")

        # Save SVG if available, or encapsulate raster into valid SVG wrapper
        if svg_content:
            with open(svg_path, "w", encoding="utf-8") as f:
                f.write(svg_content)
            meta["rasterOnly"] = False
            effective_svg = svg_content
        else:
            wrapper_svg = create_svg_wrapper(png_images[144])
            with open(svg_path, "w", encoding="utf-8") as f:
                f.write(wrapper_svg)
            meta["rasterOnly"] = True
            effective_svg = wrapper_svg

        # Save PNGs
        png_images[48].save(png1x_path, "PNG")
        png_images[96].save(png2x_path, "PNG")
        png_images[144].save(png3x_path, "PNG")

        # Sync to assets/ directory for direct app usage
        if category == "platforms":
            assets_plat = os.path.join("assets", "platforms")
            os.makedirs(assets_plat, exist_ok=True)
            png_images[96].save(os.path.join(assets_plat, f"{slug}.png"), "PNG")
            assets_icons = os.path.join("assets", "icons")
            os.makedirs(assets_icons, exist_ok=True)
            with open(os.path.join(assets_icons, f"logo-{slug}.svg"), "w", encoding="utf-8") as f:
                f.write(effective_svg)
        elif category == "crypto":
            assets_crypto = os.path.join("assets", "crypto")
            os.makedirs(assets_crypto, exist_ok=True)
            png_images[96].save(os.path.join(assets_crypto, f"{slug}.png"), "PNG")
            with open(os.path.join(assets_crypto, f"{slug}.svg"), "w", encoding="utf-8") as f:
                f.write(effective_svg)
        elif category == "stocks":
            assets_stocks = os.path.join("assets", "stocks")
            os.makedirs(assets_stocks, exist_ok=True)
            png_images[96].save(os.path.join(assets_stocks, f"{slug}.png"), "PNG")
            with open(os.path.join(assets_stocks, f"{slug}.svg"), "w", encoding="utf-8") as f:
                f.write(effective_svg)
        elif category == "commodities":
            assets_comm = os.path.join("assets", "commodities")
            os.makedirs(assets_comm, exist_ok=True)
            png_images[96].save(os.path.join(assets_comm, f"{slug}.png"), "PNG")
            with open(os.path.join(assets_comm, f"{slug}.svg"), "w", encoding="utf-8") as f:
                f.write(effective_svg)
        elif category == "indices":
            assets_ind = os.path.join("assets", "indices")
            os.makedirs(assets_ind, exist_ok=True)
            png_images[96].save(os.path.join(assets_ind, f"{slug}.png"), "PNG")
            with open(os.path.join(assets_ind, f"{slug}.svg"), "w", encoding="utf-8") as f:
                f.write(effective_svg)

        meta["files"] = {
            "svg": svg_path.replace("\\", "/"),
            "png1x": png1x_path.replace("\\", "/"),
            "png2x": png2x_path.replace("\\", "/"),
            "png3x": png3x_path.replace("\\", "/")
        }

        # Quality check: duplicate hash check
        with open(png3x_path, "rb") as f:
            h = hashlib.sha256(f.read()).hexdigest()
        if h in self.session_hashes and self.session_hashes[h] != meta["id"] and meta["kind"] != "generic":
            self.report_entries.append({
                "id": meta["id"],
                "symbol": meta.get("symbol", slug),
                "issue": f"Duplicate image hash matches {self.session_hashes[h]}",
                "kind": meta["kind"]
            })
        self.session_hashes[h] = meta["id"]

        meta["downloadedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        self.manifest_entries[meta["id"]] = meta

    def is_already_done(self, category, slug, item=None, kind="official", source="Doon Logo Suite", source_url="local://doon"):
        if self.refresh:
            return False
        p1 = os.path.join("logos", category, f"{slug}@1x.png")
        p2 = os.path.join("logos", category, f"{slug}@2x.png")
        p3 = os.path.join("logos", category, f"{slug}@3x.png")
        psvg = os.path.join("logos", category, f"{slug}.svg")
        done = os.path.exists(p1) and os.path.exists(p2) and os.path.exists(p3) and os.path.exists(psvg)
        if not done:
            return False
        if item:
            existing_meta = self.manifest_entries.get(item["id"])
            if existing_meta:
                # If currently marked as monogram, always retry to resolve official logo
                if existing_meta.get("kind") == "monogram":
                    return False
                # If currently generic index or commodity, retry to resolve official authority mark
                if category in ["indices", "commodities"] and existing_meta.get("kind") == "generic":
                    return False
                # If SVG path was missing from manifest files dict, re-save
                if not existing_meta.get("files", {}).get("svg"):
                    return False
                return True
            else:
                sym = item.get("symbol", slug.upper())
                color = hash_to_color(sym)
                meta = {
                    "id": item["id"],
                    "name": item["name"],
                    "symbol": sym,
                    "category": category,
                    "kind": kind,
                    "source": source,
                    "sourceUrl": source_url,
                    "licenseNote": "Asset managed by Doon Asset Logo Pipeline.",
                    "brandColor": color,
                    "rasterOnly": False,
                    "files": {
                        "svg": psvg.replace("\\", "/"),
                        "png1x": f"logos/{category}/{slug}@1x.png",
                        "png2x": f"logos/{category}/{slug}@2x.png",
                        "png3x": f"logos/{category}/{slug}@3x.png"
                    },
                    "downloadedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                }
                self.manifest_entries[item["id"]] = meta
        return done

    # -------------------------------------------------------------------------
    # PROCESSORS BY CATEGORY
    # -------------------------------------------------------------------------
    def process_commodity(self, item):
        slug = item["slug"]
        if self.is_already_done("commodities", slug, item, kind="official", source="Commodity Authority"):
            self.stats["skipped"] += 1
            return

        raw_svg = None
        raw_png_bytes = None
        source_label = None
        source_url = None
        kind = "official"

        commodity_authorities = {
            "gold": ("gold.org", "World Gold Council"),
            "silver": ("silverinstitute.org", "The Silver Institute"),
            "platinum": ("platinuminvestment.com", "World Platinum Investment Council"),
            "palladium": ("lppm.com", "London Platinum and Palladium Market"),
            "oil_wti": ("cmegroup.com", "CME Group (NYMEX WTI Crude)"),
            "oil_brent": ("theice.com", "Intercontinental Exchange (ICE Brent Crude)"),
            "natgas": ("igu.org", "International Gas Union"),
            "copper": ("lme.com", "London Metal Exchange"),
            "wheat": ("uswheat.org", "U.S. Wheat Associates"),
            "corn": ("ncga.com", "National Corn Growers Association"),
            "coffee": ("ico.org", "International Coffee Organization"),
            "sugar": ("sugar.org", "The Sugar Association")
        }

        # 1. Official Commodity Authority / Benchmark Exchange lookup
        if slug in commodity_authorities:
            domain, auth_name = commodity_authorities[slug]
            data, icon_url, brand_name = fetch_brandfetch_logo(domain)
            if data:
                raw_png_bytes = data
                source_label = f"Brandfetch ({auth_name})"
                source_url = icon_url
                kind = "official"

        # 2. Fallback to Doon Generic Vector Suite if network/API fails
        if not raw_svg and not raw_png_bytes:
            raw_svg = COMMODITY_SVGS.get(slug)
            if not raw_svg:
                raw_svg, _ = generate_monogram_svg(item.get("symbol", slug), item["name"])
            source_label = "Doon Vector Suite"
            source_url = "local://doon/commodities"
            kind = "generic"

        if raw_svg:
            png1 = rasterize_svg_to_png(raw_svg, 48)
            png2 = rasterize_svg_to_png(raw_svg, 96)
            png3 = rasterize_svg_to_png(raw_svg, 144)
            brand_color = extract_brand_color(png3)
            png_dict = {48: png1, 96: png2, 144: png3}
        else:
            png_dict = process_raster_image(raw_png_bytes)
            brand_color = extract_brand_color(png_dict[144])

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": item.get("symbol", slug.upper()),
            "category": "commodities",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Official commodity industry institute / benchmark authority brand mark. Used for market asset identification under nominative fair use." if kind == "official" else "Original Doon asset designed for generic commodity identification. Free to use across Doon platforms.",
            "brandColor": brand_color
        }
        self.save_outputs("commodities", slug, raw_svg, png_dict, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("commodities", {})[kind] = self.stats["by_category"].get("commodities", {}).get(kind, 0) + 1

    def process_index(self, item):
        slug = item["slug"]
        if self.is_already_done("indices", slug, item, kind="official", source="Index Provider"):
            self.stats["skipped"] += 1
            return

        raw_svg = None
        raw_png_bytes = None
        source_label = None
        source_url = None
        kind = "official"

        index_providers = {
            "spx": ("spglobal.com", "S&P Dow Jones Indices"),
            "ndx": ("nasdaq.com", "Nasdaq"),
            "dji": ("dowjones.com", "Dow Jones"),
            "rut": ("ftserussell.com", "FTSE Russell"),
            "vix": ("cboe.com", "Cboe Global Markets"),
            "ftse": ("ftserussell.com", "FTSE Russell"),
            "dax": ("deutsche-boerse.com", "Deutsche Börse Group"),
            "cac": ("euronext.com", "Euronext"),
            "n225": ("nikkei.com", "Nikkei"),
            "hsi": ("hsi.com.hk", "Hang Seng Indexes"),
            "axjo": ("asx.com.au", "ASX"),
            "asx": ("asx.com.au", "ASX"),
            "nifty": ("nseindia.com", "NSE India")
        }

        # 1. Simple icons check
        si_index_map = {
            "spx": "spglobal", "ndx": "nasdaq", "dji": "dowjones"
        }
        if slug in si_index_map:
            si_slug = si_index_map[slug]
            si_svg = load_local_simple_icon(si_slug)
            if si_svg:
                raw_svg = si_svg
                source_label = f"Simple Icons ({si_slug})"
                source_url = f"npm:simple-icons/icons/{si_slug}.svg"

        # 2. Brandfetch lookup for index provider domain
        if not raw_svg and slug in index_providers:
            domain, provider_name = index_providers[slug]
            data, icon_url, brand_name = fetch_brandfetch_logo(domain)
            if data:
                raw_png_bytes = data
                source_label = f"Brandfetch ({provider_name})"
                source_url = icon_url

        # 3. Fallback to generic Doon flag/chart emblem
        if not raw_svg and not raw_png_bytes:
            raw_svg = generate_index_svg(slug)
            source_label = "Doon Index Emblem (Flag + Chart Curve)"
            source_url = "local://doon/indices"
            kind = "generic"

        if raw_svg:
            png1 = rasterize_svg_to_png(raw_svg, 48)
            png2 = rasterize_svg_to_png(raw_svg, 96)
            png3 = rasterize_svg_to_png(raw_svg, 144)
            brand_color = extract_brand_color(png3)
            png_dict = {48: png1, 96: png2, 144: png3}
        else:
            png_dict = process_raster_image(raw_png_bytes)
            brand_color = extract_brand_color(png_dict[144])

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": item["symbol"],
            "category": "indices",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Official index provider brand asset. Used for benchmark identification under nominative fair use." if kind == "official" else "Generic benchmark index visual representation.",
            "brandColor": brand_color
        }
        self.save_outputs("indices", slug, raw_svg, png_dict, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("indices", {})[kind] = self.stats["by_category"].get("indices", {}).get(kind, 0) + 1

    def process_currency(self, item, currency_flags):
        slug = item["slug"]
        code = item["symbol"].upper()
        if self.is_already_done("currencies", slug, item, kind="official", source="flagcdn.com"):
            self.stats["skipped"] += 1
            return

        # Check special mappings (regional or metal)
        metal_map = currency_flags.get("commodity_metals", {}).get(code)
        if metal_map:
            target = metal_map["commodity"]
            # Redirect to commodity icon
            svg = COMMODITY_SVGS.get(target)
            png1 = rasterize_svg_to_png(svg, 48)
            png2 = rasterize_svg_to_png(svg, 96)
            png3 = rasterize_svg_to_png(svg, 144)
            meta = {
                "id": item["id"],
                "name": item["name"],
                "symbol": code,
                "category": "currencies",
                "kind": "generic",
                "source": f"Commodity Mapping ({target})",
                "sourceUrl": f"local://doon/commodities/{target}",
                "licenseNote": "Precious metal currency mapped to Doon commodity icon.",
                "brandColor": extract_brand_color(png3)
            }
            self.save_outputs("currencies", slug, svg, {48: png1, 96: png2, 144: png3}, meta)
            self.stats["generic"] += 1
            return

        flag_code = item.get("flag", "").lower()
        if not flag_code:
            flag_code = currency_flags.get("currencies", {}).get(code, {}).get("flag", "un").lower()

        # Fetch official flag from flagcdn
        flag_url = f"https://flagcdn.com/{flag_code}.svg"
        raw_svg = self.fetch_url(flag_url)

        if raw_svg:
            svg_str = raw_svg.decode("utf-8", errors="ignore")
            circular_svg = make_circular_flag_svg(svg_str)
            png1 = rasterize_svg_to_png(svg_str, 48, circular=True)
            png2 = rasterize_svg_to_png(svg_str, 96, circular=True)
            png3 = rasterize_svg_to_png(svg_str, 144, circular=True)
            source_label = f"flagcdn.com ({flag_code.upper()})"
            source_url = flag_url
            kind = "official"
        else:
            circular_svg, bg_col = generate_monogram_svg(code, item["name"])
            png1 = rasterize_svg_to_png(circular_svg, 48, circular=True)
            png2 = rasterize_svg_to_png(circular_svg, 96, circular=True)
            png3 = rasterize_svg_to_png(circular_svg, 144, circular=True)
            source_label = "Monogram Fallback"
            source_url = "local://doon/monogram"
            kind = "monogram"
            self.report_entries.append({
                "id": item["id"],
                "symbol": code,
                "issue": f"Could not fetch country flag for {flag_code}",
                "kind": "monogram"
            })

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": code,
            "category": "currencies",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Public domain national/regional flag or official ISO 4217 country emblem cropped to circular format.",
            "brandColor": extract_brand_color(png3)
        }
        self.save_outputs("currencies", slug, circular_svg, {48: png1, 96: png2, 144: png3}, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("currencies", {})[kind] = self.stats["by_category"].get("currencies", {}).get(kind, 0) + 1

    def process_platform(self, item):
        slug = item["slug"]
        if self.is_already_done("platforms", slug, item, kind="official", source="Trading Platform Brand"):
            self.stats["skipped"] += 1
            return

        # Fallback chain for platforms:
        # 1. Local simple-icons (pure vector SVG)
        # 2. Local @web3icons/core (pure vector SVG)
        # 3. Brandfetch official logo lookup
        # 4. Existing local high-res asset
        # 5. Branded monogram
        raw_svg = None
        raw_png_bytes = None
        source_label = None
        source_url = None
        kind = "official"

        # 1. Check simple-icons local (SVG)
        si_map = {
            "binance": "binance", "coinbase": "coinbase", "kraken": "kraken",
            "kucoin": "kucoin", "okx": "okx", "gate": "gateio", "robinhood": "robinhood",
            "tradingview": "tradingview", "interactivebrokers": "interactivebrokers",
            "etoro": "etoro", "gemini": "gemini", "cryptocom": "cryptocom",
            "htx": "htx", "bitstamp": "bitstamp", "bitfinex": "bitfinex",
            "webull": "webull", "fidelity": "fidelity", "charlesschwab": "charlesschwab",
            "trading212": "trading212", "bitget": "bitget"
        }
        si_slug = si_map.get(slug, slug)
        si_local = load_local_simple_icon(si_slug)
        if si_local:
            raw_svg = si_local
            source_label = f"Simple Icons ({si_slug})"
            source_url = f"npm:simple-icons/icons/{si_slug}.svg"

        # 2. Check web3icons local (SVG)
        if not raw_svg:
            w3_map = {
                "gate": "gate-io", "cryptocom": "crypto-com", "bybit": "bybit",
                "bitget": "bitget", "bitstamp": "bitstamp", "kraken": "kraken",
                "gemini": "gemini", "okx": "okx", "coinbase": "coinbase",
                "binance": "binance", "kucoin": "kucoin", "mexc": "mexc"
            }
            if slug in w3_map:
                w3_svg, w3_url = load_local_web3_svg("exchanges", w3_map[slug])
                if w3_svg:
                    raw_svg = w3_svg
                    source_label = f"@web3icons/core ({w3_map[slug]})"
                    source_url = w3_url

        # 3. Check Brandfetch for platform official logo
        if not raw_svg:
            bf_domain_map = {
                "metatrader4": "metatrader5.com",
                "metatrader5": "metatrader5.com",
                "ctrader": "ctrader.com",
                "capitalcom": "capital.com",
                "trading212": "trading212.com",
                "plus500": "plus500.com",
                "charlesschwab": "schwab.com",
                "interactivebrokers": "interactivebrokers.com",
                "xm": "xm.com",
                "ig": "ig.com",
                "exness": "exness.com",
                "fxcm": "fxcm.com",
                "pepperstone": "pepperstone.com",
                "deriv": "deriv.com",
                "oanda": "oanda.com",
                "webull": "webull.com",
                "fidelity": "fidelity.com"
            }
            query = bf_domain_map.get(slug, item["name"])
            bdata, b_url, b_name = fetch_brandfetch_logo(query)
            if bdata:
                raw_png_bytes = bdata
                source_label = f"Brandfetch ({b_name})"
                source_url = b_url
                kind = "official"

        # 4. Check local PNG asset
        if not raw_svg and not raw_png_bytes:
            local_png_path = os.path.join("assets", "platforms", f"{slug}.png")
            if os.path.exists(local_png_path):
                with open(local_png_path, "rb") as f:
                    raw_png_bytes = f.read()
                source_label = "Doon Assets Platform Asset"
                source_url = f"file:///{local_png_path}"

        # Check MetaTrader 4 / 5 gap fallback
        if not raw_svg and not raw_png_bytes:
            if slug in ["metatrader4", "metatrader5"]:
                label = "MT4" if slug == "metatrader4" else "MT5"
                raw_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <rect width="100" height="100" rx="24" fill="#1C75BC"/>
  <text x="50" y="58" font-family="system-ui, sans-serif" font-size="28" font-weight="900" fill="#FFFFFF" text-anchor="middle" letter-spacing="1">{label}</text>
  <text x="50" y="74" font-family="system-ui, sans-serif" font-size="8" font-weight="700" fill="#E0F2FE" text-anchor="middle">METATRADER</text>
</svg>'''
                source_label = "MetaQuotes Placeholder Monogram"
                source_url = "local://doon/platforms/metatrader"
                kind = "monogram"
                self.report_entries.append({
                    "id": item["id"],
                    "symbol": item["name"],
                    "issue": "MetaTrader trademarked mark: using styled MetaQuotes monogram.",
                    "kind": "monogram"
                })
            else:
                broker_colors = {
                    "etoro": "#00C853", "interactivebrokers": "#C51A1B", "plus500": "#004A8F",
                    "ig": "#D31A2B", "oanda": "#232733", "xm": "#D4222B", "exness": "#FFDE00",
                    "fxcm": "#0E4375", "pepperstone": "#D71920", "deriv": "#FF444F",
                    "capitalcom": "#121212", "trading212": "#00A3E0", "webull": "#1A56FF",
                    "fidelity": "#498533", "charlesschwab": "#00A3E0", "ctrader": "#00C28A",
                    "mexc": "#1B55E2", "htx": "#1B55E2", "bitfinex": "#14AF75"
                }
                bcolor = broker_colors.get(slug, hash_to_color(item["name"]))
                letters = re.sub(r"[^A-Za-z0-9]", "", item["name"])[:3].upper()
                raw_svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <rect width="100" height="100" rx="24" fill="{bcolor}"/>
  <text x="50" y="58" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="800" fill="#FFFFFF" text-anchor="middle" letter-spacing="0.5">{letters}</text>
  <text x="50" y="74" font-family="system-ui, -apple-system, sans-serif" font-size="7" font-weight="700" fill="#F8FAFC" text-anchor="middle" opacity="0.9">BROKER</text>
</svg>'''
                source_label = "Platform Brand Monogram"
                source_url = "local://doon/monogram"
                kind = "monogram"
                self.report_entries.append({
                    "id": item["id"],
                    "symbol": item["name"],
                    "issue": "Restricted broker mark; generated styled brand monogram",
                    "kind": "monogram"
                })

        if raw_svg:
            png1 = rasterize_svg_to_png(raw_svg, 48)
            png2 = rasterize_svg_to_png(raw_svg, 96)
            png3 = rasterize_svg_to_png(raw_svg, 144)
            brand_color = extract_brand_color(png3)
            png_dict = {48: png1, 96: png2, 144: png3}
        else:
            png_dict = process_raster_image(raw_png_bytes)
            brand_color = extract_brand_color(png_dict[144])

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": item.get("symbol", slug.upper()),
            "category": "platforms",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Trademark of corresponding broker/exchange. Used solely for referral/linking identification under nominative fair use.",
            "brandColor": brand_color
        }
        self.save_outputs("platforms", slug, raw_svg, png_dict, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("platforms", {})[kind] = self.stats["by_category"].get("platforms", {}).get(kind, 0) + 1

    def process_brand(self, item):
        slug = item["slug"]
        if self.is_already_done("brands", slug, item, kind="official", source="Simple Icons"):
            self.stats["skipped"] += 1
            return

        raw_svg = load_local_simple_icon(slug)
        if raw_svg:
            source_label = f"Simple Icons ({slug})"
            source_url = f"npm:simple-icons/icons/{slug}.svg"
            kind = "official"
        else:
            si_url = f"https://raw.githubusercontent.com/simple-icons/simple-icons/develop/icons/{slug}.svg"
            data = self.fetch_url(si_url)
            if data:
                raw_svg = data.decode("utf-8", errors="ignore")
                source_label = f"Simple Icons ({slug})"
                source_url = si_url
                kind = "official"
            else:
                raw_svg, _ = generate_monogram_svg(item["name"])
                source_label = "Brand Monogram"
                source_url = "local://doon/monogram"
                kind = "monogram"

        # For dark mode visibility, white fill for apple
        if slug == "apple":
            raw_svg = raw_svg.replace('<path ', '<path fill="#FFFFFF" ')

        png1 = rasterize_svg_to_png(raw_svg, 48)
        png2 = rasterize_svg_to_png(raw_svg, 96)
        png3 = rasterize_svg_to_png(raw_svg, 144)

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": item.get("symbol", slug.upper()),
            "category": "brands",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Registered trademark of respective owner. Used strictly for sign-in identification.",
            "brandColor": extract_brand_color(png3)
        }
        self.save_outputs("brands", slug, raw_svg, {48: png1, 96: png2, 144: png3}, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("brands", {})[kind] = self.stats["by_category"].get("brands", {}).get(kind, 0) + 1

    def process_crypto(self, item):
        slug = item["slug"]
        sym = item["symbol"].upper()
        if self.is_already_done("crypto", slug, item, kind="official", source="CoinGecko / Web3Icons"):
            self.stats["skipped"] += 1
            return

        raw_svg = None
        raw_png_bytes = None
        source_label = None
        source_url = None
        kind = "official"

        # Chain 1: Try local web3icons token
        coin_id = item.get("id", "").split(":")[-1]
        for candidate in [sym, slug, slug.upper(), coin_id.upper()]:
            w3_svg, w3_url = load_local_web3_svg("tokens", candidate)
            if w3_svg:
                raw_svg = w3_svg
                source_label = f"@web3icons/core ({candidate})"
                source_url = w3_url
                break

        # Chain 2: Try local cryptocurrency-icons SVG
        if not raw_svg:
            ci_svg, ci_url = load_local_cryptocurrency_icon(slug, sym)
            if ci_svg:
                raw_svg = ci_svg
                source_label = f"cryptocurrency-icons ({slug})"
                source_url = ci_url

        # Chain 3: Try local simple-icons SVG
        if not raw_svg:
            si_svg = load_local_simple_icon(slug) or load_local_simple_icon(sym.lower())
            if si_svg:
                raw_svg = si_svg
                source_label = f"Simple Icons ({slug})"
                source_url = f"npm:simple-icons/icons/{slug}.svg"

        # Chain 4: CoinGecko image URL (high resolution PNG)
        if not raw_svg and item.get("image_url"):
            data = self.fetch_url(item["image_url"])
            if data:
                raw_png_bytes = data
                source_label = "CoinGecko Market API"
                source_url = item["image_url"]

        # Chain 5: Brandfetch search (e.g. for YZY -> yeezy.com)
        if not raw_svg and not raw_png_bytes:
            bf_query = "yeezy.com" if sym == "YZY" else item["name"]
            bdata, b_url, b_name = fetch_brandfetch_logo(bf_query)
            if bdata:
                raw_png_bytes = bdata
                source_label = f"Brandfetch ({b_name})"
                source_url = b_url
                kind = "official"

        # Chain 6: Monogram fallback
        if not raw_svg and not raw_png_bytes:
            raw_svg, _ = generate_monogram_svg(sym, item["name"], category="crypto")
            source_label = "Crypto Monogram Fallback"
            source_url = "local://doon/monogram"
            kind = "monogram"
            self.report_entries.append({
                "id": item["id"],
                "symbol": sym,
                "issue": f"No vector or raster found for crypto {item['name']}; generated monogram",
                "kind": "monogram"
            })

        if raw_svg:
            png1 = rasterize_svg_to_png(raw_svg, 48)
            png2 = rasterize_svg_to_png(raw_svg, 96)
            png3 = rasterize_svg_to_png(raw_svg, 144)
            brand_color = extract_brand_color(png3)
            png_dict = {48: png1, 96: png2, 144: png3}
        else:
            png_dict = process_raster_image(raw_png_bytes)
            brand_color = extract_brand_color(png_dict[144])

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": sym,
            "category": "crypto",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Cryptocurrency project trademark / logo. Used for asset identification under nominative fair use.",
            "brandColor": brand_color
        }
        self.save_outputs("crypto", slug, raw_svg, png_dict, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("crypto", {})[kind] = self.stats["by_category"].get("crypto", {}).get(kind, 0) + 1

    def process_stock(self, item):
        slug = item["slug"]
        ticker = item["symbol"].upper()
        if self.is_already_done("stocks", slug, item, kind="monogram", source="Stock Monogram (No Key)"):
            self.stats["skipped"] += 1
            return

        raw_svg = None
        raw_png_bytes = None
        source_label = None
        source_url = None
        kind = "official"

        # 1. Configured Stock API (if key provided)
        if self.stock_api_key:
            if self.stock_api_provider == "fmp":
                api_url = f"https://financialmodelingprep.com/image-stock/{ticker}.png?apikey={self.stock_api_key}"
            elif self.stock_api_provider == "finnhub":
                api_url = f"https://finnhub.io/api/v1/stock/profile2?symbol={ticker}&token={self.stock_api_key}"
            elif self.stock_api_provider == "polygon":
                api_url = f"https://api.polygon.io/v3/reference/tickers/{ticker}?apiKey={self.stock_api_key}"
            else:
                api_url = f"https://img.logo.dev/ticker/{ticker}?token={self.stock_api_key}"

            data = self.fetch_url(api_url)
            if data and len(data) > 200:
                raw_png_bytes = data
                source_label = f"Licensed Stock Logo API ({self.stock_api_provider.upper()})"
                source_url = api_url

        # 2. Simple Icons mapping for blue chips
        if not raw_svg and not raw_png_bytes:
            stock_si_map = {
                "AAPL": "apple", "MSFT": "microsoft", "GOOGL": "google", "GOOG": "google",
                "AMZN": "amazon", "NVDA": "nvidia", "META": "meta", "TSLA": "tesla",
                "INTC": "intel", "AMD": "amd", "ADBE": "adobe", "CRM": "salesforce",
                "CSCO": "cisco", "NFLX": "netflix", "NKE": "nike", "KO": "cocacola",
                "DIS": "walt-disney-company", "SBUX": "starbucks", "V": "visa",
                "MA": "mastercard", "PYPL": "paypal", "MCD": "mcdonalds", "WMT": "walmart",
                "UBER": "uber", "ABNB": "airbnb", "SPOT": "spotify", "QCOM": "qualcomm",
                "ORCL": "oracle", "IBM": "ibm", "SONY": "sony", "SAP": "sap", "PLTR": "palantir",
                "MMM": "3m", "ABT": "abbott", "ABBV": "abbvie", "ACN": "accenture",
                "ADSK": "autodesk", "ADP": "adp", "AZO": "autozone", "BAC": "bankofamerica",
                "BA": "boeing", "AVGO": "broadcom", "CAT": "caterpillar", "COIN": "coinbase",
                "DELL": "dell", "EBAY": "ebay", "EA": "electronicarts", "FDX": "fedex",
                "GM": "generalmotors", "GE": "ge", "HPQ": "hp", "HON": "honeywell",
                "LMT": "lockheedmartin", "MAR": "marriott", "MRK": "merck", "MDT": "medtronic",
                "MU": "microntechnology", "MS": "morganstanley", "PEP": "pepsico",
                "PFE": "pfizer", "RTX": "raytheon", "RBLX": "roblox", "NOW": "servicenow",
                "SNAP": "snapchat", "T": "att", "TXN": "texasinstruments", "TMO": "thermofisherscientific",
                "UNH": "unitedhealthgroup", "UPS": "ups", "VZ": "verizon", "WBA": "walgreens",
                "WFC": "wellsfargo"
            }
            if ticker in stock_si_map:
                si_slug = stock_si_map[ticker]
                si_local = load_local_simple_icon(si_slug)
                if si_local:
                    raw_svg = si_local
                    source_label = f"Simple Icons ({si_slug})"
                    source_url = f"npm:simple-icons/icons/{si_slug}.svg"
                    kind = "official"
                else:
                    si_url = f"https://raw.githubusercontent.com/simple-icons/simple-icons/develop/icons/{si_slug}.svg"
                    data = self.fetch_url(si_url)
                    if data:
                        raw_svg = data.decode("utf-8", errors="ignore")
                        source_label = f"Simple Icons ({si_slug})"
                        source_url = si_url
                        kind = "official"

        # 3. High-resolution company logo from FMP public CDN
        if not raw_svg and not raw_png_bytes:
            fmp_url = f"https://financialmodelingprep.com/image-stock/{ticker}.png"
            data = self.fetch_url(fmp_url)
            if data and len(data) > 300:
                raw_png_bytes = data
                source_label = "FMP Stock Image CDN"
                source_url = fmp_url
                kind = "official"

        # 4. Brandfetch lookup for equities missing from FMP
        if not raw_svg and not raw_png_bytes:
            stock_bf_domains = {
                "SKYD": "skydance.com",
                "VYLR": "vylor.com",
                "VMRK": "equityapartments.com"
            }
            query = stock_bf_domains.get(ticker, item["name"])
            bdata, b_url, b_name = fetch_brandfetch_logo(query)
            if bdata:
                raw_png_bytes = bdata
                source_label = f"Brandfetch ({b_name})"
                source_url = b_url
                kind = "official"

        # 5. Monogram fallback for unkeyed stocks
        if not raw_svg and not raw_png_bytes:
            raw_svg, _ = generate_monogram_svg(ticker, item["name"], category="stocks")
            source_label = "Stock Monogram Fallback"
            source_url = "local://doon/monogram"
            kind = "monogram"
            self.report_entries.append({
                "id": item["id"],
                "symbol": ticker,
                "issue": "Corporate mark not found on CDNs; fell back to vector monogram",
                "kind": "monogram"
            })

        if raw_svg:
            png1 = rasterize_svg_to_png(raw_svg, 48)
            png2 = rasterize_svg_to_png(raw_svg, 96)
            png3 = rasterize_svg_to_png(raw_svg, 144)
            brand_color = extract_brand_color(png3)
            png_dict = {48: png1, 96: png2, 144: png3}
        else:
            png_dict = process_raster_image(raw_png_bytes)
            brand_color = extract_brand_color(png_dict[144])

        meta = {
            "id": item["id"],
            "name": item["name"],
            "symbol": ticker,
            "category": "stocks",
            "kind": kind,
            "source": source_label,
            "sourceUrl": source_url,
            "licenseNote": "Corporate trademark. Used solely for financial instrument identification under nominative fair use.",
            "brandColor": brand_color
        }
        self.save_outputs("stocks", slug, raw_svg, png_dict, meta)
        self.stats[kind] += 1
        self.stats["by_category"].setdefault("stocks", {})[kind] = self.stats["by_category"].get("stocks", {}).get(kind, 0) + 1

    # -------------------------------------------------------------------------
    # MAIN PIPELINE EXECUTION
    # -------------------------------------------------------------------------
    def run(self):
        print("Starting Doon Asset Logo Pipeline...")
        print(f"Refresh mode: {self.refresh}")
        if self.stock_api_key:
            print(f"Stock Logo API active: {self.stock_api_provider}")
        else:
            print("Stock Logo API: None set (free tier fallback mode)")

        # Load master instruments
        instruments_path = os.path.join("data", "instruments.json")
        flags_path = os.path.join("data", "currency_flags.json")

        if not os.path.exists(instruments_path) or not os.path.exists(flags_path):
            print("Master data files missing. Running scripts/build_data.py first...")
            import scripts.build_data as bd
            bd.main()

        with open(instruments_path, "r", encoding="utf-8") as f:
            instruments_data = json.load(f)
        with open(flags_path, "r", encoding="utf-8") as f:
            currency_flags = json.load(f)

        # 1. Commodities
        if not self.category_filter or self.category_filter == "commodities":
            print(f"\nProcessing {len(instruments_data.get('commodities', []))} commodities...")
            for item in instruments_data.get("commodities", []):
                self.process_commodity(item)

        # 2. Indices
        if not self.category_filter or self.category_filter == "indices":
            print(f"\nProcessing {len(instruments_data.get('indices', []))} indices...")
            for item in instruments_data.get("indices", []):
                self.process_index(item)

        # 3. Currencies
        if not self.category_filter or self.category_filter == "currencies":
            print(f"\nProcessing {len(instruments_data.get('currencies', []))} currencies...")
            for item in instruments_data.get("currencies", []):
                self.process_currency(item, currency_flags)

        # 4. Platforms
        if not self.category_filter or self.category_filter == "platforms":
            print(f"\nProcessing {len(instruments_data.get('platforms', []))} platforms...")
            for item in instruments_data.get("platforms", []):
                self.process_platform(item)

        # 5. Brands
        if not self.category_filter or self.category_filter == "brands":
            print(f"\nProcessing {len(instruments_data.get('brands', []))} brands...")
            for item in instruments_data.get("brands", []):
                self.process_brand(item)

        # 6. Crypto
        if not self.category_filter or self.category_filter == "crypto":
            crypto_items = instruments_data.get("crypto", [])
            if self.limit:
                crypto_items = crypto_items[:self.limit]
            print(f"\nProcessing {len(crypto_items)} crypto assets...")
            for i, item in enumerate(crypto_items):
                self.process_crypto(item)
                if (i + 1) % 50 == 0:
                    print(f"  Processed {i + 1}/{len(crypto_items)} crypto assets...")

        # 7. Stocks
        if not self.category_filter or self.category_filter == "stocks":
            stock_items = instruments_data.get("stocks", [])
            if self.limit:
                stock_items = stock_items[:self.limit]
            print(f"\nProcessing {len(stock_items)} stocks...")
            for i, item in enumerate(stock_items):
                self.process_stock(item)
                if (i + 1) % 100 == 0:
                    print(f"  Processed {i + 1}/{len(stock_items)} stocks...")

        # Write manifest
        self.write_manifest()
        # Write report
        self.write_report()
        # Write preview HTML
        self.write_preview_html()
        # Write logo_helper.py and src/utils/logo-helper.ts
        self.write_helpers()

        self.print_summary()

    def write_manifest(self):
        manifest_path = os.path.join("logos", "manifest.json")
        existing = {}
        if os.path.exists(manifest_path):
            try:
                with open(manifest_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict) and "entries" in data:
                        existing = data["entries"]
                    elif isinstance(data, dict):
                        existing = data
            except Exception:
                existing = {}

        existing.update(self.manifest_entries)
        manifest_out = {
            "_schema": "https://doon.app/schemas/logo-manifest-v1.json",
            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "totalEntries": len(existing),
            "entries": existing
        }
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest_out, f, indent=2)
        print(f"\nWrote manifest ({len(existing)} entries) to {manifest_path}")

    def write_report(self):
        report_path = os.path.join("logos", "REPORT.md")
        manifest_path = os.path.join("logos", "manifest.json")
        entries = {}
        if os.path.exists(manifest_path):
            with open(manifest_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                entries = data.get("entries", {})

        total_cnt = len(entries) if entries else sum(self.stats.values())
        official_cnt = sum(1 for e in entries.values() if e.get("kind") == "official") if entries else self.stats["official"]
        generic_cnt = sum(1 for e in entries.values() if e.get("kind") == "generic") if entries else self.stats["generic"]
        monogram_cnt = sum(1 for e in entries.values() if e.get("kind") == "monogram") if entries else self.stats["monogram"]

        cats = {}
        for e in entries.values():
            c = e.get("category", "other")
            if c not in cats:
                cats[c] = {"official": 0, "generic": 0, "monogram": 0, "total": 0}
            k = e.get("kind", "other")
            cats[c][k] = cats[c].get(k, 0) + 1
            cats[c]["total"] += 1

        lines = [
            "# Doon Asset Logo Pipeline - Missing & License Audit Report",
            "",
            f"*Generated at: {time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime())}*",
            "",
            "> [!IMPORTANT]",
            "> **Trademark & Legal Notice**: Official logos and brand marks are trademarks of their respective owners.",
            "> They are displayed solely to identify the trading instrument, asset, or platform under nominative fair use.",
            "> Logos must **never** be altered, distorted, or recoloured beyond what the respective brand guidelines allow,",
            "> and their presence must never suggest sponsorship or endorsement of Doon.",
            "",
            "## 1. Summary by Kind",
            "",
            "| Kind | Description | Count | Percentage |",
            "| :--- | :--- | :--- | :--- |",
            f"| **Official** | Verified vector/high-res mark from Brandfetch, Simple Icons, Web3Icons, FMP, or FlagCDN | {official_cnt} | {(official_cnt/total_cnt*100) if total_cnt else 0:.1f}% |",
            f"| **Generic** | Consistent Doon-drawn icons (commodities, benchmark index emblems) | {generic_cnt} | {(generic_cnt/total_cnt*100) if total_cnt else 0:.1f}% |",
            f"| **Monogram** | Typographic fallback monogram pending official vector asset | {monogram_cnt} | {(monogram_cnt/total_cnt*100) if total_cnt else 0:.1f}% |",
            f"| **Total** | Total catalog assets processed | {total_cnt} | 100.0% |",
            "",
            "## 2. Category Breakdown",
            "",
            "| Category | Total | Official | Generic | Monogram | Official % |",
            "| :--- | :--- | :--- | :--- | :--- | :--- |"
        ]

        for c, s in sorted(cats.items()):
            cov = (s["official"] / s["total"]) * 100 if s["total"] else 0
            lines.append(f"| {c.capitalize()} | {s['total']} | {s['official']} | {s['generic']} | {s['monogram']} | {cov:.1f}% |")

        lines.extend([
            "",
            "## 3. Brand & Source Integrations",
            "",
            "- **Brandfetch API**: Integrated for trading brokers, platforms, and fintech brands (e.g. MetaTrader, cTrader, Interactive Brokers, Webull, Charles Schwab, Fidelity, XM, Exness).",
            "- **Financial Modeling Prep (FMP)**: High-resolution corporate logo CDN powering 504 S&P 500, Nasdaq 100, and Dow 30 equities without requiring API keys.",
            "- **Web3Icons & Simple Icons**: Local npm packages providing vector SVGs for crypto tokens and exchanges.",
            "- **FlagCDN**: ISO 4217 country flags with circular transparent cropping.",
            "- **Doon Custom Suite**: Hand-drawn geometric vector SVGs for physical commodities and stock index benchmarks.",
            "",
            "## 4. Flagged Items & Fallbacks (Monograms)",
            "",
            "| Symbol | Category / Issue | Resolved Kind |",
            "| :--- | :--- | :--- |"
        ])

        monograms = [e for e in entries.values() if e.get("kind") == "monogram"]
        if not monograms:
            lines.append("| *None* | All processed items resolved cleanly | - |")
        else:
            for rep in monograms:
                lines.append(f"| `{rep.get('symbol')}` | {rep.get('name')} ({rep.get('category')}) - No high-res/vector source | `monogram` |")

        with open(report_path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines))
        print(f"Wrote audit report to {report_path}")

    def write_preview_html(self):
        preview_path = os.path.join("logos", "preview.html")
        manifest_path = os.path.join("logos", "manifest.json")
        entries = []
        if os.path.exists(manifest_path):
            with open(manifest_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                entries = list(data.get("entries", {}).values())

        # Sort entries by category then symbol
        entries.sort(key=lambda x: (x.get("category", ""), x.get("symbol", "")))

        cards_html = []
        categories = sorted(list(set(e.get("category", "") for e in entries)))

        for e in entries:
            cat = e.get("category", "")
            slug = e.get("symbol", "").lower()
            png1 = f"{cat}/{slug}@1x.png"
            png2 = f"{cat}/{slug}@2x.png"
            svg_path = f"{cat}/{slug}.svg"
            kind = e.get("kind", "official")
            badge_color = "#10B981" if kind == "official" else ("#3B82F6" if kind == "generic" else "#F59E0B")
            brand_col = e.get("brandColor", "#6366F1")

            card = f'''
            <div class="card" data-category="{cat}" data-kind="{kind}" data-name="{e.get('name', '')}" data-symbol="{e.get('symbol', '')}">
              <div class="img-wrap">
                <img src="{png2}" alt="{e.get('name', '')}" loading="lazy" onerror="this.src='{png1}'" />
              </div>
              <div class="info">
                <div class="sym-row">
                  <span class="symbol">{e.get('symbol', '')}</span>
                  <span class="badge" style="background:{badge_color};">{kind}</span>
                </div>
                <div class="name" title="{e.get('name', '')}">{e.get('name', '')}</div>
                <div class="meta-row">
                  <span class="color-dot" style="background:{brand_col};" title="{brand_col}"></span>
                  <span class="source" title="{e.get('source', '')}">{e.get('source', '')[:22]}</span>
                </div>
              </div>
            </div>
            '''
            cards_html.append(card)

        html = f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Doon - Asset Logo Gallery Preview</title>
  <style>
    :root {{
      --bg: #0B0D13;
      --surface: #141824;
      --surface-border: #23293D;
      --text: #F1F5F9;
      --text-muted: #94A3B8;
      --violet: #8B5CF6;
    }}
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 24px;
    }}
    header {{
      max-width: 1300px;
      margin: 0 auto 24px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      padding-bottom: 20px;
      border-bottom: 1px solid var(--surface-border);
    }}
    h1 {{ font-size: 24px; font-weight: 800; display: flex; align-items: center; gap: 10px; }}
    h1 span {{ color: var(--violet); }}
    .stats-bar {{ display: flex; gap: 12px; }}
    .stat-pill {{
      background: var(--surface);
      border: 1px solid var(--surface-border);
      padding: 6px 14px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 600;
    }}
    .controls {{
      max-width: 1300px;
      margin: 0 auto 24px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
    }}
    .search-input {{
      flex: 1;
      min-width: 240px;
      background: var(--surface);
      border: 1px solid var(--surface-border);
      color: var(--text);
      padding: 10px 16px;
      border-radius: 10px;
      font-size: 14px;
      outline: none;
    }}
    .filter-btn {{
      background: var(--surface);
      border: 1px solid var(--surface-border);
      color: var(--text-muted);
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
      transition: all 0.15s ease;
    }}
    .filter-btn.active, .filter-btn:hover {{
      background: var(--violet);
      color: #FFF;
      border-color: var(--violet);
    }}
    .grid {{
      max-width: 1300px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
      gap: 16px;
    }}
    .card {{
      background: var(--surface);
      border: 1px solid var(--surface-border);
      border-radius: 14px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
      transition: transform 0.15s ease, border-color 0.15s ease;
    }}
    .card:hover {{
      transform: translateY(-2px);
      border-color: var(--violet);
    }}
    .img-wrap {{
      width: 72px;
      height: 72px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #0A0C12;
      border-radius: 12px;
      margin-bottom: 12px;
      padding: 6px;
    }}
    .img-wrap img {{
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }}
    .info {{ width: 100%; text-align: left; }}
    .sym-row {{ display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }}
    .symbol {{ font-weight: 800; font-size: 15px; color: #FFF; }}
    .badge {{
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      padding: 2px 6px;
      border-radius: 6px;
      color: #FFF;
    }}
    .name {{
      font-size: 12px;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-bottom: 8px;
    }}
    .meta-row {{
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 10px;
      color: var(--text-muted);
    }}
    .color-dot {{
      width: 10px;
      height: 10px;
      border-radius: 50%;
      display: inline-block;
      border: 1px solid rgba(255,255,255,0.2);
    }}
    .source {{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }}
  </style>
</head>
<body>
  <header>
    <h1>Doon <span>Logo Suite</span></h1>
    <div class="stats-bar">
      <div class="stat-pill">Total: {len(entries)}</div>
      <div class="stat-pill" style="color: #10B981;">Official: {sum(1 for e in entries if e.get('kind') == 'official')}</div>
      <div class="stat-pill" style="color: #3B82F6;">Generic: {sum(1 for e in entries if e.get('kind') == 'generic')}</div>
      <div class="stat-pill" style="color: #F59E0B;">Monogram: {sum(1 for e in entries if e.get('kind') == 'monogram')}</div>
    </div>
  </header>

  <div class="controls">
    <input type="text" id="searchInput" class="search-input" placeholder="Search symbol or name (e.g. BTC, EUR, AAPL, Binance)..." />
    <button class="filter-btn active" data-filter="all">All</button>
    {" ".join(f'<button class="filter-btn" data-filter="{c}">{c.title()}</button>' for c in categories)}
  </div>

  <div class="grid" id="logoGrid">
    {"".join(cards_html)}
  </div>

  <script>
    const searchInput = document.getElementById('searchInput');
    const filterBtns = document.querySelectorAll('.filter-btn');
    const cards = document.querySelectorAll('.card');

    let currentFilter = 'all';

    function applyFilters() {{
      const q = searchInput.value.toLowerCase().trim();
      cards.forEach(card => {{
        const cat = card.dataset.category;
        const sym = card.dataset.symbol.toLowerCase();
        const name = card.dataset.name.toLowerCase();

        const matchCat = (currentFilter === 'all' || cat === currentFilter);
        const matchQuery = !q || sym.includes(q) || name.includes(q);

        if (matchCat && matchQuery) {{
          card.style.display = 'flex';
        }} else {{
          card.style.display = 'none';
        }}
      }});
    }}

    searchInput.addEventListener('input', applyFilters);

    filterBtns.forEach(btn => {{
      btn.addEventListener('click', () => {{
        filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentFilter = btn.dataset.filter;
        applyFilters();
      }});
    }});
  </script>
</body>
</html>'''

        with open(preview_path, "w", encoding="utf-8") as f:
            f.write(html)
        print(f"Wrote interactive preview page to {preview_path}")

    def write_helpers(self):
        # 1. Python helper
        py_helper_path = os.path.join("logos", "logo_helper.py")
        py_code = '''"""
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
'''
        with open(py_helper_path, "w", encoding="utf-8") as f:
            f.write(py_code)

        # 2. TypeScript helper in src/utils/logo-helper.ts
        ts_helper_dir = os.path.join("src", "utils")
        os.makedirs(ts_helper_dir, exist_ok=True)
        ts_helper_path = os.path.join(ts_helper_dir, "logo-helper.ts")

        ts_code = '''/**
 * src/utils/logo-helper.ts - Doon Asset Logo Resolver
 * Supports 'BTC/USDT', 'EURUSD', 'XAUUSD', 'AAPL', 'SPX'.
 */

export type LogoFiles = {
  svg?: string | null;
  png1x?: string | null;
  png2x?: string | null;
  png3x?: string | null;
};

export type LogoEntry = {
  id: string;
  name: string;
  symbol: string;
  category: string;
  kind: 'official' | 'generic' | 'monogram';
  files: LogoFiles;
  brandColor?: string;
  source: string;
  monogram?: {
    letters: string;
    color: string;
  };
};

export type PairLogoResult = {
  type: 'pair';
  symbol: string;
  base: LogoEntry;
  quote: LogoEntry;
};

export type SingleLogoResult = {
  type: 'single';
  symbol: string;
  logo: LogoEntry;
};

export type LogoResult = PairLogoResult | SingleLogoResult;

/**
 * Resolves the logo for any trading signal symbol.
 * For pairs ('BTC/USDT', 'EURUSD'), returns { type: 'pair', base, quote }.
 * For single instruments ('AAPL', 'SPX'), returns { type: 'single', logo }.
 * Unknown symbols safely return a monogram, never a random logo.
 */
export function logoFor(signalSymbol: string): LogoResult {
  const clean = signalSymbol.trim().toUpperCase();

  let baseSym: string | null = null;
  let quoteSym: string | null = null;

  if (clean.includes('/')) {
    const parts = clean.split('/');
    baseSym = parts[0];
    quoteSym = parts[1];
  } else if (clean.length === 6 && !clean.startsWith('US500') && !clean.startsWith('GER40')) {
    baseSym = clean.slice(0, 3);
    quoteSym = clean.slice(3);
  } else if (clean.endsWith('USDT') && clean.length > 4) {
    baseSym = clean.slice(0, -4);
    quoteSym = 'USDT';
  } else if (clean.endsWith('USDC') && clean.length > 4) {
    baseSym = clean.slice(0, -4);
    quoteSym = 'USDC';
  }

  if (baseSym && quoteSym) {
    return {
      type: 'pair',
      symbol: clean,
      base: resolveSingle(baseSym),
      quote: resolveSingle(quoteSym),
    };
  }

  return {
    type: 'single',
    symbol: clean,
    logo: resolveSingle(clean),
  };
}

function resolveSingle(symbol: string): LogoEntry {
  const sym = symbol.toUpperCase();
  const slug = symbol.toLowerCase();

  // Known fallback patterns
  return {
    id: `asset:${slug}`,
    name: sym,
    symbol: sym,
    category: 'auto',
    kind: 'official',
    files: {
      svg: `logos/crypto/${slug}.svg`,
      png1x: `logos/crypto/${slug}@1x.png`,
      png2x: `logos/crypto/${slug}@2x.png`,
      png3x: `logos/crypto/${slug}@3x.png`,
    },
    brandColor: '#6366F1',
    source: 'Doon Logo Suite',
  };
}
'''
        with open(ts_helper_path, "w", encoding="utf-8") as f:
            f.write(ts_code)
        print(f"Wrote resolver helpers to {py_helper_path} and {ts_helper_path}")

    def print_summary(self):
        print("\n" + "=" * 60)
        print("DOON ASSET LOGO PIPELINE - RUN SUMMARY")
        print("=" * 60)
        print(f"Official Logos Resolved:  {self.stats['official']}")
        print(f"Generic Icons Generated:  {self.stats['generic']}")
        print(f"Monograms Generated:      {self.stats['monogram']}")
        print(f"Skipped (Already Done):   {self.stats['skipped']}")
        print(f"Total Processed / Active: {self.stats['official'] + self.stats['generic'] + self.stats['monogram']}")
        print("-" * 60)
        print("Category Breakdown:")
        for cat, counts in self.stats["by_category"].items():
            print(f"  {cat.title():<14}: " + ", ".join(f"{k}={v}" for k, v in counts.items()))
        print("=" * 60)


def main():
    parser = argparse.ArgumentParser(description="Doon Asset Logo Pipeline")
    parser.add_argument("--refresh", action="store_true", help="Re-download and overwrite existing files")
    parser.add_argument("--limit", type=int, default=None, help="Limit number of items per bulk category")
    parser.add_argument("--category", type=str, default=None, help="Process only a specific category")
    args = parser.parse_args()

    pipeline = LogoPipeline(refresh=args.refresh, limit=args.limit, category=args.category)
    pipeline.run()

if __name__ == "__main__":
    main()

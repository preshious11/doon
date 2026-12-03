#!/usr/bin/env python3
"""
scripts/build_data.py
Builds the master instruments list (/data/instruments.json),
currency flags mapping (/data/currency_flags.json), and extra template (/data/extra.json).
"""

import json
import os
import re
import sys
import time
import urllib.request

USER_AGENT = "DoonAppLogoPipeline/1.0 (dev@doon.app; https://doon.app)"

def ensure_dirs():
    os.makedirs("data", exist_ok=True)
    os.makedirs("logos", exist_ok=True)

def build_currency_flags():
    """
    Builds /data/currency_flags.json.
    Includes hand-maintained exceptions for regional currencies (XAF, XOF, XCD, XPF)
    and precious metal commodity mappings (XAU, XAG, XPT, XPD),
    plus mapping for all active ISO 4217 currencies.
    """
    path = os.path.join("data", "currency_flags.json")
    print("Building /data/currency_flags.json...")

    flags_data = {
        "_comment": "Hand-maintained ISO 4217 currency to country/region flag mapping and commodity metal redirects for Doon.",
        "regional_exceptions": {
            "XAF": {
                "flag": "cm",
                "name": "Central African CFA Franc",
                "region": "CEMAC",
                "note": "CEMAC regional currency, represented by Cameroon/CEMAC flag"
            },
            "XOF": {
                "flag": "sn",
                "name": "West African CFA Franc",
                "region": "UEMOA",
                "note": "UEMOA regional currency, represented by Senegal/UEMOA flag"
            },
            "XCD": {
                "flag": "ag",
                "name": "East Caribbean Dollar",
                "region": "OECS",
                "note": "OECS regional currency, represented by Antigua and Barbuda flag"
            },
            "XPF": {
                "flag": "pf",
                "name": "CFP Franc",
                "region": "French Pacific",
                "note": "French Polynesia/New Caledonia CFP franc"
            }
        },
        "commodity_metals": {
            "XAU": {
                "commodity": "gold",
                "name": "Gold (Troy Ounce)",
                "note": "Mapped to commodity gold icon"
            },
            "XAG": {
                "commodity": "silver",
                "name": "Silver (Troy Ounce)",
                "note": "Mapped to commodity silver icon"
            },
            "XPT": {
                "commodity": "platinum",
                "name": "Platinum (Troy Ounce)",
                "note": "Mapped to commodity platinum icon"
            },
            "XPD": {
                "commodity": "palladium",
                "name": "Palladium (Troy Ounce)",
                "note": "Mapped to commodity palladium icon"
            }
        },
        "currencies": {
            "USD": {"flag": "us", "name": "United States Dollar", "country": "United States"},
            "EUR": {"flag": "eu", "name": "Euro", "country": "European Union"},
            "JPY": {"flag": "jp", "name": "Japanese Yen", "country": "Japan"},
            "GBP": {"flag": "gb", "name": "British Pound Sterling", "country": "United Kingdom"},
            "AUD": {"flag": "au", "name": "Australian Dollar", "country": "Australia"},
            "CAD": {"flag": "ca", "name": "Canadian Dollar", "country": "Canada"},
            "CHF": {"flag": "ch", "name": "Swiss Franc", "country": "Switzerland"},
            "CNY": {"flag": "cn", "name": "Chinese Yuan", "country": "China"},
            "HKD": {"flag": "hk", "name": "Hong Kong Dollar", "country": "Hong Kong"},
            "NZD": {"flag": "nz", "name": "New Zealand Dollar", "country": "New Zealand"},
            "SEK": {"flag": "se", "name": "Swedish Krona", "country": "Sweden"},
            "KRW": {"flag": "kr", "name": "South Korean Won", "country": "South Korea"},
            "SGD": {"flag": "sg", "name": "Singapore Dollar", "country": "Singapore"},
            "NOK": {"flag": "no", "name": "Norwegian Krone", "country": "Norway"},
            "MXN": {"flag": "mx", "name": "Mexican Peso", "country": "Mexico"},
            "INR": {"flag": "in", "name": "Indian Rupee", "country": "India"},
            "RUB": {"flag": "ru", "name": "Russian Ruble", "country": "Russia"},
            "ZAR": {"flag": "za", "name": "South African Rand", "country": "South Africa"},
            "TRY": {"flag": "tr", "name": "Turkish Lira", "country": "Turkey"},
            "BRL": {"flag": "br", "name": "Brazilian Real", "country": "Brazil"},
            "TWD": {"flag": "tw", "name": "New Taiwan Dollar", "country": "Taiwan"},
            "DKK": {"flag": "dk", "name": "Danish Krone", "country": "Denmark"},
            "PLN": {"flag": "pl", "name": "Polish Zloty", "country": "Poland"},
            "THB": {"flag": "th", "name": "Thai Baht", "country": "Thailand"},
            "IDR": {"flag": "id", "name": "Indonesian Rupiah", "country": "Indonesia"},
            "HUF": {"flag": "hu", "name": "Hungarian Forint", "country": "Hungary"},
            "CZK": {"flag": "cz", "name": "Czech Koruna", "country": "Czech Republic"},
            "ILS": {"flag": "il", "name": "Israeli New Shekel", "country": "Israel"},
            "CLP": {"flag": "cl", "name": "Chilean Peso", "country": "Chile"},
            "PHP": {"flag": "ph", "name": "Philippine Peso", "country": "Philippines"},
            "AED": {"flag": "ae", "name": "United Arab Emirates Dirham", "country": "United Arab Emirates"},
            "COP": {"flag": "co", "name": "Colombian Peso", "country": "Colombia"},
            "SAR": {"flag": "sa", "name": "Saudi Riyal", "country": "Saudi Arabia"},
            "MYR": {"flag": "my", "name": "Malaysian Ringgit", "country": "Malaysia"},
            "RON": {"flag": "ro", "name": "Romanian Leu", "country": "Romania"},
            "ARS": {"flag": "ar", "name": "Argentine Peso", "country": "Argentina"},
            "VND": {"flag": "vn", "name": "Vietnamese Dong", "country": "Vietnam"},
            "KZT": {"flag": "kz", "name": "Kazakhstani Tenge", "country": "Kazakhstan"},
            "EGP": {"flag": "eg", "name": "Egyptian Pound", "country": "Egypt"},
            "NGN": {"flag": "ng", "name": "Nigerian Naira", "country": "Nigeria"},
            "PKR": {"flag": "pk", "name": "Pakistani Rupee", "country": "Pakistan"},
            "KES": {"flag": "ke", "name": "Kenyan Shilling", "country": "Kenya"},
            "UAH": {"flag": "ua", "name": "Ukrainian Hryvnia", "country": "Ukraine"},
            "PEN": {"flag": "pe", "name": "Peruvian Sol", "country": "Peru"},
            "BHD": {"flag": "bh", "name": "Bahraini Dinar", "country": "Bahrain"},
            "OMR": {"flag": "om", "name": "Omani Rial", "country": "Oman"},
            "QAR": {"flag": "qa", "name": "Qatari Riyal", "country": "Qatar"},
            "KWD": {"flag": "kw", "name": "Kuwaiti Dinar", "country": "Kuwait"},
            "BGN": {"flag": "bg", "name": "Bulgarian Lev", "country": "Bulgaria"},
            "ISK": {"flag": "is", "name": "Icelandic Krona", "country": "Iceland"},
            "JOD": {"flag": "jo", "name": "Jordanian Dinar", "country": "Jordan"},
            "MAD": {"flag": "ma", "name": "Moroccan Dirham", "country": "Morocco"},
            "DZD": {"flag": "dz", "name": "Algerian Dinar", "country": "Algeria"},
            "TND": {"flag": "tn", "name": "Tunisian Dinar", "country": "Tunisia"},
            "IQD": {"flag": "iq", "name": "Iraqi Dinar", "country": "Iraq"},
            "CRC": {"flag": "cr", "name": "Costa Rican Colon", "country": "Costa Rica"},
            "DOP": {"flag": "do", "name": "Dominican Peso", "country": "Dominican Republic"},
            "UYU": {"flag": "uy", "name": "Uruguayan Peso", "country": "Uruguay"},
            "GHS": {"flag": "gh", "name": "Ghanaian Cedi", "country": "Ghana"},
            "BOB": {"flag": "bo", "name": "Bolivian Boliviano", "country": "Bolivia"},
            "PYG": {"flag": "py", "name": "Paraguayan Guarani", "country": "Paraguay"},
            "UZS": {"flag": "uz", "name": "Uzbekistani Som", "country": "Uzbekistan"},
            "GEL": {"flag": "ge", "name": "Georgian Lari", "country": "Georgia"},
            "AMD": {"flag": "am", "name": "Armenian Dram", "country": "Armenia"},
            "AZN": {"flag": "az", "name": "Azerbaijani Manat", "country": "Azerbaijan"},
            "LKR": {"flag": "lk", "name": "Sri Lankan Rupee", "country": "Sri Lanka"},
            "BDT": {"flag": "bd", "name": "Bangladeshi Taka", "country": "Bangladesh"},
            "ALL": {"flag": "al", "name": "Albanian Lek", "country": "Albania"},
            "BAM": {"flag": "ba", "name": "Bosnia and Herzegovina Convertible Mark", "country": "Bosnia and Herzegovina"},
            "MKD": {"flag": "mk", "name": "Macedonian Denar", "country": "North Macedonia"},
            "RSD": {"flag": "rs", "name": "Serbian Dinar", "country": "Serbia"},
            "BND": {"flag": "bn", "name": "Brunei Dollar", "country": "Brunei"},
            "KHR": {"flag": "kh", "name": "Cambodian Riel", "country": "Cambodia"},
            "LAK": {"flag": "la", "name": "Lao Kip", "country": "Laos"},
            "MNT": {"flag": "mn", "name": "Mongolian Tugrik", "country": "Mongolia"},
            "NPR": {"flag": "np", "name": "Nepalese Rupee", "country": "Nepal"},
            "MMK": {"flag": "mm", "name": "Myanmar Kyat", "country": "Myanmar"},
            "BBD": {"flag": "bb", "name": "Barbadian Dollar", "country": "Barbados"},
            "BSD": {"flag": "bs", "name": "Bahamian Dollar", "country": "Bahamas"},
            "BZD": {"flag": "bz", "name": "Belize Dollar", "country": "Belize"},
            "JMD": {"flag": "jm", "name": "Jamaican Dollar", "country": "Jamaica"},
            "TTD": {"flag": "tt", "name": "Trinidad and Tobago Dollar", "country": "Trinidad and Tobago"},
            "GYD": {"flag": "gy", "name": "Guyana Dollar", "country": "Guyana"},
            "SRD": {"flag": "sr", "name": "Surinamese Dollar", "country": "Suriname"},
            "FJD": {"flag": "fj", "name": "Fijian Dollar", "country": "Fiji"},
            "PGK": {"flag": "pg", "name": "Papua New Guinean Kina", "country": "Papua New Guinea"},
            "WST": {"flag": "ws", "name": "Samoan Tala", "country": "Samoa"},
            "VUV": {"flag": "vu", "name": "Vanuatu Vatu", "country": "Vanuatu"},
            "SBD": {"flag": "sb", "name": "Solomon Islands Dollar", "country": "Solomon Islands"},
            "TOP": {"flag": "to", "name": "Tongan Pa'anga", "country": "Tonga"},
            "BWP": {"flag": "bw", "name": "Botswana Pula", "country": "Botswana"},
            "MUR": {"flag": "mu", "name": "Mauritian Rupee", "country": "Mauritius"},
            "NAD": {"flag": "na", "name": "Namibian Dollar", "country": "Namibia"},
            "SZL": {"flag": "sz", "name": "Swazi Lilangeni", "country": "Eswatini"},
            "LSL": {"flag": "ls", "name": "Lesotho Loti", "country": "Lesotho"},
            "MZN": {"flag": "mz", "name": "Mozambican Metical", "country": "Mozambique"},
            "AOA": {"flag": "ao", "name": "Angolan Kwanza", "country": "Angola"},
            "ZMW": {"flag": "zm", "name": "Zambian Kwacha", "country": "Zambia"},
            "MWK": {"flag": "mw", "name": "Malawian Kwacha", "country": "Malawi"},
            "RWF": {"flag": "rw", "name": "Rwandan Franc", "country": "Rwanda"},
            "BIF": {"flag": "bi", "name": "Burundian Franc", "country": "Burundi"},
            "TZS": {"flag": "tz", "name": "Tanzanian Shilling", "country": "Tanzania"},
            "UGX": {"flag": "ug", "name": "Ugandan Shilling", "country": "Uganda"},
            "ETB": {"flag": "et", "name": "Ethiopian Birr", "country": "Ethiopia"},
            "DJF": {"flag": "dj", "name": "Djiboutian Franc", "country": "Djibouti"},
            "SOS": {"flag": "so", "name": "Somali Shilling", "country": "Somalia"},
            "ERN": {"flag": "er", "name": "Eritrean Nakfa", "country": "Eritrea"},
            "SDN": {"flag": "sd", "name": "Sudanese Pound", "country": "Sudan"},
            "SSP": {"flag": "ss", "name": "South Sudanese Pound", "country": "South Sudan"},
            "CDF": {"flag": "cd", "name": "Congolese Franc", "country": "Democratic Republic of the Congo"},
            "GMD": {"flag": "gm", "name": "Gambian Dalasi", "country": "Gambia"},
            "GNF": {"flag": "gn", "name": "Guinean Franc", "country": "Guinea"},
            "SLL": {"flag": "sl", "name": "Sierra Leonean Leone", "country": "Sierra Leone"},
            "LRD": {"flag": "lr", "name": "Liberian Dollar", "country": "Liberia"},
            "CVE": {"flag": "cv", "name": "Cape Verdean Escudo", "country": "Cape Verde"},
            "STN": {"flag": "st", "name": "Sao Tome and Principe Dobra", "country": "Sao Tome and Principe"},
            "MGA": {"flag": "mg", "name": "Malagasy Ariary", "country": "Madagascar"},
            "SCR": {"flag": "sc", "name": "Seychellois Rupee", "country": "Seychelles"},
            "KMF": {"flag": "km", "name": "Comorian Franc", "country": "Comoros"},
            "MRU": {"flag": "mr", "name": "Mauritanian Ouguiya", "country": "Mauritania"},
            "LYD": {"flag": "ly", "name": "Libyan Dinar", "country": "Libya"},
            "SYP": {"flag": "sy", "name": "Syrian Pound", "country": "Syria"},
            "LBP": {"flag": "lb", "name": "Lebanese Pound", "country": "Lebanon"},
            "YER": {"flag": "ye", "name": "Yemeni Rial", "country": "Yemen"},
            "AFN": {"flag": "af", "name": "Afghan Afghani", "country": "Afghanistan"},
            "TJS": {"flag": "tj", "name": "Tajikistani Somoni", "country": "Tajikistan"},
            "TMT": {"flag": "tm", "name": "Turkmenistan Manat", "country": "Turkmenistan"},
            "KGS": {"flag": "kg", "name": "Kyrgyzstani Som", "country": "Kyrgyzstan"},
            "MDL": {"flag": "md", "name": "Moldovan Leu", "country": "Moldova"},
            "BYN": {"flag": "by", "name": "Belarusian Ruble", "country": "Belarus"},
            "ANG": {"flag": "cw", "name": "Netherlands Antillean Guilder", "country": "Curacao"},
            "AWG": {"flag": "aw", "name": "Aruban Florin", "country": "Aruba"},
            "KYD": {"flag": "ky", "name": "Cayman Islands Dollar", "country": "Cayman Islands"},
            "BMD": {"flag": "bm", "name": "Bermudian Dollar", "country": "Bermuda"},
            "GIP": {"flag": "gi", "name": "Gibraltar Pound", "country": "Gibraltar"},
            "FKP": {"flag": "fk", "name": "Falkland Islands Pound", "country": "Falkland Islands"},
            "SHP": {"flag": "sh", "name": "Saint Helena Pound", "country": "Saint Helena"}
        }
    }

    with open(path, "w", encoding="utf-8") as f:
        json.dump(flags_data, f, indent=2)
    print(f"Saved {path} with {len(flags_data['currencies'])} currencies and regional/metal mappings.")
    return flags_data

def build_extra_template():
    """Builds an empty template /data/extra.json."""
    path = os.path.join("data", "extra.json")
    if not os.path.exists(path):
        with open(path, "w", encoding="utf-8") as f:
            json.dump([], f, indent=2)
        print(f"Created empty template {path}")
    else:
        print(f"{path} already exists; preserving user entries.")

def fetch_coingecko_crypto():
    """Fetches top 500 coins and stablecoins from CoinGecko API (free tier)."""
    print("Fetching top crypto coins from CoinGecko free tier...")
    headers = {"User-Agent": USER_AGENT}
    crypto_list = []
    seen_ids = set()

    # Top 500 market cap
    for page in [1, 2]:
        url = f"https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page={page}"
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=15) as res:
                coins = json.loads(res.read().decode("utf-8"))
                for c in coins:
                    cid = c["id"]
                    if cid not in seen_ids:
                        seen_ids.add(cid)
                        crypto_list.append({
                            "id": f"crypto:{c['symbol'].lower()}",
                            "coingecko_id": cid,
                            "symbol": c["symbol"].upper(),
                            "slug": c["symbol"].lower(),
                            "name": c["name"],
                            "category": "crypto",
                            "market_cap_rank": c.get("market_cap_rank"),
                            "image_url": c.get("image"),
                            "is_stablecoin": False
                        })
            print(f"CoinGecko page {page} fetched ({len(coins)} coins).")
            time.sleep(2)
        except Exception as e:
            print(f"Warning fetching CoinGecko page {page}: {e}")

    # Fetch top stablecoins
    try:
        url = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=stablecoins&per_page=100&page=1"
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=15) as res:
            stables = json.loads(res.read().decode("utf-8"))
            for s in stables:
                cid = s["id"]
                if cid not in seen_ids:
                    seen_ids.add(cid)
                    crypto_list.append({
                        "id": f"crypto:{s['symbol'].lower()}",
                        "coingecko_id": cid,
                        "symbol": s["symbol"].upper(),
                        "slug": s["symbol"].lower(),
                        "name": s["name"],
                        "category": "crypto",
                        "market_cap_rank": s.get("market_cap_rank"),
                        "image_url": s.get("image"),
                        "is_stablecoin": True
                    })
                else:
                    # mark existing as stablecoin
                    for item in crypto_list:
                        if item["coingecko_id"] == cid:
                            item["is_stablecoin"] = True
        print(f"CoinGecko stablecoins fetched ({len(stables)} items).")
    except Exception as e:
        print(f"Warning fetching CoinGecko stablecoins: {e}")

    # Ensure must-have spot coins and stablecoins exist
    key_symbols = ["BTC", "ETH", "USDT", "BNB", "SOL", "XRP", "USDC", "ADA", "AVAX", "DOGE", "TRX", "LINK", "DOT", "MATIC", "POL", "DAI", "FDUSD", "USDE", "LTC", "BCH", "UNI", "NEAR", "APT", "SUI", "PEPE", "SHIB", "XLM", "ICP", "ETC", "KAS", "FET", "RENDER", "TAO", "AAVE", "MKR", "ARB", "OP", "INJ", "TIA", "SEI", "RUNE", "FIL", "ATOM", "ALGO", "HBAR", "VET", "FTM", "GRT", "STX", "THETA"]
    symbol_set = {c["symbol"] for c in crypto_list}
    for sym in key_symbols:
        if sym not in symbol_set:
            crypto_list.append({
                "id": f"crypto:{sym.lower()}",
                "coingecko_id": sym.lower(),
                "symbol": sym,
                "slug": sym.lower(),
                "name": sym,
                "category": "crypto",
                "image_url": None,
                "is_stablecoin": sym in ["USDT", "USDC", "DAI", "FDUSD", "USDE"]
            })

    print(f"Total crypto items gathered: {len(crypto_list)}")
    return crypto_list

def fetch_sp500_nasdaq_dow():
    """Fetches S&P 500, Nasdaq 100, and Dow 30 constituents."""
    print("Gathering S&P 500, Nasdaq 100, and Dow 30 constituents...")
    stocks = {}

    # 1. S&P 500 from Wikipedia API
    try:
        url = "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_S%26P_500_companies&prop=wikitext&format=json"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=12) as res:
            wikitext = json.loads(res.read().decode("utf-8"))["parse"]["wikitext"]["*"]
            matches = re.findall(r"\{\{(?:NyseSymbol|NasdaqSymbol|CboeSymbol)\|([A-Za-z0-9\.\-]+)\}\}\s*\|\|\s*\[\[([^\]\|]+)(?:\|([^\]]+))?\]\]", wikitext)
            for sym, link_name, display_name in matches:
                ticker = sym.strip().upper().replace(".", "-")
                name = (display_name or link_name).strip()
                stocks[ticker] = {
                    "id": f"stock:{ticker.lower()}",
                    "symbol": ticker,
                    "slug": ticker.lower(),
                    "name": name,
                    "category": "stocks",
                    "indices": ["SP500"]
                }
            print(f"Parsed {len(matches)} stocks from S&P 500.")
    except Exception as e:
        print(f"Warning parsing S&P 500: {e}")

    # Dow 30 constituents
    dow30 = [
        ("AAPL", "Apple Inc."), ("AMGN", "Amgen"), ("AMZN", "Amazon"), ("AXP", "American Express"),
        ("BA", "Boeing"), ("CAT", "Caterpillar Inc."), ("CRM", "Salesforce"), ("CSCO", "Cisco Systems"),
        ("CVX", "Chevron Corporation"), ("DIS", "Walt Disney Company"), ("GS", "Goldman Sachs"),
        ("HD", "Home Depot"), ("HON", "Honeywell"), ("IBM", "IBM"), ("JNJ", "Johnson & Johnson"),
        ("JPM", "JPMorgan Chase"), ("KO", "Coca-Cola Company"), ("MCD", "McDonald's"),
        ("MMM", "3M"), ("MRK", "Merck & Co."), ("MSFT", "Microsoft"), ("NKE", "Nike, Inc."),
        ("NVDA", "Nvidia"), ("PG", "Procter & Gamble"), ("SHW", "Sherwin-Williams"),
        ("TRV", "The Travelers Companies"), ("UNH", "UnitedHealth Group"), ("V", "Visa Inc."),
        ("VZ", "Verizon Communications"), ("WMT", "Walmart")
    ]
    for sym, name in dow30:
        if sym in stocks:
            stocks[sym]["indices"].append("DOW30")
        else:
            stocks[sym] = {
                "id": f"stock:{sym.lower()}",
                "symbol": sym,
                "slug": sym.lower(),
                "name": name,
                "category": "stocks",
                "indices": ["DOW30"]
            }

    # Nasdaq-100 notable non-overlaps
    nasdaq_extras = [
        ("ASML", "ASML Holding"), ("PDD", "PDD Holdings"), ("ARM", "Arm Holdings"),
        ("TEAM", "Atlassian"), ("MRNA", "Moderna"), ("MELI", "MercadoLibre"),
        ("DXCM", "DexCom"), ("CRWD", "CrowdStrike"), ("WDAY", "Workday"),
        ("SNPS", "Synopsys"), ("CDNS", "Cadence Design Systems"), ("PANW", "Palo Alto Networks"),
        ("FTNT", "Fortinet"), ("ZS", "Zscaler"), ("ABNB", "Airbnb"),
        ("DDOG", "Datadog"), ("MDB", "MongoDB"), ("PLTR", "Palantir Technologies"),
        ("COIN", "Coinbase Global"), ("UBER", "Uber Technologies")
    ]
    for sym, name in nasdaq_extras:
        if sym in stocks:
            stocks[sym]["indices"].append("NASDAQ100")
        else:
            stocks[sym] = {
                "id": f"stock:{sym.lower()}",
                "symbol": sym,
                "slug": sym.lower(),
                "name": name,
                "category": "stocks",
                "indices": ["NASDAQ100"]
            }

    print(f"Total unique stocks compiled: {len(stocks)}")
    return list(stocks.values())

def get_indices():
    """Returns the 12 core benchmark indices."""
    return [
        {"id": "index:spx", "symbol": "SPX", "slug": "spx", "name": "S&P 500", "country": "US", "flag": "us", "category": "indices"},
        {"id": "index:ndx", "symbol": "NDX", "slug": "ndx", "name": "Nasdaq 100", "country": "US", "flag": "us", "category": "indices"},
        {"id": "index:dji", "symbol": "DJI", "slug": "dji", "name": "Dow Jones Industrial Average", "country": "US", "flag": "us", "category": "indices"},
        {"id": "index:rut", "symbol": "RUT", "slug": "rut", "name": "Russell 2000", "country": "US", "flag": "us", "category": "indices"},
        {"id": "index:vix", "symbol": "VIX", "slug": "vix", "name": "CBOE Volatility Index", "country": "US", "flag": "us", "category": "indices"},
        {"id": "index:ftse", "symbol": "FTSE", "slug": "ftse", "name": "FTSE 100", "country": "GB", "flag": "gb", "category": "indices"},
        {"id": "index:dax", "symbol": "DAX", "slug": "dax", "name": "DAX 40", "country": "DE", "flag": "de", "category": "indices"},
        {"id": "index:cac", "symbol": "CAC", "slug": "cac", "name": "CAC 40", "country": "FR", "flag": "fr", "category": "indices"},
        {"id": "index:n225", "symbol": "N225", "slug": "n225", "name": "Nikkei 225", "country": "JP", "flag": "jp", "category": "indices"},
        {"id": "index:hsi", "symbol": "HSI", "slug": "hsi", "name": "Hang Seng Index", "country": "HK", "flag": "hk", "category": "indices"},
        {"id": "index:asx", "symbol": "ASX", "slug": "asx", "name": "S&P/ASX 200", "country": "AU", "flag": "au", "category": "indices"},
        {"id": "index:nifty", "symbol": "NIFTY", "slug": "nifty", "name": "Nifty 50", "country": "IN", "flag": "in", "category": "indices"}
    ]

def get_commodities():
    """Returns the 12 core commodities."""
    return [
        {"id": "commodity:gold", "symbol": "XAU", "slug": "gold", "name": "Gold", "category": "commodities"},
        {"id": "commodity:silver", "symbol": "XAG", "slug": "silver", "name": "Silver", "category": "commodities"},
        {"id": "commodity:platinum", "symbol": "XPT", "slug": "platinum", "name": "Platinum", "category": "commodities"},
        {"id": "commodity:palladium", "symbol": "XPD", "slug": "palladium", "name": "Palladium", "category": "commodities"},
        {"id": "commodity:oil_wti", "symbol": "WTI", "slug": "oil_wti", "name": "Crude Oil (WTI)", "category": "commodities"},
        {"id": "commodity:oil_brent", "symbol": "BRENT", "slug": "oil_brent", "name": "Crude Oil (Brent)", "category": "commodities"},
        {"id": "commodity:natgas", "symbol": "NG", "slug": "natgas", "name": "Natural Gas", "category": "commodities"},
        {"id": "commodity:copper", "symbol": "COPPER", "slug": "copper", "name": "Copper", "category": "commodities"},
        {"id": "commodity:wheat", "symbol": "WHEAT", "slug": "wheat", "name": "Wheat", "category": "commodities"},
        {"id": "commodity:corn", "symbol": "CORN", "slug": "corn", "name": "Corn", "category": "commodities"},
        {"id": "commodity:coffee", "symbol": "COFFEE", "slug": "coffee", "name": "Coffee", "category": "commodities"},
        {"id": "commodity:sugar", "symbol": "SUGAR", "slug": "sugar", "name": "Sugar", "category": "commodities"}
    ]

def get_platforms():
    """Returns the 34 trading platforms and exchanges."""
    return [
        {"id": "platform:binance", "name": "Binance", "slug": "binance", "category": "platforms"},
        {"id": "platform:bybit", "name": "Bybit", "slug": "bybit", "category": "platforms"},
        {"id": "platform:gate", "name": "Gate", "slug": "gate", "category": "platforms"},
        {"id": "platform:okx", "name": "OKX", "slug": "okx", "category": "platforms"},
        {"id": "platform:coinbase", "name": "Coinbase", "slug": "coinbase", "category": "platforms"},
        {"id": "platform:kraken", "name": "Kraken", "slug": "kraken", "category": "platforms"},
        {"id": "platform:kucoin", "name": "KuCoin", "slug": "kucoin", "category": "platforms"},
        {"id": "platform:bitget", "name": "Bitget", "slug": "bitget", "category": "platforms"},
        {"id": "platform:mexc", "name": "MEXC", "slug": "mexc", "category": "platforms"},
        {"id": "platform:htx", "name": "HTX", "slug": "htx", "category": "platforms"},
        {"id": "platform:bitfinex", "name": "Bitfinex", "slug": "bitfinex", "category": "platforms"},
        {"id": "platform:bitstamp", "name": "Bitstamp", "slug": "bitstamp", "category": "platforms"},
        {"id": "platform:gemini", "name": "Gemini", "slug": "gemini", "category": "platforms"},
        {"id": "platform:cryptocom", "name": "Crypto.com", "slug": "cryptocom", "category": "platforms"},
        {"id": "platform:metatrader4", "name": "MetaTrader 4", "slug": "metatrader4", "category": "platforms"},
        {"id": "platform:metatrader5", "name": "MetaTrader 5", "slug": "metatrader5", "category": "platforms"},
        {"id": "platform:tradingview", "name": "TradingView", "slug": "tradingview", "category": "platforms"},
        {"id": "platform:ctrader", "name": "cTrader", "slug": "ctrader", "category": "platforms"},
        {"id": "platform:interactivebrokers", "name": "Interactive Brokers", "slug": "interactivebrokers", "category": "platforms"},
        {"id": "platform:etoro", "name": "eToro", "slug": "etoro", "category": "platforms"},
        {"id": "platform:robinhood", "name": "Robinhood", "slug": "robinhood", "category": "platforms"},
        {"id": "platform:plus500", "name": "Plus500", "slug": "plus500", "category": "platforms"},
        {"id": "platform:ig", "name": "IG", "slug": "ig", "category": "platforms"},
        {"id": "platform:oanda", "name": "OANDA", "slug": "oanda", "category": "platforms"},
        {"id": "platform:xm", "name": "XM", "slug": "xm", "category": "platforms"},
        {"id": "platform:exness", "name": "Exness", "slug": "exness", "category": "platforms"},
        {"id": "platform:fxcm", "name": "FXCM", "slug": "fxcm", "category": "platforms"},
        {"id": "platform:pepperstone", "name": "Pepperstone", "slug": "pepperstone", "category": "platforms"},
        {"id": "platform:deriv", "name": "Deriv", "slug": "deriv", "category": "platforms"},
        {"id": "platform:capitalcom", "name": "Capital.com", "slug": "capitalcom", "category": "platforms"},
        {"id": "platform:trading212", "name": "Trading 212", "slug": "trading212", "category": "platforms"},
        {"id": "platform:webull", "name": "Webull", "slug": "webull", "category": "platforms"},
        {"id": "platform:fidelity", "name": "Fidelity", "slug": "fidelity", "category": "platforms"},
        {"id": "platform:charlesschwab", "name": "Charles Schwab", "slug": "charlesschwab", "category": "platforms"}
    ]

def get_brands():
    """Returns app brands."""
    return [
        {"id": "brand:apple", "name": "Apple", "slug": "apple", "symbol": "APPLE", "category": "brands"},
        {"id": "brand:google", "name": "Google", "slug": "google", "symbol": "GOOGLE", "category": "brands"}
    ]

def generate_forex_pairs():
    """Generates major, minor, and exotic forex pairs from currency list."""
    majors = [
        ("EUR", "USD", "Euro / US Dollar"),
        ("USD", "JPY", "US Dollar / Japanese Yen"),
        ("GBP", "USD", "British Pound / US Dollar"),
        ("USD", "CHF", "US Dollar / Swiss Franc"),
        ("AUD", "USD", "Australian Dollar / US Dollar"),
        ("USD", "CAD", "US Dollar / Canadian Dollar"),
        ("NZD", "USD", "New Zealand Dollar / US Dollar")
    ]
    minors = [
        ("EUR", "GBP", "Euro / British Pound"),
        ("EUR", "AUD", "Euro / Australian Dollar"),
        ("EUR", "CAD", "Euro / Canadian Dollar"),
        ("EUR", "CHF", "Euro / Swiss Franc"),
        ("EUR", "JPY", "Euro / Japanese Yen"),
        ("EUR", "NZD", "Euro / New Zealand Dollar"),
        ("GBP", "JPY", "British Pound / Japanese Yen"),
        ("GBP", "CHF", "British Pound / Swiss Franc"),
        ("GBP", "AUD", "British Pound / Australian Dollar"),
        ("GBP", "CAD", "British Pound / Canadian Dollar"),
        ("GBP", "NZD", "British Pound / New Zealand Dollar"),
        ("AUD", "JPY", "Australian Dollar / Japanese Yen"),
        ("AUD", "CAD", "Australian Dollar / Canadian Dollar"),
        ("AUD", "CHF", "Australian Dollar / Swiss Franc"),
        ("AUD", "NZD", "Australian Dollar / New Zealand Dollar"),
        ("CAD", "JPY", "Canadian Dollar / Japanese Yen"),
        ("CAD", "CHF", "Canadian Dollar / Swiss Franc"),
        ("CHF", "JPY", "Swiss Franc / Japanese Yen"),
        ("NZD", "JPY", "New Zealand Dollar / Japanese Yen"),
        ("NZD", "CAD", "New Zealand Dollar / Canadian Dollar"),
        ("NZD", "CHF", "New Zealand Dollar / Swiss Franc")
    ]
    exotics = [
        ("USD", "ZAR", "US Dollar / South African Rand"),
        ("USD", "TRY", "US Dollar / Turkish Lira"),
        ("USD", "SEK", "US Dollar / Swedish Krona"),
        ("USD", "NOK", "US Dollar / Norwegian Krone"),
        ("USD", "MXN", "US Dollar / Mexican Peso"),
        ("USD", "SGD", "US Dollar / Singapore Dollar"),
        ("USD", "HKD", "US Dollar / Hong Kong Dollar"),
        ("USD", "PLN", "US Dollar / Polish Zloty"),
        ("USD", "KRW", "US Dollar / South Korean Won"),
        ("USD", "INR", "US Dollar / Indian Rupee"),
        ("EUR", "TRY", "Euro / Turkish Lira"),
        ("EUR", "SEK", "Euro / Swedish Krona"),
        ("EUR", "NOK", "Euro / Norwegian Krone"),
        ("EUR", "PLN", "Euro / Polish Zloty"),
        ("EUR", "ZAR", "Euro / South African Rand")
    ]

    pairs = []
    for b, q, n in majors:
        pairs.append({"id": f"forex:{b.lower()}{q.lower()}", "symbol": f"{b}{q}", "display": f"{b}/{q}", "name": n, "base": b, "quote": q, "tier": "major", "category": "forex", "composed": True})
    for b, q, n in minors:
        pairs.append({"id": f"forex:{b.lower()}{q.lower()}", "symbol": f"{b}{q}", "display": f"{b}/{q}", "name": n, "base": b, "quote": q, "tier": "minor", "category": "forex", "composed": True})
    for b, q, n in exotics:
        pairs.append({"id": f"forex:{b.lower()}{q.lower()}", "symbol": f"{b}{q}", "display": f"{b}/{q}", "name": n, "base": b, "quote": q, "tier": "exotic", "category": "forex", "composed": True})
    return pairs

def main():
    ensure_dirs()
    build_extra_template()
    currency_flags = build_currency_flags()

    # Read extra.json if user added any items
    extra_items = []
    extra_path = os.path.join("data", "extra.json")
    if os.path.exists(extra_path):
        try:
            with open(extra_path, "r", encoding="utf-8") as f:
                extra_items = json.load(f)
        except Exception as e:
            print(f"Warning reading extra.json: {e}")

    # Build currencies list
    currencies = []
    for code, info in currency_flags["currencies"].items():
        currencies.append({
            "id": f"currency:{code.lower()}",
            "symbol": code,
            "slug": code.lower(),
            "name": info["name"],
            "country": info["country"],
            "flag": info["flag"],
            "category": "currencies"
        })

    # Crypto
    crypto = fetch_coingecko_crypto()
    if not crypto:
        raise SystemExit("No crypto data could be fetched; keeping the existing instruments.json.")

    # Stocks
    stocks = fetch_sp500_nasdaq_dow()

    # Indices, Commodities, Platforms, Brands
    indices = get_indices()
    commodities = get_commodities()
    platforms = get_platforms()
    brands = get_brands()

    # Forex Pairs
    forex_pairs = generate_forex_pairs()

    # Append any extras
    for ext in extra_items:
        cat = ext.get("category", "stocks")
        if cat == "stocks":
            stocks.append(ext)
        elif cat == "indices":
            indices.append(ext)
        elif cat == "platforms":
            platforms.append(ext)

    master = {
        "_metadata": {
            "version": "1.0.0",
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "counts": {
                "crypto": len(crypto),
                "currencies": len(currencies),
                "forex_pairs": len(forex_pairs),
                "stocks": len(stocks),
                "indices": len(indices),
                "commodities": len(commodities),
                "platforms": len(platforms),
                "brands": len(brands),
                "total_instruments": len(crypto) + len(currencies) + len(stocks) + len(indices) + len(commodities) + len(platforms) + len(brands)
            }
        },
        "crypto": crypto,
        "currencies": currencies,
        "forex_pairs": forex_pairs,
        "stocks": stocks,
        "indices": indices,
        "commodities": commodities,
        "platforms": platforms,
        "brands": brands
    }

    out_path = os.path.join("data", "instruments.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(master, f, indent=2)

    print("\nMaster instruments list successfully built at " + out_path)
    print("Counts per category:")
    for k, v in master["_metadata"]["counts"].items():
        print(f"  {k}: {v}")

if __name__ == "__main__":
    main()

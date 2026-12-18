"""Історичні ціни: публічне API Binance (без ключів) або синтетичні дані для тестів."""
import csv
import json
import math
import os
import random
import time
import urllib.parse
import urllib.request

# Публічне дзеркало ринкових даних Binance: лише читання, ключ не потрібен.
BASE_URL = "https://data-api.binance.vision/api/v3/klines"
CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")

INTERVAL_MS = {"15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000}


def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "econom-trading-bot/0.1"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def fetch_klines(symbol="BTCUSDT", interval="1d", limit=1000):
    """Останні `limit` свічок. Повертає список dict: time, open, high, low, close, volume."""
    if interval not in INTERVAL_MS:
        raise ValueError(f"Інтервал має бути одним із {list(INTERVAL_MS)}")
    out = []
    end = None
    while len(out) < limit:
        params = {"symbol": symbol, "interval": interval, "limit": min(1000, limit - len(out))}
        if end is not None:
            params["endTime"] = end
        rows = _get_json(BASE_URL + "?" + urllib.parse.urlencode(params))
        if not rows:
            break
        batch = [
            {"time": int(r[0]), "open": float(r[1]), "high": float(r[2]),
             "low": float(r[3]), "close": float(r[4]), "volume": float(r[5])}
            for r in rows
        ]
        out = batch + out
        end = batch[0]["time"] - 1
        if len(rows) < params["limit"]:
            break
        time.sleep(0.2)
    return out[-limit:]


def load_klines(symbol="BTCUSDT", interval="1d", limit=1000, refresh=False):
    """Як fetch_klines, але з кешем у cache/*.csv."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, f"{symbol}_{interval}_{limit}.csv")
    if os.path.exists(path) and not refresh:
        with open(path) as f:
            return [{k: (int(v) if k == "time" else float(v)) for k, v in row.items()}
                    for row in csv.DictReader(f)]
    candles = fetch_klines(symbol, interval, limit)
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["time", "open", "high", "low", "close", "volume"])
        w.writeheader()
        w.writerows(candles)
    return candles


def synthetic_klines(n=1000, start_price=50_000.0, drift=0.0, vol=0.035, seed=42):
    """Випадкове блукання (геометричний броунівський рух) для офлайн-перевірки коду.
    Це НЕ реальний ринок: результати на ньому нічого не кажуть про прибутковість."""
    rng = random.Random(seed)
    price = start_price
    t0 = 1_600_000_000_000
    out = []
    for i in range(n):
        o = price
        price *= math.exp(drift - vol * vol / 2 + vol * rng.gauss(0, 1))
        c = price
        hi = max(o, c) * (1 + abs(rng.gauss(0, vol / 3)))
        lo = min(o, c) * (1 - abs(rng.gauss(0, vol / 3)))
        out.append({"time": t0 + i * 86_400_000, "open": o, "high": hi, "low": lo,
                    "close": c, "volume": 0.0})
    return out

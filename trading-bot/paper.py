"""Paper trading: стратегія працює на живих цінах, але гроші віртуальні.
Стан зберігається в paper_state.json, тож скрипт можна запускати за розкладом (cron)."""
import json
import os
import time
from datetime import datetime, timezone

import data
from backtest import Account

STATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "paper_state.json")


def _load(start_cash):
    if os.path.exists(STATE):
        with open(STATE) as f:
            return json.load(f)
    return {"cash": start_cash, "coin": 0.0, "fees": 0.0, "last_candle": None, "trades": []}


def _save(s):
    with open(STATE, "w") as f:
        json.dump(s, f, indent=2, ensure_ascii=False)


def step(strategy, symbol, interval, start_cash=50.0, fee=0.001, min_order=5.0):
    s = _load(start_cash)
    candles = data.fetch_klines(symbol, interval, limit=max(200, strategy.warmup + 5))
    # Остання свічка ще не закрита: сигнал рахуємо тільки по закритих.
    now_ms = int(time.time() * 1000)
    closed = [c for c in candles if c["time"] + data.INTERVAL_MS[interval] <= now_ms]
    last = closed[-1]
    price = candles[-1]["close"]  # поточна ціна для "виконання"
    acc = Account(cash=s["cash"], coin=s["coin"], fees_paid=s["fees"])
    msg = "без змін"
    if s["last_candle"] != last["time"]:
        closes = [c["close"] for c in closed]
        tgt = strategy.target(closes, acc.exposure(price))
        tr = acc.rebalance(tgt, price, fee, min_order,
                           t=datetime.now(timezone.utc).isoformat(timespec="seconds"))
        if tr:
            s["trades"].append(tr)
            msg = f"{tr['side']} {tr['qty']:.6f} за {tr['price']:.2f} (≈{tr['value']:.2f} USDT)"
        s["last_candle"] = last["time"]
    s.update(cash=acc.cash, coin=acc.coin, fees=acc.fees_paid)
    _save(s)
    eq = acc.equity(price)
    print(f"[{datetime.now():%Y-%m-%d %H:%M}] {symbol} {price:.2f} | {msg} | "
          f"USDT {acc.cash:.2f}, монета {acc.coin:.6f}, разом {eq:.2f} "
          f"({(eq / start_cash - 1) * 100:+.2f}%)")


def loop(strategy, symbol, interval, every_sec=300, **kw):
    print("Paper trading. Гроші віртуальні. Ctrl+C щоб зупинити.")
    while True:
        try:
            step(strategy, symbol, interval, **kw)
        except Exception as e:  # мережа впала тощо: пробуємо знову пізніше
            print("Помилка:", e)
        time.sleep(every_sec)

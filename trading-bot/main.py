#!/usr/bin/env python3
"""Точка входу. Приклади:
  python3 main.py backtest --symbol BTCUSDT --interval 1d --days 1000
  python3 main.py backtest --synthetic
  python3 main.py paper --strategy sma --once
"""
import argparse

import backtest
import data
import paper
import strategies


def parse_params(items):
    out = {}
    for it in items or []:
        k, v = it.split("=", 1)
        out[k] = float(v) if "." in v else int(v)
    return out


def cmd_backtest(a):
    if a.synthetic:
        candles = data.synthetic_klines(a.candles, seed=a.seed)
        src = f"синтетичні дані (seed={a.seed}), НЕ реальний ринок"
    else:
        candles = data.load_klines(a.symbol, a.interval, a.candles, refresh=a.refresh)
        src = f"{a.symbol} {a.interval}, {len(candles)} свічок з Binance"
    print(f"Дані: {src}")
    print(f"Старт: {a.cash} USDT, комісія {a.fee * 100:.2f}% за угоду, мін. ордер {a.min_order} USDT\n")
    names = [a.strategy] if a.strategy != "all" else list(strategies.STRATEGIES)
    params = parse_params(a.param)
    print(f"{'стратегія':<10}{'фінал':>10}{'дохід':>10}{'просідання':>12}{'угод':>7}{'комісії':>10}")
    for n in names:
        st = strategies.make(n, **(params if a.strategy != "all" else {}))
        r = backtest.run(candles, st, a.cash, a.fee, a.min_order)
        print(f"{n:<10}{r['final']:>10.2f}{r['return_pct']:>9.1f}%{r['max_drawdown_pct']:>11.1f}%"
              f"{r['trades']:>7}{r['fees']:>10.2f}")
    print("\nМинулі результати не гарантують майбутніх. Порівнюйте з 'hold'.")


def cmd_paper(a):
    st = strategies.make(a.strategy, **parse_params(a.param))
    kw = dict(start_cash=a.cash, fee=a.fee, min_order=a.min_order)
    if a.once:
        paper.step(st, a.symbol, a.interval, **kw)
    else:
        paper.loop(st, a.symbol, a.interval, every_sec=a.every, **kw)


def main():
    p = argparse.ArgumentParser(description="Навчальний крипто-бот: бектест і paper trading")
    sub = p.add_subparsers(dest="cmd", required=True)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--symbol", default="BTCUSDT")
    common.add_argument("--interval", default="1d", choices=list(data.INTERVAL_MS))
    common.add_argument("--cash", type=float, default=50.0)
    common.add_argument("--fee", type=float, default=0.001, help="0.001 = 0.1%%")
    common.add_argument("--min-order", type=float, default=5.0)
    common.add_argument("--param", action="append", help="параметр стратегії, напр. fast=10")

    b = sub.add_parser("backtest", parents=[common])
    b.add_argument("--strategy", default="all", choices=["all", *strategies.STRATEGIES])
    b.add_argument("--candles", type=int, default=1000)
    b.add_argument("--synthetic", action="store_true", help="офлайн, на випадкових даних")
    b.add_argument("--seed", type=int, default=42)
    b.add_argument("--refresh", action="store_true", help="оновити кеш даних")
    b.set_defaults(func=cmd_backtest)

    pp = sub.add_parser("paper", parents=[common])
    pp.add_argument("--strategy", default="sma", choices=list(strategies.STRATEGIES))
    pp.add_argument("--once", action="store_true", help="один крок (для cron)")
    pp.add_argument("--every", type=int, default=300, help="пауза між кроками, сек")
    pp.set_defaults(func=cmd_paper)

    a = p.parse_args()
    a.func(a)


if __name__ == "__main__":
    main()

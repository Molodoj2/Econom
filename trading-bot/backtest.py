"""Бектест: прогін стратегії по історії з комісіями і мінімальним розміром ордера."""
from dataclasses import dataclass, field


@dataclass
class Account:
    cash: float          # USDT
    coin: float = 0.0    # кількість монети
    fees_paid: float = 0.0
    trades: list = field(default_factory=list)

    def equity(self, price):
        return self.cash + self.coin * price

    def exposure(self, price):
        eq = self.equity(price)
        return 0.0 if eq <= 0 else self.coin * price / eq

    def rebalance(self, target, price, fee, min_order, t=None, tolerance=0.02):
        """Довести частку монети до `target`. Повертає опис угоди або None."""
        eq = self.equity(price)
        want_coin_value = eq * target
        diff = want_coin_value - self.coin * price  # >0 купити, <0 продати
        if abs(diff) < max(min_order, eq * tolerance):
            # Дрібна угода: комісія і мінімальний ордер її не виправдовують.
            # Виняток: повний вихід із позиції, якщо залишок усе одно > min_order.
            if not (target == 0.0 and self.coin * price >= min_order):
                return None
            diff = -self.coin * price
        if diff > 0:
            spend = min(diff, self.cash)
            if spend < min_order:
                return None
            f = spend * fee
            qty = (spend - f) / price
            self.cash -= spend
            self.coin += qty
            side, value = "BUY", spend
        else:
            qty = min(-diff / price, self.coin)
            value = qty * price
            if value < min_order and qty < self.coin:
                return None
            f = value * fee
            self.coin -= qty
            self.cash += value - f
            side = "SELL"
        self.fees_paid += f
        trade = {"time": t, "side": side, "price": price, "qty": qty, "value": value, "fee": f}
        self.trades.append(trade)
        return trade


def run(candles, strategy, start_cash=50.0, fee=0.001, min_order=5.0, slippage=0.0005):
    """Сигнал рахується по закриттю свічки i, а угода виконується по відкриттю i+1."""
    acc = Account(cash=start_cash)
    closes = []
    curve = []
    peak = start_cash
    max_dd = 0.0
    pending = None
    for c in candles:
        if pending is not None:
            cur = acc.exposure(c["open"])
            buy = pending > cur
            px = c["open"] * (1 + slippage if buy else 1 - slippage)
            acc.rebalance(pending, px, fee, min_order, t=c["time"])
            pending = None
        closes.append(c["close"])
        eq = acc.equity(c["close"])
        curve.append((c["time"], eq))
        peak = max(peak, eq)
        max_dd = max(max_dd, 1 - eq / peak if peak > 0 else 0)
        if len(closes) >= strategy.warmup:
            cur = acc.exposure(c["close"])
            tgt = strategy.target(closes, cur)
            if abs(tgt - cur) > 1e-9:
                pending = tgt
    final = acc.equity(candles[-1]["close"])
    return {
        "strategy": strategy.name,
        "start": start_cash,
        "final": final,
        "return_pct": (final / start_cash - 1) * 100,
        "max_drawdown_pct": max_dd * 100,
        "trades": len(acc.trades),
        "fees": acc.fees_paid,
        "curve": curve,
        "trade_log": acc.trades,
    }

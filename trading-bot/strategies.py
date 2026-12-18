"""Стратегії. Кожна отримує закриття свічок до поточної включно (без заглядання в майбутнє)
і повертає цільову частку капіталу в монеті: від 0.0 (усе в USDT) до 1.0 (усе в монеті)."""


def sma(values, n):
    if len(values) < n:
        return None
    return sum(values[-n:]) / n


def rsi(values, n=14):
    if len(values) < n + 1:
        return None
    gains = losses = 0.0
    for a, b in zip(values[-n - 1:-1], values[-n:]):
        d = b - a
        if d > 0:
            gains += d
        else:
            losses -= d
    if losses == 0:
        return 100.0
    rs = gains / losses
    return 100 - 100 / (1 + rs)


class Strategy:
    name = "base"
    warmup = 0  # скільки свічок потрібно для першого сигналу

    def target(self, closes, current):
        raise NotImplementedError


class BuyAndHold(Strategy):
    """Купити один раз і тримати. Еталон, з яким порівнюють усе інше."""
    name = "hold"

    def target(self, closes, current):
        return 1.0


class DCA(Strategy):
    """Купувати рівними частинами: `parts` покупок кожні `every` свічок."""
    name = "dca"

    def __init__(self, parts=10, every=7):
        self.parts, self.every = parts, every

    def target(self, closes, current):
        done = min(self.parts, (len(closes) - 1) // self.every + 1)
        return done / self.parts


class SmaCross(Strategy):
    """У монеті, поки швидка середня вище за повільну; інакше в USDT."""
    name = "sma"

    def __init__(self, fast=20, slow=50):
        if fast >= slow:
            raise ValueError("fast має бути меншим за slow")
        self.fast, self.slow = fast, slow
        self.warmup = slow

    def target(self, closes, current):
        f, s = sma(closes, self.fast), sma(closes, self.slow)
        if f is None or s is None:
            return current
        return 1.0 if f > s else 0.0


class RsiReversion(Strategy):
    """Купити, коли RSI нижче `low` (перепроданість), продати, коли вище `high`."""
    name = "rsi"

    def __init__(self, period=14, low=30, high=70):
        self.period, self.low, self.high = period, low, high
        self.warmup = period + 1

    def target(self, closes, current):
        r = rsi(closes, self.period)
        if r is None:
            return current
        if r < self.low:
            return 1.0
        if r > self.high:
            return 0.0
        return current


STRATEGIES = {"hold": BuyAndHold, "dca": DCA, "sma": SmaCross, "rsi": RsiReversion}


def make(name, **params):
    if name not in STRATEGIES:
        raise ValueError(f"Невідома стратегія {name!r}. Є: {', '.join(STRATEGIES)}")
    return STRATEGIES[name](**params)

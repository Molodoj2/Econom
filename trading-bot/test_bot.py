import unittest

import backtest
import data
import strategies


def flat(prices):
    return [{"time": i, "open": p, "high": p, "low": p, "close": p, "volume": 0}
            for i, p in enumerate(prices)]


class T(unittest.TestCase):
    def test_hold_doubles_minus_fees(self):
        r = backtest.run(flat([100, 100, 200]), strategies.BuyAndHold(), 50, fee=0.001, slippage=0)
        self.assertEqual(r["trades"], 1)
        self.assertAlmostEqual(r["final"], 50 * 0.999 * 2, places=6)

    def test_no_lookahead(self):
        # Сигнал на свічці 0 виконується по відкриттю свічки 1, а не по закриттю 0.
        c = flat([100, 100])
        c[1]["open"] = 110
        r = backtest.run(c, strategies.BuyAndHold(), 50, fee=0, slippage=0)
        self.assertAlmostEqual(r["trade_log"][0]["price"], 110)

    def test_min_order_respected(self):
        r = backtest.run(flat([100] * 5), strategies.BuyAndHold(), 4, fee=0, min_order=5)
        self.assertEqual(r["trades"], 0)

    def test_rsi_bounds(self):
        self.assertEqual(strategies.rsi(list(range(1, 20))), 100.0)
        self.assertLess(strategies.rsi(list(range(20, 1, -1))), 1)

    def test_dca_reaches_full(self):
        d = strategies.DCA(parts=4, every=2)
        self.assertEqual([d.target([0] * n, 0) for n in (1, 3, 5, 7, 9)], [.25, .5, .75, 1, 1])

    def test_all_strategies_run(self):
        c = data.synthetic_klines(300)
        for n in strategies.STRATEGIES:
            r = backtest.run(c, strategies.make(n), 50)
            self.assertGreater(r["final"], 0)


if __name__ == "__main__":
    unittest.main()

// Рушій економіки: дані, ринок, компанії, боти, події.
// Не залежить від DOM, тому його можна запускати і в Node для тестів.
(function (G) {
  'use strict';

  const RES = [
    { id: 'grain', name: 'Зерно', base: 10, demand: 45 },
    { id: 'wood', name: 'Деревина', base: 12, demand: 35 },
    { id: 'ore', name: 'Руда', base: 15, demand: 30 },
    { id: 'flour', name: 'Борошно', base: 38, demand: 18 },
    { id: 'steel', name: 'Сталь', base: 85, demand: 10 },
    { id: 'bread', name: 'Хліб', base: 38, demand: 70 },
    { id: 'tools', name: 'Інструменти', base: 132, demand: 10 },
    { id: 'furniture', name: 'Меблі', base: 96, demand: 16 },
  ];
  const R = Object.fromEntries(RES.map(r => [r.id, r]));

  const BLD = [
    { id: 'farm', name: 'Ферма', cost: 4000, upkeep: 50, in: {}, out: { grain: 10 } },
    { id: 'sawmill', name: 'Лісопилка', cost: 4000, upkeep: 46, in: {}, out: { wood: 8 } },
    { id: 'mine', name: 'Шахта', cost: 5000, upkeep: 58, in: {}, out: { ore: 8 } },
    { id: 'mill', name: 'Млин', cost: 6000, upkeep: 50, in: { grain: 10 }, out: { flour: 6 } },
    { id: 'bakery', name: 'Пекарня', cost: 7000, upkeep: 60, in: { flour: 6 }, out: { bread: 10 } },
    { id: 'steelworks', name: 'Металургійний завод', cost: 9000, upkeep: 80, in: { ore: 10 }, out: { steel: 4 } },
    { id: 'toolworks', name: 'Інструментальний завод', cost: 12000, upkeep: 100, in: { steel: 3, wood: 2 }, out: { tools: 4 } },
    { id: 'furnfab', name: 'Меблева фабрика', cost: 11000, upkeep: 90, in: { wood: 10, tools: 1 }, out: { furniture: 5 } },
  ];
  const B = Object.fromEntries(BLD.map(b => [b.id, b]));

  const GOAL = 1000000;
  const SPREAD = 0.03;        // різниця між ціною купівлі та продажу
  const LOAN_RATE = 0.0005;   // відсоток за день (~18% на рік)
  const LOAN_STEP = 10000;
  const HIST = 365;
  const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------- Ринок ----------
  function target(s, r) { return r.demand * s.growth * 20; }
  function price(s, id) {
    const r = R[id], m = s.market[id];
    return clamp(r.base * Math.pow(target(s, r) / Math.max(m.stock, 1), 0.6), r.base * 0.2, r.base * 5);
  }
  const buyPrice = (s, id) => price(s, id) * (1 + SPREAD);
  const sellPrice = (s, id) => price(s, id) * (1 - SPREAD);

  // Угода виконується частинами: кожна частина зсуває запас і ціну.
  function trade(s, c, id, qty, isBuy, maxCash) {
    const m = s.market[id];
    if (isBuy) qty = Math.min(qty, Math.max(0, m.stock - 1));
    else qty = Math.min(qty, c.inv[id] || 0);
    if (qty <= 0.0001) return { qty: 0, money: 0 };
    const chunk = Math.max(1, target(s, R[id]) / 60);
    let done = 0, money = 0;
    while (done < qty - 1e-9) {
      const q = Math.min(chunk, qty - done);
      const p = isBuy ? buyPrice(s, id) : sellPrice(s, id);
      if (isBuy && maxCash != null && money + p * q > maxCash) {
        const q2 = Math.max(0, (maxCash - money) / p);
        if (q2 > 0.0001) { money += p * q2; done += q2; m.stock -= q2; }
        break;
      }
      money += p * q; done += q;
      m.stock += isBuy ? -q : q;
    }
    if (isBuy) { c.cash -= money; c.inv[id] = (c.inv[id] || 0) + done; m.vol += done; }
    else { c.cash += money; c.inv[id] -= done; m.vol += done; }
    return { qty: done, money };
  }

  function demandMult(s, id) {
    let k = 1;
    for (const md of s.mods) if (md.r === id) k *= md.mult;
    return k;
  }

  function stepMarket(s) {
    for (const r of RES) {
      const m = s.market[r.id];
      const p = price(s, r.id);
      let cons = r.demand * s.growth * demandMult(s, r.id) * Math.pow(r.base / p, 0.7) * rnd(0.9, 1.1);
      cons = Math.min(cons, m.stock * 0.5);
      const imp = r.demand * s.growth * 0.55 * Math.pow(p / r.base, 1.6) * rnd(0.85, 1.15);
      m.stock = Math.max(1, m.stock + imp - cons);
    }
  }

  // ---------- Компанії ----------
  let uid = 1;
  function newCompany(id, name, color, cash, isPlayer) {
    return { id, name, color, cash, loan: 0, isPlayer, inv: {}, buildings: [], auto: {}, negDays: 0, spent: 0, hist: [] };
  }
  function addBuilding(c, type) {
    const b = { uid: uid++, type, level: 1, paused: false, ratio: 1, profit: 0 };
    c.buildings.push(b);
    return b;
  }
  const upkeepOf = (s, b) => B[b.type].upkeep * (0.85 * b.level + 0.15) * s.wage;
  const upgradeCost = b => Math.round(B[b.type].cost * 0.75 * b.level);
  const buildingValue = b => {
    let v = B[b.type].cost;
    for (let l = 1; l < b.level; l++) v += B[b.type].cost * 0.75 * l;
    return v;
  };

  // Скільки сировини знадобиться завтра власним будівлям.
  function needs(c) {
    const n = {};
    for (const b of c.buildings) {
      if (b.paused) continue;
      for (const [k, q] of Object.entries(B[b.type].in)) n[k] = (n[k] || 0) + q * b.level;
    }
    return n;
  }

  function stepCompany(s, c) {
    for (const b of c.buildings) {
      const t = B[b.type];
      const up = upkeepOf(s, b) * (b.paused ? 0.25 : 1);
      c.cash -= up;
      if (b.paused) { b.ratio = 0; b.profit = -up; continue; }
      let ratio = 1, inCost = 0;
      for (const [k, q] of Object.entries(t.in)) {
        const need = q * b.level;
        const have = c.inv[k] || 0;
        if (have < need && (c.isPlayer ? c.auto[k] && c.auto[k].buy : true) && c.cash > 0) {
          trade(s, c, k, need - have, true, c.cash);
        }
        ratio = Math.min(ratio, (c.inv[k] || 0) / need);
      }
      ratio = clamp(ratio, 0, 1);
      for (const [k, q] of Object.entries(t.in)) {
        c.inv[k] -= q * b.level * ratio;
        inCost += q * b.level * ratio * price(s, k);
      }
      let outVal = 0;
      for (const [k, q] of Object.entries(t.out)) {
        c.inv[k] = (c.inv[k] || 0) + q * b.level * ratio;
        outVal += q * b.level * ratio * price(s, k);
      }
      b.ratio = ratio;
      b.profit = outVal - inCost - up;
    }
    // Автопродаж усього, що не знадобиться завтра.
    const n = needs(c);
    for (const r of RES) {
      const sell = c.isPlayer ? c.auto[r.id] && c.auto[r.id].sell : true;
      if (!sell) continue;
      const extra = (c.inv[r.id] || 0) - (n[r.id] || 0) * (c.isPlayer ? 1 : 0);
      if (extra > 0.01) trade(s, c, r.id, extra, false);
    }
    // Відсотки за кредит
    if (c.loan > 0) c.cash -= c.loan * LOAN_RATE;
  }

  function netWorth(s, c) {
    let v = c.cash - c.loan;
    for (const r of RES) v += (c.inv[r.id] || 0) * sellPrice(s, r.id);
    for (const b of c.buildings) v += buildingValue(b) * 0.6;
    return v;
  }
  const loanLimit = (s, c) => Math.max(20000, Math.floor(netWorth(s, c) * 0.5 / LOAN_STEP) * LOAN_STEP);

  // Очікуваний прибуток будівлі за день при поточних цінах (рівень 1).
  function margin(s, type) {
    const t = B[type];
    let v = -t.upkeep * s.wage;
    for (const [k, q] of Object.entries(t.out)) v += q * sellPrice(s, k);
    for (const [k, q] of Object.entries(t.in)) v -= q * buyPrice(s, k);
    return v;
  }

  // ---------- Боти ----------
  function botThink(s, c) {
    // Банкрутство: продаємо найгіршу будівлю.
    if (c.cash < 0 && c.buildings.length) {
      c.buildings.sort((a, b) => a.profit - b.profit);
      const b = c.buildings.shift();
      c.cash += buildingValue(b) * 0.5;
      log(s, `${c.name} продає ${B[b.type].name.toLowerCase()} через борги`);
      return;
    }
    let best = null;
    for (const t of BLD) {
      const own = c.buildings.filter(b => b.type === t.id).sort((a, b) => a.level - b.level)[0];
      const cost = own ? upgradeCost(own) : t.cost;
      const roi = margin(s, t.id) / cost * (c.pref[t.id] || 1) * rnd(0.8, 1.2);
      if (!best || roi > best.roi) best = { t, own, cost, roi };
    }
    if (!best || best.roi < 0.004 || c.cash < best.cost * 1.2 + 1500) return;
    c.cash -= best.cost;
    if (best.own) {
      best.own.level++;
      log(s, `${c.name} розширює ${best.t.name.toLowerCase()} до рівня ${best.own.level}`);
    } else {
      addBuilding(c, best.t.id);
      log(s, `${c.name} будує: ${best.t.name.toLowerCase()}`);
    }
  }

  // ---------- Події ----------
  const mod = (s, r, mult, days) => s.mods.push({ r, mult, until: s.day + days });
  const EVENTS = [
    { t: 'Неврожай: запаси зерна на ринку впали вдвічі', f: s => { s.market.grain.stock *= 0.5; } },
    { t: 'Урожайний рік: на ринок надійшло багато зерна', f: s => { s.market.grain.stock *= 1.7; } },
    { t: 'Будівельний бум: попит на меблі та інструменти +50% на 30 днів', f: s => { mod(s, 'furniture', 1.5, 30); mod(s, 'tools', 1.5, 30); } },
    { t: 'Економічна криза: попит на всі товари −30% на 25 днів', f: s => RES.forEach(r => mod(s, r.id, 0.7, 25)) },
    { t: 'Відкрито нове родовище: на ринок надійшло багато руди', f: s => { s.market.ore.stock *= 1.8; } },
    { t: 'Святковий сезон: попит на хліб +60% на 12 днів', f: s => mod(s, 'bread', 1.6, 12) },
    { t: 'Лісові пожежі: запаси деревини скоротилися', f: s => { s.market.wood.stock *= 0.55; } },
    { t: 'Підвищено мінімальну зарплату: утримання будівель +8%', f: s => { s.wage *= 1.08; } },
    { t: 'Експортний контракт: попит на сталь удвічі більший на 20 днів', f: s => mod(s, 'steel', 2, 20) },
    { t: 'Ремонт доріг: попит на сталь і деревину +40% на 25 днів', f: s => { mod(s, 'steel', 1.4, 25); mod(s, 'wood', 1.4, 25); } },
  ];

  function log(s, text, kind) {
    s.news.unshift({ day: s.day, text, kind: kind || 'info' });
    if (s.news.length > 60) s.news.length = 60;
  }

  function dateStr(day) {
    const y = Math.floor(day / 360) + 1, d = day % 360;
    return `${(d % 30) + 1} ${MONTHS[Math.floor(d / 30)]}, рік ${y}`;
  }

  // ---------- Гра ----------
  function newGame(name) {
    const s = {
      v: 1, day: 0, growth: 1, wage: 1, mods: [], news: [], market: {}, prices: {},
      nextEvent: 30, won: false, over: null, uid: 0,
    };
    for (const r of RES) { s.market[r.id] = { stock: target(s, r) * 0.9, vol: 0 }; s.prices[r.id] = []; }
    const p = newCompany('you', name || 'Ваша корпорація', '#e3120b', 16000, true);
    for (const r of RES) p.auto[r.id] = { sell: true, buy: true };
    addBuilding(p, 'farm');
    const bots = [
      ['sokil', 'Агрохолдинг «Сокіл»', '#2e6f8e', { farm: 1.4, mill: 1.4, bakery: 1.5 }],
      ['metal', 'МеталПром', '#7a5c3e', { mine: 1.4, steelworks: 1.5, toolworks: 1.4 }],
      ['dnipro', 'Дніпро Індастріз', '#5b8f4a', { sawmill: 1.4, furnfab: 1.5, toolworks: 1.2 }],
    ].map(([id, n, col, pref]) => {
      const c = newCompany(id, n, col, 9000, false);
      c.pref = pref;
      const first = Object.keys(pref)[0];
      addBuilding(c, first);
      return c;
    });
    s.companies = [p, ...bots];
    log(s, 'Ласкаво просимо! У вас є ферма та 16 000 ₴. Мета — чиста вартість 1 000 000 ₴.', 'good');
    record(s);
    s.uid = uid;
    return s;
  }

  function record(s) {
    for (const r of RES) {
      const a = s.prices[r.id];
      a.push(Math.round(price(s, r.id) * 100) / 100);
      if (a.length > HIST) a.shift();
    }
    for (const c of s.companies) {
      c.hist.push(Math.round(netWorth(s, c)));
      if (c.hist.length > HIST) c.hist.shift();
    }
  }

  function step(s) {
    if (s.over) return;
    s.day++;
    s.growth *= 1.0004;
    s.mods = s.mods.filter(m => m.until > s.day);
    for (const r of RES) s.market[r.id].vol *= 0.9;
    stepMarket(s);
    for (const c of s.companies) stepCompany(s, c);
    s.companies.slice(1).forEach((c, i) => { if ((s.day + i * 3) % 10 === 0) botThink(s, c); });

    if (s.day >= s.nextEvent) {
      const e = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      e.f(s);
      log(s, e.t, 'event');
      s.nextEvent = s.day + Math.floor(rnd(25, 46));
    }

    const p = s.companies[0];
    if (p.cash < 0) {
      if (p.negDays === 0) log(s, 'Рахунок у мінусі! Візьміть кредит або продайте будівлю. Через 30 днів — банкрутство.', 'bad');
      p.negDays++;
      if (p.negDays >= 30) { s.over = 'bankrupt'; log(s, 'Банкрутство. Корпорацію закрито.', 'bad'); }
    } else p.negDays = 0;
    if (!s.won && netWorth(s, p) >= GOAL) { s.won = true; log(s, 'Перемога! Ви першими досягли чистої вартості 1 000 000 ₴. Можна грати далі.', 'good'); }
    if (!s.won && !s.over) {
      const rival = s.companies.slice(1).find(c => netWorth(s, c) >= GOAL);
      if (rival) { s.over = 'lost'; s.rival = rival.name; log(s, `${rival.name} першим досяг 1 000 000 ₴. Ви програли перегони.`, 'bad'); }
    }
    record(s);
    s.uid = uid;
  }

  // ---------- Дії гравця ----------
  const player = s => s.companies[0];
  function doBuild(s, type) {
    const p = player(s), t = B[type];
    if (p.cash < t.cost) return false;
    p.cash -= t.cost;
    addBuilding(p, type);
    log(s, `Ви побудували: ${t.name.toLowerCase()}`);
    return true;
  }
  function doUpgrade(s, buid) {
    const p = player(s), b = p.buildings.find(x => x.uid === buid);
    if (!b) return false;
    const c = upgradeCost(b);
    if (p.cash < c) return false;
    p.cash -= c; b.level++;
    log(s, `${B[b.type].name}: рівень ${b.level}`);
    return true;
  }
  function doSellBuilding(s, buid) {
    const p = player(s), i = p.buildings.findIndex(x => x.uid === buid);
    if (i < 0) return false;
    const b = p.buildings[i];
    p.cash += buildingValue(b) * 0.5;
    p.buildings.splice(i, 1);
    log(s, `Ви продали: ${B[b.type].name.toLowerCase()}`);
    return true;
  }
  function doTrade(s, id, qty, isBuy) {
    const p = player(s);
    return trade(s, p, id, qty, isBuy, isBuy ? Math.max(0, p.cash) : null);
  }
  function doLoan(s, take) {
    const p = player(s);
    if (take) {
      if (p.loan + LOAN_STEP > loanLimit(s, p)) return false;
      p.loan += LOAN_STEP; p.cash += LOAN_STEP;
    } else {
      const amt = Math.min(LOAN_STEP, p.loan);
      if (amt <= 0 || p.cash < amt) return false;
      p.loan -= amt; p.cash -= amt;
    }
    return true;
  }

  function restore(s) {
    if (!s || s.v !== 1 || !s.companies) return null;
    uid = Math.max(uid, s.uid || 1);
    for (const c of s.companies) for (const b of c.buildings) uid = Math.max(uid, b.uid + 1);
    return s;
  }

  G.Econ = {
    RES, R, BLD, B, GOAL, LOAN_STEP, LOAN_RATE,
    newGame, step, restore, price, buyPrice, sellPrice, netWorth, loanLimit, margin,
    upkeepOf, upgradeCost, buildingValue, dateStr, needs,
    doBuild, doUpgrade, doSellBuilding, doTrade, doLoan,
  };
})(typeof window !== 'undefined' ? window : globalThis);

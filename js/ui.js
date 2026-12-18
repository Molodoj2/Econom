// Інтерфейс гри: рендер, керування, збереження.
{
  const E = window.Econ;
  const SAVE_KEY = 'econom-save-v1';
  const SPEEDS = [null, { ms: 1000, n: 1 }, { ms: 333, n: 1 }, { ms: 100, n: 1 }, { ms: 100, n: 3 }];
  const $ = id => document.getElementById(id);
  const nf = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
  const money = v => (v < 0 ? '−' : '') + nf.format(Math.abs(Math.round(v))) + ' ₴';
  const pr = v => v >= 100 ? nf.format(v) : v.toFixed(2).replace('.', ',');
  const qty = v => v < 10 ? (Math.round(v * 10) / 10).toString().replace('.', ',') : nf.format(v);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const recipe = t => {
    const f = o => Object.entries(o).map(([k, q]) => `${q} ${E.R[k].name.toLowerCase()}`).join(' + ');
    return (Object.keys(t.in).length ? f(t.in) + ' → ' : '') + f(t.out) + ' за день';
  };

  let S = null, speed = 1, timer = null, sel = 'grain', modalMode = null, lastNews = -1, lastSaved = 0;

  // ---------- Збереження ----------
  function saveLocal(manual) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); if (manual) $('saved').textContent = 'Збережено: ' + E.dateStr(S.day); } catch (e) { if (manual) $('saved').textContent = 'Не вдалося зберегти в цьому браузері.'; }
    lastSaved = S.day;
  }
  function loadLocal() {
    try { return E.restore(JSON.parse(localStorage.getItem(SAVE_KEY))); } catch (e) { return null; }
  }

  // ---------- Ринок ----------
  function buildMarket() {
    $('mkt').tBodies[0].innerHTML = E.RES.map(r => `
      <tr data-r="${r.id}">
        <td>${r.name}</td>
        <td class="n" data-f="p"></td>
        <td class="n" data-f="ch"></td>
        <td class="n" data-f="inv"></td>
        <td><div class="row" style="flex-wrap:nowrap">
          <input type="number" id="q-${r.id}" min="1" step="1" value="10" aria-label="Кількість: ${r.name}">
          <button data-act="buy" data-r="${r.id}">Купити</button>
          <button data-act="sell" data-r="${r.id}" class="ghost">Продати</button>
        </div></td>
        <td class="c"><input type="checkbox" id="as-${r.id}" data-auto="sell" data-r="${r.id}" aria-label="Автопродаж: ${r.name}"></td>
        <td class="c"><input type="checkbox" id="ab-${r.id}" data-auto="buy" data-r="${r.id}" aria-label="Автозакупівля: ${r.name}"></td>
      </tr>`).join('');
  }
  function updMarket() {
    const p = S.companies[0];
    for (const tr of $('mkt').tBodies[0].rows) {
      const id = tr.dataset.r, h = S.prices[id];
      const now = E.price(S, id), old = h[Math.max(0, h.length - 31)];
      const ch = (now / old - 1) * 100;
      tr.querySelector('[data-f=p]').textContent = pr(now);
      const c = tr.querySelector('[data-f=ch]');
      c.textContent = (ch >= 0 ? '+' : '−') + Math.abs(ch).toFixed(1).replace('.', ',') + '%';
      c.className = 'n ' + (ch > 0.5 ? 'up' : ch < -0.5 ? 'down' : '');
      tr.querySelector('[data-f=inv]').textContent = qty(p.inv[id] || 0);
      tr.classList.toggle('sel', id === sel);
      $('as-' + id).checked = !!p.auto[id].sell;
      $('ab-' + id).checked = !!p.auto[id].buy;
    }
  }

  // ---------- Графіки ----------
  function svgSize(svg) { const w = svg.clientWidth || 600, h = svg.clientHeight || 260; svg.setAttribute('viewBox', `0 0 ${w} ${h}`); return [w, h]; }
  function lineChart(svg, series, opts) {
    const [w, h] = svgSize(svg);
    const L = 56, Rp = opts.rightPad || 12, T = 12, Bm = 24;
    const all = series.flatMap(s => s.data).concat(opts.extra || []);
    let lo = Math.min(...all), hi = Math.max(...all);
    if (opts.zero) lo = Math.min(0, lo);
    if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.08; hi += pad; if (!opts.zero) lo -= pad;
    const n = Math.max(2, ...series.map(s => s.data.length));
    const x = i => L + (w - L - Rp) * i / (n - 1);
    const y = v => T + (h - T - Bm) * (1 - (v - lo) / (hi - lo));
    let out = '';
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4;
      out += `<line x1="${L}" x2="${w - Rp}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".12"/>`;
      out += `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${esc(opts.fmt(v))}</text>`;
    }
    out += `<text x="${L}" y="${h - 4}">${esc(opts.start)}</text><text x="${w - Rp}" y="${h - 4}" text-anchor="end">сьогодні</text>`;
    if (opts.baseLine != null) out += `<line x1="${L}" x2="${w - Rp}" y1="${y(opts.baseLine)}" y2="${y(opts.baseLine)}" stroke="currentColor" stroke-opacity=".5" stroke-dasharray="4 4"/>`;
    const ends = [];
    for (const s of series) {
      const off = n - s.data.length;
      const pts = s.data.map((v, i) => `${x(i + off).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
      out += `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-linejoin="round"/>`;
      if (s.label) ends.push({ y: y(s.data[s.data.length - 1]), s });
    }
    // Підписи в кінці ліній, розсунуті, щоб не налазили
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    for (const e of ends) out += `<text class="lbl" x="${w - Rp + 6}" y="${e.y + 4}" style="fill:${e.s.color}">${esc(e.s.label)}</text>`;
    svg.style.color = getComputedStyle(document.body).color;
    svg.innerHTML = out;
  }
  function drawCharts() {
    const r = E.R[sel];
    $('chartTitle').textContent = 'Ціна: ' + r.name;
    const h = S.prices[sel];
    lineChart($('pchart'), [{ data: h, color: '#e3120b' }], {
      fmt: pr, baseLine: r.base, extra: [r.base], start: h.length >= 365 ? '365 днів тому' : 'старт',
    });
    const short = { you: 'Ви', sokil: 'Сокіл', metal: 'МеталПром', dnipro: 'Дніпро' };
    lineChart($('wchart'), S.companies.map(c => ({ data: c.hist, color: c.color, label: short[c.id] || c.name, width: c.isPlayer ? 3 : 2 })), {
      fmt: v => Math.abs(v) >= 1000 ? nf.format(v / 1000) + ' тис' : nf.format(v), zero: true, rightPad: 86,
      start: S.companies[0].hist.length >= 365 ? '365 днів тому' : 'старт',
    });
  }

  // ---------- Перегони ----------
  function updRace() {
    $('track').innerHTML = S.companies.map(c => {
      const w = E.netWorth(S, c), pc = Math.max(0, Math.min(100, w / E.GOAL * 100));
      return `<div class="lane${c.isPlayer ? ' me' : ''}"><span class="nm">${esc(c.name)}</span>
        <div class="rail"><div class="fill" style="width:${pc.toFixed(2)}%;background:${c.color}"></div></div>
        <span class="v">${money(w)}</span></div>`;
    }).join('');
  }

  // ---------- Будівлі ----------
  let ownedSig = '', buildSig = '';
  function updOwned() {
    const p = S.companies[0];
    const sig = JSON.stringify(p.buildings.map(b => [b.uid, b.level, b.paused, p.cash >= E.upgradeCost(b)]));
    const box = $('owned');
    if (sig !== ownedSig) {
      ownedSig = sig;
      box.innerHTML = p.buildings.length ? p.buildings.map(b => {
        const t = E.B[b.type];
        const scaled = { in: Object.fromEntries(Object.entries(t.in).map(([k, q]) => [k, q * b.level])), out: Object.fromEntries(Object.entries(t.out).map(([k, q]) => [k, q * b.level])) };
        return `<div class="card${b.paused ? ' paused' : ''}" data-uid="${b.uid}">
          <h3>${t.name}<span class="lv">рівень ${b.level}</span></h3>
          <div class="rc">${recipe(scaled)}</div>
          <div class="meter" title="Завантаження"><i data-f="m"></i></div>
          <div data-f="st" class="small"></div>
          <div data-f="pf"></div>
          <div class="row">
            <button data-act="up" data-uid="${b.uid}" ${p.cash >= E.upgradeCost(b) ? '' : 'disabled'}>Розширити · ${money(E.upgradeCost(b))}</button>
            <button data-act="pause" data-uid="${b.uid}" class="ghost">${b.paused ? 'Запустити' : 'Пауза'}</button>
            <button data-act="sellb" data-uid="${b.uid}" class="ghost">Продати · ${money(E.buildingValue(b) * 0.5)}</button>
          </div></div>`;
      }).join('') : '<p class="empty">У вас ще немає підприємств. Побудуйте перше нижче.</p>';
    }
    for (const b of p.buildings) {
      const el = box.querySelector(`[data-uid="${b.uid}"]`);
      if (!el) continue;
      el.querySelector('[data-f=m]').style.width = (b.ratio * 100).toFixed(0) + '%';
      el.querySelector('[data-f=st]').textContent = b.paused ? 'На паузі: платите 25% утримання' :
        b.ratio < 0.99 ? `Працює на ${Math.round(b.ratio * 100)}%: бракує сировини` : `Працює на повну · утримання ${money(E.upkeepOf(S, b))}/день`;
      const pf = el.querySelector('[data-f=pf]');
      pf.textContent = 'Прибуток: ' + money(b.profit) + ' за день';
      pf.className = b.profit >= 0 ? 'up' : 'down';
    }
  }
  function updBuild() {
    const p = S.companies[0];
    const sig = E.BLD.map(t => p.cash >= t.cost ? 1 : 0).join('');
    const box = $('build');
    if (sig !== buildSig) {
      buildSig = sig;
      box.innerHTML = E.BLD.map(t => `<div class="card" data-t="${t.id}">
        <h3>${t.name}</h3>
        <div class="rc">${recipe(t)}</div>
        <div class="small">Утримання ${money(t.upkeep * S.wage)}/день</div>
        <div data-f="mg"></div>
        <div class="row"><button class="red" data-act="build" data-t="${t.id}" ${p.cash >= t.cost ? '' : 'disabled'}>Побудувати · ${money(t.cost)}</button></div>
      </div>`).join('');
    }
    for (const t of E.BLD) {
      const el = box.querySelector(`[data-t="${t.id}"] [data-f=mg]`);
      const m = E.margin(S, t.id);
      el.textContent = 'Прибуток ≈ ' + money(m) + ' за день' + (m > 0 ? ` · окупність ${Math.round(t.cost / m)} дн.` : '');
      el.className = m >= 0 ? 'up' : 'down';
    }
  }

  // ---------- Конкуренти, банк, новини ----------
  function updRivals() {
    $('rivals').tBodies[0].innerHTML = S.companies.map(c => `<tr>
      <td data-l="Компанія" style="color:${c.color};font-weight:600">${esc(c.name)}</td>
      <td data-l="Чиста вартість" class="n">${money(E.netWorth(S, c))}</td>
      <td data-l="Гроші" class="n">${money(c.cash)}</td>
      <td data-l="Будівлі" class="n">${c.buildings.length} · рівнів ${c.buildings.reduce((a, b) => a + b.level, 0)}</td></tr>`).join('');
  }
  function updNews() {
    const key = S.news.length + ':' + (S.news[0] && S.news[0].day + S.news[0].text);
    if (key === lastNews) return;
    lastNews = key;
    $('news').innerHTML = S.news.map(n => `<li class="${n.kind}"><span>${E.dateStr(n.day)}</span>${esc(n.text)}</li>`).join('');
  }
  function updTop() {
    const p = S.companies[0];
    $('date').textContent = E.dateStr(S.day);
    $('title').textContent = p.name;
    $('cash').textContent = money(p.cash);
    $('cash').className = p.cash < 0 ? 'down' : '';
    $('worth').textContent = money(E.netWorth(S, p));
    $('loan').textContent = money(p.loan);
    const pd = p.buildings.reduce((a, b) => a + b.profit, 0) - p.loan * E.LOAN_RATE;
    $('pday').textContent = money(pd);
    $('pday').className = pd >= 0 ? 'up' : 'down';
    $('bLoan').textContent = money(p.loan);
    const lim = E.loanLimit(S, p);
    $('bLimit').textContent = money(lim);
    $('takeLoan').disabled = !!S.over || p.loan + E.LOAN_STEP > lim;
    $('payLoan').disabled = p.loan <= 0 || p.cash < Math.min(E.LOAN_STEP, p.loan);
    for (let i = 0; i < 5; i++) $('sp' + i).setAttribute('aria-pressed', String(i === speed));
  }

  function render() {
    updTop(); updRace(); updMarket(); updOwned(); updBuild(); updRivals(); updNews(); drawCharts();
  }

  // ---------- Модальне вікно ----------
  function showModal(mode) {
    modalMode = mode;
    const t = {
      won: ['Перемога!', 'Ваша корпорація першою досягла чистої вартості 1 000 000 ₴. Можете грати далі або почати знову.', 'Грати далі'],
      lost: ['Перегони програно', `${S.rival || 'Конкурент'} першим досяг 1 000 000 ₴. Спробуйте нову стратегію.`, null],
      bankrupt: ['Банкрутство', 'Рахунок був у мінусі 30 днів поспіль. Корпорацію закрито.', null],
      reset: ['Почати нову гру?', 'Поточний прогрес буде втрачено.', 'Скасувати'],
    }[mode];
    $('mTitle').textContent = t[0];
    $('mText').textContent = t[1];
    $('mOk').hidden = !t[2];
    if (t[2]) $('mOk').textContent = t[2];
    $('modal').hidden = false;
    (t[2] ? $('mOk') : $('mNew')).focus();
  }
  const hideModal = () => { $('modal').hidden = true; modalMode = null; };

  // ---------- Цикл ----------
  let wonShown = false;
  function tick() {
    const n = SPEEDS[speed] ? SPEEDS[speed].n : 0;
    for (let i = 0; i < n; i++) E.step(S);
    if (S.over) { setSpeed(0); showModal(S.over); }
    else if (S.won && !wonShown) { wonShown = true; setSpeed(0); showModal('won'); }
    if (S.day - lastSaved >= 30) saveLocal();
    render();
  }
  function setSpeed(v) {
    if (S.over && v > 0) return;
    speed = v;
    clearInterval(timer);
    if (SPEEDS[v]) timer = setInterval(tick, SPEEDS[v].ms);
    updTop();
  }

  function newGame() {
    S = E.newGame();
    wonShown = false; ownedSig = buildSig = ''; lastNews = -1;
    saveLocal();
    hideModal();
    setSpeed(1);
    render();
  }

  // ---------- Події ----------
  document.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) {
      const tr = e.target.closest('#mkt tbody tr');
      if (tr && !e.target.closest('input')) { sel = tr.dataset.r; updMarket(); drawCharts(); }
      return;
    }
    if (btn.dataset.sp != null) return setSpeed(+btn.dataset.sp);
    const a = btn.dataset.act;
    if (S.over && a) return;
    if (a === 'buy' || a === 'sell') {
      const id = btn.dataset.r, q = Math.max(0, +$('q-' + id).value || 0);
      sel = id;
      E.doTrade(S, id, q, a === 'buy');
    } else if (a === 'build') E.doBuild(S, btn.dataset.t);
    else if (a === 'up') E.doUpgrade(S, +btn.dataset.uid);
    else if (a === 'pause') { const b = S.companies[0].buildings.find(x => x.uid === +btn.dataset.uid); if (b) b.paused = !b.paused; }
    else if (a === 'sellb') E.doSellBuilding(S, +btn.dataset.uid);
    else return;
    render();
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.auto) { S.companies[0].auto[el.dataset.r][el.dataset.auto] = el.checked; }
  });
  $('takeLoan').onclick = () => { E.doLoan(S, true); render(); };
  $('payLoan').onclick = () => { E.doLoan(S, false); render(); };
  $('save').onclick = () => saveLocal(true);
  $('reset').onclick = () => showModal('reset');
  $('mOk').onclick = () => { hideModal(); };
  $('mNew').onclick = newGame;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modalMode && !$('mOk').hidden) hideModal();
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;
    if (e.code === 'Space') { e.preventDefault(); setSpeed(speed ? 0 : 1); }
  });
  addEventListener('pagehide', () => S && saveLocal());
  const ro = new ResizeObserver(() => S && drawCharts());
  ro.observe($('pchart'));

  // ---------- Старт ----------
  function start(d) {
    S = (d && E.restore(d.state)) || loadLocal() || E.newGame();
    if (S.won) wonShown = true;
    buildMarket();
    render();
    if (S.over) showModal(S.over); else setSpeed(1);
  }
  const hot = window.claude && window.claude.hot;
  if (hot) hot.snapshot(() => ({ state: S }));
  hot && hot.ready ? hot.ready(start) : start(hot && hot.data);
}

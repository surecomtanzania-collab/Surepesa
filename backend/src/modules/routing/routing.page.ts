import { Router } from 'express';

/**
 * GET /pay/bill: the "Pay a government bill" journey from the Gateway Vision (pages 14 and 15):
 * control number -> verified bill -> compare full prices -> approve -> receipt.
 *
 * Static page over /v1/routing. It shares the hosted checkout stylesheet; no inline script, so
 * helmet's CSP applies.
 */
export const routingPageRouter = Router();

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#1D140E">
<title>Pay a government bill · SurePesa simulation</title>
<link rel="stylesheet" href="/checkout/assets/checkout.css">
<link rel="stylesheet" href="/pay/assets/bill.css">
<script src="/pay/assets/bill.js" defer></script>
</head>
<body>
<main class="shell">
  <header class="brand"><span class="mark">S</span><span>SurePesa <b>Bills</b></span><span class="pill sandbox">Simulation</span></header>
  <section class="hero" id="hero">
    <div class="merchant" id="who">Pay a government bill</div>
    <div class="amount" id="amount">Pay smarter.</div>
    <div class="desc" id="desc">See every price before you pay.</div>
    <div class="meta" id="meta"></div>
  </section>
  <section class="card" id="panel" aria-live="polite"></section>
  <details class="lab" id="lab">
    <summary>Simulation settings</summary>
    <fieldset><legend>Prices to use</legend>
      <div class="pills" id="books">
        <button type="button" data-book="TARGET">Our targets</button>
        <button type="button" data-book="PUBLISHED">Today's public prices</button>
        <button type="button" data-book="CONTRACTED">Signed contracts</button>
      </div>
    </fieldset>
    <label class="check"><input type="checkbox" id="nbcdown"> NBC direct is not responding</label>
    <p class="hint">Changing a setting prices the bill again. A payment already in progress is not affected.</p>
  </details>
  <footer class="foot">Simulation only. Bills are made up, no money moves, and these fees are planning figures, not a SurePesa offer.</footer>
</main>
</body>
</html>`;

const CSS = `
.hero .amount{line-height:1.1;min-height:44px}
.card .field input:first-child{padding-left:14px}
.samples{margin-top:18px;border-top:1px solid var(--line);padding-top:14px}
.samples p{margin:0 0 8px;font-size:13px;font-weight:700;color:var(--ink2)}
.sample{display:flex;justify-content:space-between;gap:12px;width:100%;margin:0 0 6px;padding:11px 14px;background:var(--ground);color:var(--ink);font-size:14px;font-weight:600;text-align:left;border-radius:12px}
.sample span:last-child{color:var(--ink2);font-variant-numeric:tabular-nums;font-weight:500}
.opts{border:0;margin:0;padding:0;display:grid;gap:8px;min-width:0}
.opt{display:grid;grid-template-columns:22px 1fr auto;gap:2px 12px;align-items:center;margin:0;padding:13px 14px;border:1.5px solid var(--border);border-radius:14px;cursor:pointer;color:var(--ink);transition:border-color .16s,background-color .16s,transform .12s}
.opt:active{transform:scale(.99)}
.opt input{appearance:none;flex:none;width:20px;height:20px;padding:0;margin:0;border:2px solid var(--muted);border-radius:50%;grid-row:span 2}
.opt input:checked{border:6px solid var(--accent)}
.opt:has(input:checked){border-color:var(--accent);background:#FFF8F3}
.opt:has(input:focus-visible){box-shadow:0 0 0 4px #FDEBE0}
.opt b{font-size:15.5px}
.opt .fee{font-weight:800;text-align:right;font-variant-numeric:tabular-nums}
.opt .sub{font-weight:500;color:var(--ink2);font-size:13px;margin:0}
.opt .tot{font-weight:500;color:var(--ink2);font-size:13px;text-align:right;font-variant-numeric:tabular-nums}
.opt.off{display:flex;justify-content:space-between;cursor:default;background:var(--ground);color:var(--muted);border-style:dashed}
.opt.off:active{transform:none}
.tag{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;background:var(--okSoft);color:var(--ok);font-size:11.5px;font-weight:800;vertical-align:1px;white-space:nowrap}
.phone{border:1.5px solid var(--border);border-radius:20px;padding:18px;background:var(--ground);margin-top:4px}
.phone small{display:block;color:var(--ink2);font-weight:700;margin-bottom:6px}
.phone p{margin:0;font-size:15.5px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.steps{list-style:none;margin:14px 0 0;padding:0;text-align:left}
.steps li{display:flex;gap:10px;padding:8px 0;font-size:14.5px;color:var(--ink)}
.steps li:before{content:"";flex:none;width:12px;height:12px;margin-top:5px;border-radius:50%;border:2px solid var(--border);box-sizing:border-box}
.steps li.done:before{background:var(--ok);border-color:var(--ok)}
.steps li.now{font-weight:700}.steps li.now:before{border-color:var(--accent)}
.note{margin:14px 0 0;padding:12px 14px;border-radius:12px;background:var(--warnSoft);color:var(--warn);font-size:14px;text-align:left}
.note.top{margin:0 0 14px}
.link{background:transparent;color:var(--accent);margin-top:6px;padding:12px}
.lab{margin-top:16px;border:1px solid var(--border);border-radius:16px;padding:2px 16px;font-size:14px}
.lab summary{padding:12px 0;font-weight:700;color:var(--ink2);cursor:pointer}
.lab fieldset{border:0;margin:0 0 12px;padding:0}
.lab legend{padding:0 0 6px;font-weight:700;color:var(--ink2);font-size:13px}
.pills{display:flex;flex-wrap:wrap;gap:6px}
.pills button{width:auto;margin:0;padding:8px 13px;border-radius:999px;background:var(--line);color:var(--ink);font-size:13.5px;font-weight:700}
.pills button[aria-pressed="true"]{background:var(--ink);color:#fff}
.check{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--ink)}
.check input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--accent)}
.lab .hint{margin:4px 0 14px}
button:focus-visible,summary:focus-visible{outline:3px solid #F7B48C;outline-offset:2px}
@media (prefers-reduced-motion:reduce){.opt,button{transition:none}.badge.ok,.skeleton{animation:none}}
`;

const JS = `(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const panel = $('panel');
  const NAMES = { BANK_ACCOUNT: 'Bank account', MPESA: 'M-Pesa', AIRTEL_MONEY: 'Airtel Money', MIXX: 'Mixx by Yas', HALOPESA: 'HaloPesa' };
  const SAMPLES = [
    ['990240719112', 'Normal bill', 100000],
    ['990240219218', 'Larger bill', 300000],
    ['990240010333', 'Cheapest route fails', 100000],
    ['990240071555', 'Slow confirmation', 200000],
  ];
  let book = 'TARGET', chosen = null, poll = null, expiry = null, sim = null, pricing = null;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const tzs = (v) => 'TZS ' + num(v);
  const group = (r) => r.replace(/(\\d{4})(?=\\d)/g, '$1 ');
  const fail = (m) => '<div class="err" role="alert">' + esc(m) + '</div>';

  async function api(path, body) {
    let res;
    try {
      res = await fetch('/v1/routing' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    } catch { throw new Error('No connection. Check your internet and try again.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error((data.error && data.error.message) || 'Something went wrong. Please try again.');
      e.code = data.error && data.error.code;
      throw e;
    }
    return data;
  }

  function hero(who, big, desc, meta) {
    $('who').textContent = who; $('amount').innerHTML = big; $('desc').textContent = desc; $('meta').textContent = meta || '';
  }
  function stop() { clearTimeout(poll); clearTimeout(expiry); pricing = null; }

  function start(error, value) {
    stop(); chosen = null; sim = null;
    hero('Pay a government bill', 'Pay smarter.', 'See every price before you pay.');
    panel.innerHTML = '<h2>Enter the control number</h2><p class="sub">It is printed on your bill.</p>' +
      '<form id="f" novalidate><label for="cn">Control number</label><div class="field"><input id="cn" inputmode="numeric" autocomplete="off" maxlength="16" placeholder="9902 4071 9112"></div>' +
      (error ? fail(error) : '') + '<button id="go" type="submit">Find my bill</button></form>' +
      '<div class="samples"><p>Or try a demo bill</p>' +
      SAMPLES.map((s) => '<button type="button" class="sample" data-ref="' + s[0] + '"><span>' + s[1] + '</span><span>' + tzs(s[2]) + '</span></button>').join('') + '</div>';
    const input = $('cn');
    if (value) input.value = group(value);
    input.addEventListener('input', () => { input.value = group(input.value.replace(/\\D/g, '').slice(0, 12)); });
    $('f').addEventListener('submit', (e) => { e.preventDefault(); lookup(input.value.replace(/\\D/g, '')); });
    panel.querySelectorAll('.sample').forEach((b) => b.addEventListener('click', () => lookup(b.dataset.ref)));
  }

  let asked = 0;
  async function lookup(ref, note) {
    if (ref.length !== 12) return start('A control number has 12 digits.', ref);
    stop();
    pricing = ref;
    const mine = ++asked;
    panel.innerHTML = '<h2>Finding your bill…</h2><div class="skeleton"></div><div class="skeleton short"></div>';
    try {
      const found = await api('/bills', { controlNumber: ref, priceBook: book, down: $('nbcdown').checked ? ['NBC_DIRECT'] : [] });
      if (mine !== asked) return; // a newer look-up replaced this one
      sim = found;
      compare(note);
    } catch (err) { if (mine === asked) start(err.message, ref); }
  }

  function option(o) {
    return '<label class="opt"><input type="radio" name="src" value="' + o.source + '"' + (o.source === chosen ? ' checked' : '') + '><b>' + NAMES[o.source] +
      (o.cheapest ? '<span class="tag">Lowest</span>' : '') + '</b><span class="fee">' + tzs(o.fee) + '</span><span class="sub">Fee, all included</span><span class="tot">Total ' + num(o.total) + '</span></label>';
  }

  function compare(note) {
    stop();
    const b = sim.bill;
    pricing = b.controlNumber;
    hero(b.institution, '<small>TZS</small>' + num(b.amount), b.description + ' · ' + b.payerName, 'Control number ' + group(b.controlNumber));
    const live = sim.options.filter((o) => o.available).sort((x, y) => Number(x.fee) - Number(y.fee));
    const off = sim.options.filter((o) => !o.available);
    if (!live.some((o) => o.source === chosen)) chosen = live.length ? live[0].source : null;
    const none = sim.priceBook === 'CONTRACTED'
      ? 'There are no signed prices yet. Add them in the admin console under Route planning.'
      : 'No way to pay is available right now. Try again later.';
    panel.innerHTML = '<h2>Where do you want to pay from?</h2><p class="sub">The fee is everything you pay on top of the bill.</p>' +
      (note ? '<p class="note top">' + esc(note) + '</p>' : '') +
      '<form id="f"><fieldset class="opts" aria-label="Pay from">' + live.map(option).join('') +
      off.map((o) => '<div class="opt off"><b>' + NAMES[o.source] + '</b><span class="sub">' + esc(o.reason) + '</span></div>').join('') + '</fieldset>' +
      (live.length ? '<button id="go" type="submit"></button>' : fail(none)) +
      '</form><button type="button" class="link" id="again">Pay a different bill</button>';
    $('again').addEventListener('click', () => start());
    if (!live.length) return;
    const label = () => { $('go').textContent = 'Pay ' + tzs(live.find((o) => o.source === chosen).total); };
    label();
    panel.querySelectorAll('input[name=src]').forEach((r) => r.addEventListener('change', () => { chosen = r.value; label(); }));
    $('f').addEventListener('submit', (e) => { e.preventDefault(); approve(); });
    expiry = setTimeout(() => lookup(b.controlNumber, 'We refreshed the prices because the old ones expired.'), Math.max(0, new Date(sim.quoteExpiresAt) - Date.now()));
  }

  function approve(error) {
    stop();
    const o = sim.options.find((x) => x.source === chosen);
    const bank = chosen === 'BANK_ACCOUNT';
    panel.innerHTML = '<h2>' + (bank ? 'Approve in your bank' : 'Approve on your phone') + '</h2><p class="sub">This stands in for the real ' + (bank ? 'bank' : NAMES[chosen]) + ' prompt. No PIN is needed.</p>' +
      '<div class="phone"><small>' + NAMES[chosen] + '</small><p>Pay <b>' + tzs(o.total) + '</b> to ' + esc(sim.bill.institution) + '? This includes a fee of ' + tzs(o.fee) + '.</p></div>' +
      (error ? fail(error) : '') +
      '<div class="two"><button type="button" class="ghost" id="no">Decline</button><button type="button" id="yes">Approve</button></div>';
    $('no').addEventListener('click', () => compare('You declined. Nothing was charged.'));
    $('yes').addEventListener('click', async () => {
      $('yes').disabled = $('no').disabled = true; $('yes').textContent = 'Approving…';
      try { sim = await api('/bills/' + sim.token + '/approve', { source: chosen }); progress(); }
      catch (err) {
        if (err.code === 'QUOTE_EXPIRED') return lookup(sim.bill.controlNumber, err.message);
        // The answer may have been lost on the way back, so check before offering to approve again.
        try { const now = await api('/bills/' + sim.token); if (now.status !== 'QUOTED') { sim = now; return progress(); } } catch { /* still offline */ }
        approve(err.message);
      }
    });
  }

  function rows(p) {
    const row = (k, v) => '<li><span>' + k + '</span><span>' + v + '</span></li>';
    return '<ul class="rows">' + row('Bill', tzs(sim.bill.amount)) + row('Fee', tzs(p.fee)) + row('Total paid', tzs(p.total)) + row('Paid from', NAMES[p.source]) +
      row('Control number', group(sim.bill.controlNumber)) + (p.receiptNumber ? row('Demo receipt', esc(p.receiptNumber)) : '') + '</ul>';
  }

  function progress(offline) {
    stop();
    const p = sim.payment;
    if (sim.status === 'CONFIRMED' || sim.status === 'FAILED') {
      panel.innerHTML = sim.status === 'CONFIRMED'
        ? '<div class="state"><div class="badge ok">✓</div><h2>Bill paid</h2><p class="sub">The bill issuer confirmed your payment.</p>' + rows(p) +
          (p.usedFallback ? '<p class="note">The first route turned the payment down before taking any money, so we used another one. Your fee did not change.</p>' : '') +
          '<button type="button" id="again">Pay another bill</button></div>'
        : '<div class="state"><div class="badge bad">!</div><h2>Payment not completed</h2><p class="sub">' + esc(p.failureReason) + '</p><button type="button" id="again">Start again</button></div>';
      $('again').addEventListener('click', () => start());
      return;
    }
    const note = offline ? 'No connection. We will keep checking. Please do not pay again.'
      : p.slow ? 'This is taking longer than usual. Please do not pay again. We are still checking and will show the result here.' : '';
    panel.innerHTML = '<div class="state"><div class="badge wait"><div class="spinner"></div></div><h2>Paying your bill…</h2></div>' +
      '<ol class="steps"><li class="done">You approved ' + tzs(p.total) + '</li><li class="done">Payment sent to the bill issuer</li><li class="now">Waiting for final confirmation</li></ol>' +
      (note ? '<p class="note">' + note + '</p>' : '');
    poll = setTimeout(async () => { try { sim = await api('/bills/' + sim.token); progress(); } catch { progress(true); } }, 1500);
  }

  // Settings re-price the bill being looked up or compared; they never touch an approval or a payment in progress.
  const reprice = () => { if (pricing) lookup(pricing); };
  const books = document.querySelectorAll('#books button');
  const mark = () => books.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.book === book)));
  books.forEach((b) => b.addEventListener('click', () => { book = b.dataset.book; mark(); reprice(); }));
  $('nbcdown').addEventListener('change', reprice);
  mark(); start();
})();`;

routingPageRouter.get('/assets/bill.css', (_req, res) => {
  res.type('text/css').set('Cache-Control', 'public, max-age=300').send(CSS);
});

routingPageRouter.get('/assets/bill.js', (_req, res) => {
  res.type('application/javascript').set('Cache-Control', 'public, max-age=300').send(JS);
});

routingPageRouter.get('/bill', (_req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).type('html').send(PAGE);
});

// ───────── Helpers ─────────
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ───────── Demo data (SAP-style master data) ─────────
const PORTS = ['Chennai Port', 'Mumbai Port', 'Kolkata Port', 'Kochi Port'];
const MAT = { M1: 'MCU Boards', M2: 'Li-ion Cells', M3: 'Display Panels' };
const SUP = { // port, materials, lead time (d), reliability, approved vendor, price factor
  S1: { n: 'Chennai Microtech', port: PORTS[0], mats: ['M1', 'M3'], lead: 6, rel: .92, ok: 1, px: 1 },
  S2: { n: 'Pune Electro', port: PORTS[1], mats: ['M1', 'M2'], lead: 4, rel: .90, ok: 1, px: 1.10 },
  S3: { n: 'Kolkata Circuits', port: PORTS[2], mats: ['M1', 'M3'], lead: 5, rel: .80, ok: 0, px: .95 },
  S4: { n: 'Kochi CellWorks', port: PORTS[3], mats: ['M2', 'M3'], lead: 7, rel: .88, ok: 1, px: 1 },
  S5: { n: 'Howrah Energy', port: PORTS[2], mats: ['M2'], lead: 6, rel: .78, ok: 0, px: .92 }
};
const PO = [ // purchase orders: qty, unit price, stock on hand, daily usage
  { id: '4500101', m: 'M1', s: 'S1', q: 2000, u: 1800, stock: 1600, day: 400 },
  { id: '4500102', m: 'M3', s: 'S1', q: 800,  u: 4200, stock: 3000, day: 300 },
  { id: '4500103', m: 'M2', s: 'S4', q: 5000, u: 650,  stock: 4000, day: 1000 },
  { id: '4500104', m: 'M1', s: 'S2', q: 1500, u: 1900, stock: 2400, day: 300 },
  { id: '4500105', m: 'M2', s: 'S2', q: 3000, u: 700,  stock: 3000, day: 500 }
];
const PRESETS = [
  { n: '🌀 Cyclone closes Chennai Port', src: 'Weather alert', tgt: 'p:Chennai Port', d: 7 },
  { n: '🔥 Fire at Kochi CellWorks', src: 'News feed', tgt: 's:S4', d: 14 },
  { n: '✊ Customs strike at Mumbai Port', src: 'Port alert', tgt: 'p:Mumbai Port', d: 5 }
];
const STEPS = ['Detect', 'Impact', 'Options', 'Risk & confidence', 'Decide', 'Execute', 'Verify'];
const CFG = [ // key, label, min, max, step, formatter
  ['ar', '🟢 Auto-execute if risk ≤', 0, 60, 1, v => v],
  ['cf', '…and confidence ≥', 50, 98, 1, v => v + '%'],
  ['hr', '🔴 Human-only if risk ≥', 40, 95, 1, v => v],
  ['cap', '…or impact cost ≥', 50000, 1000000, 50000, inr]
];

// ───────── State ─────────
const S = { calib: 0, cfg: { ar: 25, cf: 80, hr: 60, cap: 300000 }, items: [], hist: [], log: [], dis: null, step: -1, pre: null, busy: false };

// ───────── Core logic: impact, options, risk/confidence, autonomy ─────────
const hit = id => S.dis.port ? SUP[id].port === S.dis.port : id === S.dis.sup;
const cover = po => po.stock / po.day;                                   // days of stock left
const lossOf = (po, t) => Math.max(0, t - cover(po)) * po.day * po.u * 1.5; // lost margin while out of stock

function options(po) {
  const base = po.q * po.u, out = [], orig = SUP[po.s];
  const add = (kind, label, t, extra, rel, ok) => {
    const gap = Math.max(0, t - cover(po));
    const risk = clamp((1 - rel) * 150 + (ok ? 0 : 20) + gap * 6 + Math.min(25, extra / 20000), 3, 98);
    const conf = clamp(55 + rel * 35 - (ok ? 0 : 12) - (gap ? 6 : 0) + S.calib, 30, 98);
    out.push({ kind, label, t, extra, gap, total: extra + lossOf(po, t), risk, conf });
  };
  add('wait', `Wait for ${orig.n}`, 3 + S.dis.d, 0, orig.rel * .8, 1);
  if (!S.dis.sup) add('air', 'Expedite via air freight', 3, base * .12 + 25000, .85, 1);
  Object.entries(SUP).forEach(([id, s]) => {
    if (id !== po.s && s.mats.includes(po.m) && !hit(id))
      add('alt', `Switch to ${s.n}${s.ok ? '' : ' (unapproved)'}`, s.lead + (s.ok ? 0 : 1), Math.max(0, base * (s.px - 1)) + 8000 + (s.ok ? 0 : 15000), s.rel, s.ok);
  });
  return rank(out);
}
function rank(o) { // weighted min-max score of cost, time, risk; best option first
  const n = (k, v) => { const a = o.map(x => x[k]), lo = Math.min(...a), hi = Math.max(...a); return (v - lo) / ((hi - lo) || 1); };
  o.forEach(x => x.score = .4 * n('total', x.total) + .25 * n('t', x.t) + .35 * n('risk', x.risk));
  return o.sort((a, b) => a.score - b.score);
}
function tier(o) { // the autonomy controller
  const c = S.cfg;
  if (o.risk >= c.hr || o.total >= c.cap) return 'human';
  return o.risk <= c.ar && o.conf >= c.cf ? 'auto' : 'approve';
}
function why(it) {
  const o = it.opts[it.sel], w = it.opts.find(x => x.kind === 'wait'), c = S.cfg, t = tier(o), r = Math.round;
  const head = `${o.label} ${o.gap ? `still leaves ${o.gap}d without stock` : 'keeps production running'} (ETA ${o.t}d, impact ${inr(o.total)}); waiting would cost ${inr(w.total)}. `;
  if (t === 'auto') return head + `Risk ${r(o.risk)} ≤ ${c.ar} and confidence ${r(o.conf)}% ≥ ${c.cf}%, so it is safe to self-heal.`;
  if (t === 'human') return head + (o.total >= c.cap ? `Impact cost exceeds the ${inr(c.cap)} cap` : `Risk ${r(o.risk)} ≥ ${c.hr}`) + ', so only a human may decide.';
  return head + `Risk ${r(o.risk)} / confidence ${r(o.conf)}% is outside the auto zone, so a manager must approve.`;
}

// ───────── Execution + verification (objective 3) ─────────
function execute(it, actor) {
  const o = it.opts[it.sel], w = it.opts.find(x => x.kind === 'wait');
  const fail = Math.random() > ($('#frc').checked ? .45 : Math.min(.96, o.conf / 100 + .1));
  const t = o.t + (fail ? 1 + Math.ceil(Math.random() * 3) : 0);
  const gap = Math.max(0, t - cover(it.po));
  const extra = o.extra * (fail ? 1.25 : .95 + Math.random() * .1);
  const ok = gap <= o.gap;
  it.status = 'done'; it.actor = actor; it.tierAt = tier(o); it.res = { t, gap, extra, ok };
  S.hist.push({ tier: it.tierAt, ok, avoid: w.gap > 0 && gap === 0, save: w.total - (extra + lossOf(it.po, t)) });
  S.calib = clamp(S.calib + (ok ? 1 : -4), -10, 8); // feedback loop: outcomes tune future confidence
  S.step = 6;
  log(`${ok ? '✔' : '✘'} PO ${it.po.id}: ${actor} executed “${o.label}” — ${ok ? 'verified, target met' : 'verification failed, trust lowered'}`);
}
function sweep() {
  S.items.forEach(it => { if (it.status === 'pending' && !it.manual && tier(it.opts[it.sel]) === 'auto') execute(it, 'AI (auto)'); });
}
function log(m) { S.log.unshift(`${new Date().toLocaleTimeString()} · ${m}`); S.log = S.log.slice(0, 40); }

// ───────── Pipeline ─────────
async function run() {
  if (S.busy) return;
  S.busy = true; $('#run').disabled = true;
  const [k, v] = $('#tgt').value.split(':'), p = S.pre;
  S.dis = { port: k === 'p' ? v : null, sup: k === 's' ? v : null, d: +$('#dly').value,
            t: p ? p.n : `Manual: ${k === 'p' ? v + ' disrupted' : SUP[v].n + ' offline'}`, src: p ? p.src : 'Manual input' };
  S.items = []; S.step = 0; log(`⚠ Disruption detected — ${S.dis.t}`); render(); await sleep(500);
  S.items = PO.filter(po => hit(po.s)).map(po => ({ po, opts: options(po), sel: 0, status: 'pending' }));
  if (!S.items.length) { S.step = 1; log('No purchase orders affected — nothing to heal'); }
  else for (const s of [1, 2, 3, 4]) { S.step = s; render(); await sleep(450); }
  sweep(); S.busy = false; $('#run').disabled = false; render();
}

// ───────── Rendering ─────────
const bar = (v, c) => `<span class="bar"><i class="${c}" style="width:${v}%"></i></span>${Math.round(v)}`;
const rCls = v => v <= S.cfg.ar ? 'g' : v >= S.cfg.hr ? 'r' : 'y';
const BADGE = { auto: ['🟢 Auto-execute', 'g'], approve: ['🟡 Manager approval', 'y'], human: ['🔴 Human-only', 'r'] };

function card(it, n) {
  const o = it.opts[it.sel], pend = it.status === 'pending', t = pend ? tier(o) : it.tierAt, [bl, bc] = BADGE[t];
  const w = it.opts.find(x => x.kind === 'wait'), po = it.po;
  const rows = it.opts.map((x, i) => `<tr class="${i === it.sel ? 'sel' : ''} ${pend ? 'pick' : ''}" data-act="pick" data-i="${n}" data-o="${i}">
    <td>${i === 0 ? '⭐ ' : ''}${x.label}</td><td>${x.t}d</td><td>${inr(x.total)}</td><td>${bar(x.risk, rCls(x.risk))}</td><td>${bar(x.conf, x.conf >= S.cfg.cf ? 'g' : 'y')}</td></tr>`).join('');
  let foot = '';
  if (pend && S.step >= 4) foot = `<div class="row"><button class="btn pri" data-act="go" data-i="${n}">${t === 'human' ? 'I decide: execute selected' : 'Approve & execute'}</button><button class="btn" data-act="no" data-i="${n}">Reject</button></div>`;
  if (it.status === 'rejected') foot = '<p class="why">Rejected by a human. No action taken.</p>';
  if (it.status === 'done') { const R = it.res; foot = `<p class="why">Executed by <b>${it.actor}</b>. Verification vs. “wait”:</p><div class="res">
    <div><small>Stock-out days</small><b>${w.gap} → ${R.gap}</b></div><div><small>Delivery ETA</small><b>${w.t}d → ${R.t}d</b></div>
    <div><small>Extra cost</small><b>${inr(R.extra)}</b></div><div><small>Verdict</small><b class="${R.ok ? 'g' : 'r'}">${R.ok ? '✔ Worked' : '✘ Missed target'}</b></div></div>`; }
  return `<article class="card item ${S.step >= 4 ? t : ''}"><header><b>PO ${po.id} · ${MAT[po.m]} · ${po.q.toLocaleString('en-IN')} units</b>
    <span class="badge ${S.step >= 4 ? bc : ''}">${S.step >= 4 ? bl : 'Scoring…'}</span></header>
    <div class="scroll"><table><tr><th>Option</th><th>ETA</th><th>Impact cost</th><th>Risk</th><th>Conf.</th></tr>${rows}</table></div>
    ${S.step >= 4 && pend ? `<p class="why">🧠 ${why(it)}</p>` : ''}${foot}</article>`;
}

function render() {
  const d = S.dis;
  $('#calib').textContent = `Learned trust adjustment: ${S.calib > 0 ? '+' : ''}${S.calib} pts`;
  $('#steps').innerHTML = STEPS.map((s, i) => `<li class="${i <= S.step ? 'on' : ''}">${i + 1}. ${s}</li>`).join('');
  $('#alert').hidden = !d;
  if (d) $('#alert').innerHTML = `<b>${d.t}</b> · source: ${d.src} · delay ${d.d}d · affected suppliers: ${Object.keys(SUP).filter(hit).map(i => SUP[i].n).join(', ') || 'none'}`;

  const H = S.hist, n = H.length, au = H.filter(h => h.tier === 'auto').length;
  const K = [['Actions executed', n], ['Auto-executed', n ? Math.round(au / n * 100) + '%' : '–'],
    ['Awaiting a human', S.items.filter(i => i.status === 'pending').length], ['Stock-outs avoided', H.filter(h => h.avoid).length],
    ['Saved vs. waiting', inr(H.reduce((a, h) => a + h.save, 0))], ['Verified success', n ? Math.round(H.filter(h => h.ok).length / n * 100) + '%' : '–']];
  $('#kpis').innerHTML = K.map(([l, v]) => `<div class="kpi"><small>${l}</small><b>${v}</b></div>`).join('');

  if (S.step >= 1) $('#impact').innerHTML = S.items.length ? `<table><tr><th>PO</th><th>Material</th><th>Supplier</th><th>Qty</th><th>Stock cover</th><th>Status</th></tr>${S.items.map(({ po, opts }) => {
    const g = opts.find(x => x.kind === 'wait').gap;
    return `<tr><td>${po.id}</td><td>${MAT[po.m]}</td><td>${SUP[po.s].n}</td><td>${po.q.toLocaleString('en-IN')}</td><td>${cover(po).toFixed(1)}d</td>
    <td><span class="badge ${g ? 'r' : 'g'}">${g ? `Stock-out in ${cover(po).toFixed(1)}d (${g}d gap)` : 'Covered by stock'}</span></td></tr>`; }).join('')}</table>`
    : '<p class="why">✅ No open purchase orders depend on the affected port/supplier.</p>';
  else $('#impact').innerHTML = '<p class="why">Run a scenario to see affected orders.</p>';

  $('#items').innerHTML = S.step >= 2 ? S.items.map(card).join('') : '';
  $('#log').innerHTML = S.log.map(l => `<li>${l}</li>`).join('') || '<li>No events yet.</li>';
}

// ───────── Setup & events ─────────
function setup() {
  $('#tgt').innerHTML = `<optgroup label="Ports">${PORTS.map(p => `<option value="p:${p}">${p}</option>`).join('')}</optgroup>
    <optgroup label="Suppliers">${Object.entries(SUP).map(([i, s]) => `<option value="s:${i}">${s.n}</option>`).join('')}</optgroup>`;
  $('#scen').innerHTML = PRESETS.map((p, i) => `<button class="chip" data-act="pre" data-i="${i}">${p.n}</button>`).join('');
  $('#cfg').innerHTML = CFG.map(([k, l, a, b, s]) => `<label>${l} <b id="v_${k}"></b><input type="range" min="${a}" max="${b}" step="${s}" value="${S.cfg[k]}" data-k="${k}"></label>`).join('');
  CFG.forEach(([k, , , , , f]) => $('#v_' + k).textContent = f(S.cfg[k]));
  usePreset(0);
}
function usePreset(i) {
  S.pre = PRESETS[i]; $('#tgt').value = S.pre.tgt; $('#dly').value = S.pre.d; $('#dv').textContent = S.pre.d;
  document.querySelectorAll('.chip').forEach((c, j) => c.classList.toggle('on', j === i));
}
function manual() { S.pre = null; $('#dv').textContent = $('#dly').value; document.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const it = S.items[+b.dataset.i], a = b.dataset.act;
  if (a === 'pre') usePreset(+b.dataset.i);
  if (a === 'pick' && it.status === 'pending') { it.sel = +b.dataset.o; it.manual = true; }
  if (a === 'go') execute(it, tier(it.opts[it.sel]) === 'human' ? 'Human' : 'Manager');
  if (a === 'no') { it.status = 'rejected'; log(`✘ PO ${it.po.id}: rejected by human`); }
  render();
});
$('#tgt').onchange = manual;
$('#dly').oninput = manual;
$('#run').onclick = run;
$('#reset').onclick = () => { Object.assign(S, { items: [], hist: [], log: [], calib: 0, step: -1, dis: null }); render(); };
$('#cfg').oninput = e => {
  const k = e.target.dataset.k; if (!k) return;
  S.cfg[k] = +e.target.value; $('#v_' + k).textContent = CFG.find(c => c[0] === k)[5](S.cfg[k]);
  if (S.step >= 4) sweep();
  render();
};
setup(); render();

/* =========================================================
   Yardımcılar
   ========================================================= */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const store = { get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } }, set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} } };
const fmtTL = n => new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY',maximumFractionDigits:0}).format(n);
const pad = n => String(n).padStart(2,'0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseISO = s => { const [y,m,d] = s.slice(0,10).split('-').map(Number); return new Date(y, m-1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate()+n); return x; };
const daysBetween = (a, b) => Math.round((parseISO(iso(b)) - parseISO(iso(a))) / 864e5);
const DOW = ['Paz','Pzt','Sal','Çar','Per','Cum','Cmt'];
const DOWL = ['Pazar','Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi'];
const fmtDate = (s, o={day:'numeric',month:'short',weekday:'short'}) => parseISO(s).toLocaleDateString('tr-TR', o);
const hm = s => s && s.length > 15 ? s.slice(11,16) : '—';
const dur = m => m ? `${Math.floor(m/60)} sa ${pad(m%60)} dk` : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };

let SERVER = false, TOKEN = false, AIRLINES = {};

async function api(path, opt){ const r = await fetch(path, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || r.status), {status:r.status, body:j}); return j; }

async function checkServer(){
  try { const s = await api('/api/status'); SERVER = true; TOKEN = s.hasToken; }
  catch(e){ SERVER = false; TOKEN = false; }
  const st = $('#st');
  st.innerHTML = SERVER
    ? (TOKEN ? `<span class="dotst" style="background:var(--good)"></span><span class="txt">Canlı fiyatlar açık</span>` : `<span class="dotst" style="background:var(--warn)"></span><span class="txt">Fiyat anahtarı yok</span>`)
    : `<span class="dotst" style="background:var(--crit)"></span><span class="txt">Bağlantı yok</span>`;
  $('#noServer').style.display = SERVER ? 'none' : 'flex';
  $('#noToken').style.display = SERVER && !TOKEN ? 'flex' : 'none';
  $('#kNoToken').style.display = TOKEN ? 'none' : 'flex';
  if (SERVER && !Object.keys(AIRLINES).length) {
    try { const a = await api('/api/tp/data/tr/airlines.json'); a.forEach(x => AIRLINES[x.code] = { name: x.name || x.name_translations?.en || x.code, low: x.is_lowcost }); } catch(e){}
  }
}

/* =========================================================
   Sekmeler ve ayarlar
   ========================================================= */
let activeView = 'ara';
$$('.tab').forEach(b => b.onclick = () => showView(b.dataset.v));
function showView(v){
  activeView = v;
  $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  store.set('ua.view', v);
  if (v === 'radar') radarStart(); else radarStop();
  if (v === 'kampanya') loadCampaigns();
  window.scrollTo(0, 0);
  window.viewHook && viewHook(v);
}
$('#openSettings2').onclick = e => { e.preventDefault(); showView('ayarlar'); };
$('#tokSave').onclick = async () => {
  try {
    // Uygulamada anahtar yerel köprüyle cihaza kaydedilir; tarayıcıda (eski yerel sunucu) /api/settings kullanılır
    if (window.Android) { if (!Android.setToken($('#tokIn').value)) throw new Error('Geçersiz anahtar biçimi'); }
    else await api('/api/settings', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({travelpayoutsToken: $('#tokIn').value})});
    $('#tokIn').value = ''; $('#tokMsg').textContent = '✓ Kaydedildi.'; campLoadedFor = null; await checkServer(); window.viewHook && viewHook('ayarlar'); }
  catch(e){ $('#tokMsg').textContent = 'Kaydedilemedi: ' + e.message; }
};

/* =========================================================
   Havalimanı / şehir otomatik tamamlama (Travelpayouts, anahtarsız)
   ========================================================= */
function autocomplete(input, onPick){
  const list = input.parentElement.querySelector('.ac-list');
  let items = [], sel = -1, timer;
  input.addEventListener('input', () => {
    clearTimeout(timer); input.dataset.code = '';
    const q = input.value.trim(); if (q.length < 2) { list.style.display = 'none'; return; }
    timer = setTimeout(async () => {
      try {
        const r = await fetch(`https://autocomplete.travelpayouts.com/places2?term=${encodeURIComponent(q)}&locale=tr&types[]=city&types[]=airport`);
        items = (await r.json()).slice(0, 8);
        sel = -1;
        list.innerHTML = items.map((p,i) => `<div data-i="${i}"><span>${p.type === 'airport' ? '🛫 ' : '🏙️ '}${esc(p.name)}<span class="muted">${p.type === 'airport' && p.city_name ? ' · ' + esc(p.city_name) : ''} · ${esc(p.country_name)}</span></span><span class="code">${esc(p.code)}</span></div>`).join('');
        list.style.display = items.length ? 'block' : 'none';
        list.querySelectorAll('div[data-i]').forEach(d => d.onmousedown = e => { e.preventDefault(); pick(+d.dataset.i); });
      } catch(e){ list.style.display = 'none'; }
    }, 220);
  });
  input.addEventListener('keydown', e => {
    if (list.style.display !== 'block') return;
    const rows = list.querySelectorAll('div[data-i]');
    if (e.key === 'ArrowDown') { sel = Math.min(rows.length-1, sel+1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel-1); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel < 0 ? 0 : sel); return; }
    else if (e.key === 'Escape') { list.style.display = 'none'; return; }
    rows.forEach((r,i) => r.classList.toggle('sel', i === sel));
  });
  input.addEventListener('blur', () => setTimeout(() => list.style.display = 'none', 150));
  function pick(i){ const p = items[i]; if (!p) return; setPlace(input, {code:p.code, name:p.name, country:p.country_code, lat:p.coordinates?.lat, lon:p.coordinates?.lon}); list.style.display = 'none'; input.blur(); onPick && onPick(); }
}
function setPlace(input, p){ input.value = `${p.name} (${p.code})`; input.dataset.code = p.code; input.dataset.name = p.name; input.dataset.country = p.country || ''; input.dataset.lat = p.lat ?? ''; input.dataset.lon = p.lon ?? ''; }
function getPlace(input){
  if (input.dataset.code) return {code: input.dataset.code, name: input.dataset.name, country: input.dataset.country, lat: input.dataset.lat ? +input.dataset.lat : null, lon: input.dataset.lon ? +input.dataset.lon : null};
  const m = input.value.match(/\b([A-Za-z]{3})\b\)?\s*$/); return m ? {code: m[1].toUpperCase(), name: m[1].toUpperCase(), country:''} : null;
}
autocomplete($('#from')); autocomplete($('#to')); autocomplete($('#kfrom'), () => loadCampaigns(true));

/* =========================================================
   Form durumu
   ========================================================= */
const segVal = id => $(`#${id} .on`).dataset.v;
$$('.seg').forEach(s => s.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  s.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  if (s.id === 'trip') updateTrip();
  if (s.id === 'sort' || s.id === 'stops') renderResults();
}));
$('#tod').onchange = () => renderResults();
function updateTrip(){ const ow = segVal('trip') === 'ow'; $('#ret').disabled = ow; $('#ret').style.opacity = ow ? .4 : 1; $('#owl').textContent = ow ? '(tek yön)' : ''; }
$('#swap').onclick = () => {
  const a = $('#from'), b = $('#to'); const pa = {...a.dataset, v:a.value}, pb = {...b.dataset, v:b.value};
  a.value = pb.v; b.value = pa.v; ['code','name','country','lat','lon'].forEach(k => { a.dataset[k] = pb[k] || ''; b.dataset[k] = pa[k] || ''; });
};
$('#dep').addEventListener('change', () => { if ($('#ret').value && $('#ret').value < $('#dep').value) $('#ret').value = iso(addDays(parseISO($('#dep').value), 7)); });
// varsayılanlar
setPlace($('#from'), {code:'IST', name:'İstanbul', country:'TR', lat:41.01, lon:28.95});
setPlace($('#kfrom'), {code:'IST', name:'İstanbul', country:'TR', lat:41.01, lon:28.95});
$('#dep').value = iso(addDays(today(), 30)); $('#ret').value = iso(addDays(today(), 37));
$('#dep').min = $('#ret').min = iso(today());

/* =========================================================
   Son aramalar ve fiyat takibi (yalnızca bu tarayıcıda)
   ========================================================= */
function renderRecent(){
  const r = store.get('ua.recent', []);
  $('#recent').innerHTML = r.length ? '<span class="muted" style="align-self:center">Son aramalar:</span>' + r.map((s,i) =>
    `<span class="chip" data-i="${i}">${esc(s.from.code)} → ${esc(s.to.code)} · ${fmtDate(s.dep,{day:'numeric',month:'short'})}${s.best ? ' · ' + fmtTL(s.best) : ''}<span class="x" data-del="${i}">✕</span></span>`).join('') : '';
  $$('#recent .chip').forEach(c => c.onclick = e => {
    const all = store.get('ua.recent', []);
    if (e.target.dataset.del !== undefined) { all.splice(+e.target.dataset.del, 1); store.set('ua.recent', all); renderRecent(); return; }
    const s = all[+c.dataset.i]; setPlace($('#from'), s.from); setPlace($('#to'), s.to); $('#dep').value = s.dep; $('#ret').value = s.ret || '';
    $$('#trip button').forEach(b => b.classList.toggle('on', b.dataset.v === (s.ret ? 'rt' : 'ow'))); updateTrip(); search();
  });
}
function saveRecent(q, best){
  const all = store.get('ua.recent', []);
  const key = `${q.from.code}-${q.to.code}-${q.dep}-${q.ret||''}`;
  const prev = all.find(s => `${s.from.code}-${s.to.code}-${s.dep}-${s.ret||''}` === key);
  const out = [{from:q.from, to:q.to, dep:q.dep, ret:q.ret, best, prevBest: prev ? prev.best : null, at: Date.now()}, ...all.filter(s => s !== prev)].slice(0, 8);
  store.set('ua.recent', out); renderRecent();
  return prev;
}
renderRecent();

/* =========================================================
   Yoğun dönemler (Türkiye) — bayram tarihleri tahminidir
   ========================================================= */
const PEAKS = [
  ['2026-12-24','2027-01-03','Yılbaşı tatili','Avrupa ve kayak rotalarında talep zirvede.'],
  ['2027-01-16','2027-01-31','Yarıyıl (sömestr) tatili','Okullar tatilde; yurtiçi ve yakın yurtdışı rotalar pahalanır. (tahmini)'],
  ['2027-03-08','2027-03-14','Ramazan Bayramı','Gurbetçi ve tatil trafiği yoğun. (tahmini tarih)'],
  ['2027-04-21','2027-04-25','23 Nisan uzun hafta sonu','Kısa tatil rotaları dolabilir.'],
  ['2027-05-14','2027-05-23','Kurban Bayramı','Yılın en yoğun dönemlerinden; erken alın. (tahmini tarih)'],
  ['2027-06-19','2027-09-12','Yaz okul tatili','Sahil ve gurbetçi rotalarında fiyatlar yüksek. (tahmini)'],
  ['2027-10-27','2027-11-01','29 Ekim uzun hafta sonu','Kısa şehir kaçamakları talep görür.'],
  ['2027-12-24','2028-01-03','Yılbaşı tatili','Avrupa ve kayak rotalarında talep zirvede.']
];
const peakHits = (a, b) => PEAKS.filter(p => !(b < p[0] || a > p[1]));

/* =========================================================
   ARAMA
   ========================================================= */
let Q = null, OFFERS = [], CAL = {}, SHOWN = [];
$('#go').onclick = () => search();
[$('#from'), $('#to')].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter' && i.parentElement.querySelector('.ac-list').style.display !== 'block') search(); }));

async function search(depOverride){
  const from = getPlace($('#from')), to = getPlace($('#to'));
  if (!from || !to) { flash('Lütfen kalkış ve varış noktasını listeden seçin.'); return; }
  if (from.code === to.code) { flash('Kalkış ve varış aynı olamaz.'); return; }
  if (depOverride) $('#dep').value = depOverride;
  const rt = segVal('trip') === 'rt';
  if (rt && (!$('#ret').value || $('#ret').value < $('#dep').value)) $('#ret').value = iso(addDays(parseISO($('#dep').value), 7));
  Q = { from, to, dep: $('#dep').value, ret: rt ? $('#ret').value : null, flex: +segVal('flex'), pax: +$('#pax').value };
  renderLinks();
  $('#sortbar').style.display = 'none'; $('#calWrap').style.display = 'none'; $('#resHead').innerHTML = '';
  OFFERS = []; CAL = {};

  if (!SERVER || !TOKEN) {
    $('#results').innerHTML = `<div class="card empty">🔗 Canlı fiyatlar kapalı olduğu için aşağıda her tarih için hazır arama bağlantıları var.<br><span class="muted">Ayarlar'dan ücretsiz Travelpayouts anahtarı eklerseniz fiyatlar burada sıralı listelenir.</span></div>`;
    renderTips(); saveRecent(Q, null); return;
  }
  $('#results').innerHTML = `<div class="card empty"><div class="spin"></div>${esc(from.name)} → ${esc(to.name)} için fiyatlar aranıyor…</div>`;

  try {
    const d0 = addDays(parseISO(Q.dep), -Q.flex), d1 = addDays(parseISO(Q.dep), Q.flex);
    const months = [...new Set([iso(d0).slice(0,7), iso(d1).slice(0,7), Q.dep.slice(0,7)])];
    const base = `origin=${from.code}&destination=${to.code}&currency=try&market=tr&sorting=price&limit=1000&one_way=${!Q.ret}`;
    const reqs = [];
    months.forEach(m => {
      reqs.push(api(`/api/tp/aviasales/v3/prices_for_dates?${base}&departure_at=${m}&direct=false`));
      reqs.push(api(`/api/tp/aviasales/v3/prices_for_dates?${base}&departure_at=${m}&direct=true`));
    });
    // takvim: gidiş tarihinin ayı ve bir sonraki ay
    const nextM = iso(new Date(parseISO(Q.dep).getFullYear(), parseISO(Q.dep).getMonth()+1, 1)).slice(0,7);
    const calReqs = [...new Set([...months, nextM])].map(m => api(`/api/tp/aviasales/v3/grouped_prices?origin=${from.code}&destination=${to.code}&currency=try&market=tr&group_by=departure_at&departure_at=${m}&one_way=${!Q.ret}`).catch(() => null));
    const [res, cal] = await Promise.all([Promise.allSettled(reqs), Promise.all(calReqs)]);
    const seen = new Set();
    res.forEach(r => { if (r.status === 'fulfilled') (r.value.data || []).forEach(t => {
      const k = [t.airline, t.flight_number, t.departure_at, t.return_at, t.price].join('|'); if (seen.has(k)) return; seen.add(k); OFFERS.push(t); }); });
    cal.forEach(c => { if (c && c.data) Object.entries(c.data).forEach(([d, t]) => { if (!CAL[d] || t.price < CAL[d].price) CAL[d] = t; }); });
    const failed = res.filter(r => r.status === 'rejected');
    if (failed.length === res.length) throw failed[0].reason;
  } catch(e) {
    const msg = e.status === 401 ? 'API anahtarı geçersiz görünüyor. Ayarlar\'dan kontrol edin.' : 'Fiyat servisine ulaşılamadı: ' + esc(e.message);
    $('#results').innerHTML = `<div class="card empty">⚠️ ${msg}<br><span class="muted">Aşağıdaki bağlantılarla aramaya devam edebilirsiniz.</span></div>`;
    renderTips(); return;
  }
  renderCalendar(); renderResults(true);
}
function flash(m){ $('#results').innerHTML = `<div class="card empty">⚠️ ${esc(m)}</div>`; }

/* ---------- filtreleme ---------- */
function inWindow(t){
  const d = t.departure_at.slice(0,10), lo = iso(addDays(parseISO(Q.dep), -Q.flex)), hi = iso(addDays(parseISO(Q.dep), Q.flex));
  if (d < lo || d > hi) return false;
  if (Q.ret) { if (!t.return_at) return false; const r = t.return_at.slice(0,10), rlo = iso(addDays(parseISO(Q.ret), -Q.flex)), rhi = iso(addDays(parseISO(Q.ret), Q.flex)); if (r < rlo || r > rhi || r < d) return false; }
  else if (t.return_at) return false;
  return true;
}
const isDirect = t => (t.transfers || 0) === 0 && (!Q.ret || (t.return_transfers || 0) === 0);
const todOf = t => { const h = +t.departure_at.slice(11,13); return h < 5 ? 'n' : h < 12 ? 'm' : h < 18 ? 'a' : 'e'; };
const TODN = {m:'sabah', a:'öğleden sonra', e:'akşam', n:'gece'};
function filtered(){
  const st = segVal('stops'), tod = $('#tod').value;
  return OFFERS.filter(inWindow).filter(t => st === 'all' || (st === 'direct' ? isDirect(t) : !isDirect(t))).filter(t => tod === 'any' || todOf(t) === tod);
}

/* ---------- sonuçlar ---------- */
function airlineName(c){ return AIRLINES[c]?.name || c; }
function renderResults(first){
  if (!Q || !OFFERS.length && !first) return;
  const all = OFFERS.filter(inWindow), list = filtered();
  const so = segVal('sort');
  list.sort(so === 'price' ? (a,b) => a.price - b.price : so === 'dur' ? (a,b) => (a.duration_to||a.duration||1e9) - (b.duration_to||b.duration||1e9) : (a,b) => a.departure_at.localeCompare(b.departure_at));
  const mult = Q.pax;
  // özet kartları
  const cheapest = [...all].sort((a,b) => a.price - b.price)[0];
  const cheapDirect = all.filter(isDirect).sort((a,b) => a.price - b.price)[0];
  const fastest = [...all].sort((a,b) => (a.duration_to||a.duration||1e9) - (b.duration_to||b.duration||1e9))[0];
  const avg = all.length ? Math.round(all.reduce((s,t) => s + t.price, 0) / all.length) : 0;
  $('#resHead').innerHTML = all.length ? `<div class="kpis">
    <div class="kpi"><div class="l">EN UCUZ</div><div class="v">${fmtTL(cheapest.price*mult)}</div><div class="s">${fmtDate(cheapest.departure_at)} · ${esc(airlineName(cheapest.airline))}</div></div>
    <div class="kpi"><div class="l">EN UCUZ AKTARMASIZ</div><div class="v">${cheapDirect ? fmtTL(cheapDirect.price*mult) : '—'}</div><div class="s">${cheapDirect ? fmtDate(cheapDirect.departure_at) + ' · ' + esc(airlineName(cheapDirect.airline)) : 'Bulunamadı'}</div></div>
    <div class="kpi"><div class="l">EN HIZLI</div><div class="v">${dur(fastest.duration_to||fastest.duration)}</div><div class="s">${fmtTL(fastest.price*mult)} · ${esc(airlineName(fastest.airline))}</div></div>
    <div class="kpi"><div class="l">ORTALAMA</div><div class="v">${fmtTL(avg*mult)}</div><div class="s">${all.length} seçenek · ${mult} yolcu</div></div></div>` : '';
  $('#sortbar').style.display = all.length ? 'flex' : 'none';
  $('#resCount').textContent = `${list.length} uçuş · fiyatlar ${mult > 1 ? mult + ' yolcu için toplam' : 'kişi başı'} · ${Q.ret ? 'gidiş-dönüş' : 'tek yön'}`;
  if (!list.length) {
    $('#results').innerHTML = `<div class="card empty">${all.length ? 'Seçtiğin filtrelere uyan uçuş yok. Aktarma veya saat filtresini gevşetmeyi dene.' : 'Bu tarihler için önbellekte fiyat bulunamadı. Esnekliği artırmayı ya da aşağıdaki bağlantılarla canlı aramayı dene.'}</div>`;
  } else {
    SHOWN = list.slice(0, 60);
    $('#results').innerHTML = SHOWN.map((t,i) => {
      const tr = t.transfers || 0, rtr = t.return_transfers || 0;
      const badge = n => n === 0 ? '<span class="badge b-direct">Aktarmasız</span>' : `<span class="badge b-tr">${n} aktarma</span>`;
      const back = Q.ret && t.return_at ? `<div class="leg" style="margin-top:8px"><div><div class="t">${hm(t.return_at)}</div><div class="c">${fmtDate(t.return_at)}</div></div><div class="line">${dur(t.duration_back)}<hr>${badge(rtr)}</div><div><div class="t">⟵</div><div class="c">${esc(Q.to.code)} → ${esc(Q.from.code)}</div></div></div>` : '';
      const link = t.link ? `https://www.aviasales.com${t.link}` : '#';
      const isBest = t === cheapest;
      return `<div class="row" style="animation-delay:${Math.min(i,15)*30}ms${isBest ? ';border-color:var(--good)' : ''}">
        <img src="https://pics.avs.io/80/80/${esc(t.airline)}.png" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
        <div><div class="al">${esc(airlineName(t.airline))} ${isBest ? '<span class="badge b-direct">En ucuz</span>' : ''}</div><div class="fn">${esc(t.airline)}${esc(t.flight_number)} · ${esc(t.origin_airport)} → ${esc(t.destination_airport)}</div>${t.gate ? `<div class="fn">Satıcı: ${esc(t.gate)}</div>` : ''}</div>
        <div><div class="leg"><div><div class="t">${hm(t.departure_at)}</div><div class="c">${fmtDate(t.departure_at)}</div></div><div class="line">${dur(t.duration_to || t.duration)}<hr>${badge(tr)}</div><div><div class="t">⟶</div><div class="c">${esc(Q.from.code)} → ${esc(Q.to.code)}</div></div></div>${back}</div>
        <div class="price"><div class="p">${fmtTL(t.price*mult)}</div><div class="rowact"><button class="btn sm ic" data-act="trip" data-i="${i}" title="Yolculuklarıma ekle" aria-label="Yolculuklarıma ekle">🧳</button><button class="btn sm ic" data-act="share" data-i="${i}" title="Paylaş" aria-label="Paylaş">📤</button><a class="btn sm primary" href="${esc(link)}" target="_blank" rel="noopener">Bileti gör ↗</a></div></div>
      </div>`; }).join('');
  }
  if (first) { const prev = saveRecent(Q, cheapest ? cheapest.price : null); Q.prevBest = prev ? prev.best : null; }
  renderTips();
}

/* ---------- fiyat takvimi (tek ton mavi: koyu = ucuz) ---------- */
const RAMP = ['#cde2fb','#9ec5f4','#6da7ec','#3987e5','#256abf','#184f95','#0d366b'];
function renderCalendar(){
  const days = Object.keys(CAL).sort(); if (!days.length) return;
  const start = iso(addDays(parseISO(Q.dep), -10)), end = iso(addDays(parseISO(Q.dep), 20));
  const range = []; for (let d = parseISO(start < iso(today()) ? iso(today()) : start); iso(d) <= end; d = addDays(d,1)) range.push(iso(d));
  const ps = range.map(d => CAL[d]?.price).filter(Boolean), mn = Math.min(...ps), mx = Math.max(...ps);
  $('#cal').innerHTML = range.map(d => {
    const t = CAL[d]; const dt = parseISO(d);
    if (!t) return `<div class="day none ${d === Q.dep ? 'sel' : ''}" data-d="${d}"><div class="dw">${DOW[dt.getDay()]}</div><div class="dd">${dt.getDate()}</div><div class="dp">—</div></div>`;
    const k = mx === mn ? 3 : Math.round((1 - (t.price - mn) / (mx - mn)) * 6);
    const ink = k >= 3 ? '#fff' : '#0b0b0b';
    return `<div class="day ${d === Q.dep ? 'sel' : ''}" data-d="${d}" title="${fmtDate(d,{weekday:'long',day:'numeric',month:'long'})}: ${fmtTL(t.price)}${t.return_at ? ' · dönüş ' + fmtDate(t.return_at,{day:'numeric',month:'long'}) : ''}${(t.transfers||0) === 0 ? ' · aktarmasız' : ''}" style="background:${RAMP[k]};color:${ink}"><div class="dw">${DOW[dt.getDay()]}</div><div class="dd">${dt.getDate()}</div><div class="dp">${Math.round(t.price/100)/10}B</div></div>`;
  }).join('');
  $('#calWrap').style.display = 'block';
  $('#calWrap h3').textContent = Q.ret ? 'Yakın tarihlerde en düşük gidiş-dönüş fiyatları' : 'Yakın tarihlerde en düşük tek yön fiyatları';
  $('#calWrap .muted').textContent = Q.ret ? 'Gidiş gününe göre · dönüş tarihi değişebilir · koyu = ucuz' : 'Güne dokununca o tarihe göre aranır · koyu = ucuz';
  $$('#cal .day').forEach(el => el.onclick = () => { if (Q.ret) { const len = daysBetween(parseISO(Q.dep), parseISO(Q.ret)); $('#ret').value = iso(addDays(parseISO(el.dataset.d), len)); } search(el.dataset.d); });
  const sel = $('#cal .sel'); sel && sel.scrollIntoView({inline:'center', block:'nearest'});
}

/* ---------- hazır arama bağlantıları ---------- */
function renderLinks(){
  const lo = -Q.flex, hi = Q.flex, rows = [];
  const len = Q.ret ? daysBetween(parseISO(Q.dep), parseISO(Q.ret)) : 0;
  for (let i = lo; i <= hi; i++) {
    const d = addDays(parseISO(Q.dep), i); if (d < today()) continue;
    const r = Q.ret ? addDays(d, len) : null;
    const D = iso(d), R = r ? iso(r) : null;
    const yymmdd = x => x.slice(2).replace(/-/g,''), ddmm = x => x.slice(8,10) + x.slice(5,7);
    const g = `https://www.google.com/travel/flights?hl=tr&curr=TRY&q=${encodeURIComponent(`Flights from ${Q.from.code} to ${Q.to.code} on ${D}${R ? ' returning ' + R : ' one way'} ${Q.pax} adults`)}`;
    const sky = `https://www.skyscanner.com.tr/transport/flights/${Q.from.code.toLowerCase()}/${Q.to.code.toLowerCase()}/${yymmdd(D)}/${R ? yymmdd(R) + '/' : ''}?adultsv2=${Q.pax}&cabinclass=economy&rtn=${R ? 1 : 0}`;
    const kayak = `https://www.kayak.com.tr/flights/${Q.from.code}-${Q.to.code}/${D}${R ? '/' + R : ''}/${Q.pax}adults?sort=price_a`;
    const avs = `https://www.aviasales.com/search/${Q.from.code}${ddmm(D)}${Q.to.code}${R ? ddmm(R) : ''}${Q.pax}`;
    rows.push(`<div class="lrow"><span><b>${fmtDate(D,{weekday:'short',day:'numeric',month:'short'})}</b>${R ? ' → ' + fmtDate(R,{day:'numeric',month:'short'}) : ''}${i === 0 ? ' <span class="badge b-direct">seçili</span>' : ''}</span>
      <span class="ls"><a href="${g}" target="_blank" rel="noopener">Google Flights</a><a href="${sky}" target="_blank" rel="noopener">Skyscanner</a><a href="${kayak}" target="_blank" rel="noopener">Kayak</a><a href="${avs}" target="_blank" rel="noopener">Aviasales</a></span></div>`);
  }
  $('#links').innerHTML = rows.join(''); $('#linksWrap').style.display = 'block';
}

/* ---------- akıllı tavsiyeler ---------- */
function renderTips(){
  if (!Q) return;
  const tips = [], add = (i, t, p) => tips.push(`<div class="tip" style="animation-delay:${tips.length*70}ms"><span class="i">${i}</span><div><b>${t}</b><p>${p}</p></div></div>`);
  const dep = parseISO(Q.dep), until = daysBetween(today(), dep);
  const domestic = Q.from.country === 'TR' && Q.to.country === 'TR';
  const [lo, hi] = domestic ? [21, 60] : [45, 120];
  const all = OFFERS.length ? OFFERS.filter(inWindow) : [];
  const cheapest = [...all].sort((a,b) => a.price - b.price)[0];

  // 1) fiyat takibi
  if (Q.prevBest && cheapest) {
    const diff = cheapest.price - Q.prevBest;
    if (Math.abs(diff) >= 1) add(diff < 0 ? '📉' : '📈', diff < 0 ? `Fiyat düştü: ${fmtTL(-diff)} daha ucuz` : `Fiyat yükseldi: +${fmtTL(diff)}`, `Bu rotayı önceki aramanda en düşük ${fmtTL(Q.prevBest)} görmüştün. ${diff < 0 ? 'Almak için iyi bir an olabilir.' : 'Esnek tarih ya da farklı saatleri denemeye değer.'}`);
  }
  // 2) takvime göre daha ucuz yakın gün
  const calDays = Object.entries(CAL).filter(([d]) => Math.abs(daysBetween(dep, parseISO(d))) <= 7 && d >= iso(today()));
  if (calDays.length) {
    const best = calDays.sort((a,b) => a[1].price - b[1].price)[0];
    const cur = CAL[Q.dep];
    if (best[0] !== Q.dep && (!cur || best[1].price < cur.price * 0.93)) {
      add('📅', `${fmtDate(best[0],{weekday:'long',day:'numeric',month:'long'})} daha ucuz`, cur ? `Seçtiğin günün en düşüğü ${fmtTL(cur.price)}, o gün ${fmtTL(best[1].price)}: yaklaşık <b>%${Math.round((1 - best[1].price/cur.price)*100)}</b> tasarruf. Takvimden güne tıklayıp arayabilirsin.` : `±7 gün içindeki en düşük fiyat ${fmtTL(best[1].price)}. Takvimden güne tıklayıp arayabilirsin.`);
    } else if (cur) add('✅', 'Seçtiğin tarih iyi', `Yakın günler arasında seçtiğin tarih zaten en uygun fiyatlılardan (${fmtTL(cur.price)}).`);
    // en ucuz haftanın günü
    const byDow = {}; Object.entries(CAL).forEach(([d,t]) => { const w = parseISO(d).getDay(); (byDow[w] = byDow[w] || []).push(t.price); });
    const avgDow = Object.entries(byDow).filter(([,v]) => v.length >= 2).map(([w,v]) => [+w, v.reduce((a,b)=>a+b,0)/v.length]).sort((a,b) => a[1]-b[1]);
    if (avgDow.length >= 4) add('🗓️', `Bu rotada en ucuz gün: ${DOWL[avgDow[0][0]]}`, `Ortalama ${fmtTL(avgDow[0][1])}; en pahalı gün ${DOWL[avgDow.at(-1)[0]]} (${fmtTL(avgDow.at(-1)[1])}).`);
  }
  // 3) aktarmasız primi
  if (all.length) {
    const d = all.filter(isDirect).sort((a,b) => a.price - b.price)[0], c = all.filter(t => !isDirect(t)).sort((a,b) => a.price - b.price)[0];
    if (d && c) {
      const prem = (d.price - c.price) / c.price;
      if (prem <= 0) add('🛫', 'Aktarmasız uçuş zaten en ucuz', `Aktarmasız ${fmtTL(d.price)}, aktarmalı en ucuz ${fmtTL(c.price)}. Aktarmalıyı seçmek için bir neden yok.`);
      else if (prem < 0.15) add('🛫', 'Aktarmasız için küçük bir fark', `Aktarmasız uçuş yalnızca <b>%${Math.round(prem*100)}</b> (${fmtTL(d.price - c.price)}) daha pahalı. Zaman kazancı için aktarmasızı tercih et.`);
      else add('🔁', 'Aktarmalı ciddi tasarruf sağlıyor', `Aktarmalı en ucuz ${fmtTL(c.price)}, aktarmasız ${fmtTL(d.price)}: %${Math.round(prem*100)} fark. Aktarma süresinin 1,5 saatten kısa olmamasına dikkat et.`);
    } else if (d && !c) add('🛫', 'Bu tarihlerde yalnızca aktarmasız seçenek var', `En ucuz ${fmtTL(d.price)}.`);
    else if (c && !d) add('🔁', 'Önbellekte aktarmasız uçuş yok', 'Rota direkt uçuş içermiyor olabilir; havayolunun sitesinden de kontrol et.');
    // 4) saat dilimi
    const byT = {}; all.forEach(t => { const k = todOf(t); (byT[k] = byT[k] || []).push(t.price); });
    const tr = Object.entries(byT).map(([k,v]) => [k, Math.min(...v)]).sort((a,b) => a[1]-b[1]);
    if (tr.length >= 2) add('🕐', `En ucuz kalkış saati: ${TODN[tr[0][0]]}`, `${TODN[tr[0][0]][0].toLocaleUpperCase('tr-TR') + TODN[tr[0][0]].slice(1)} uçuşlarında en düşük fiyat ${fmtTL(tr[0][1])}, ${TODN[tr.at(-1)[0]]} uçuşlarında ise ${fmtTL(tr.at(-1)[1])}.`);
    // 5) ay ortalamasına göre
    const mp = Object.values(CAL).map(t => t.price).sort((a,b) => a-b);
    if (mp.length >= 8 && cheapest) {
      const med = mp[Math.floor(mp.length/2)], r = cheapest.price / med;
      if (r < 0.85) add('🔥', 'Fırsat fiyatı', `Bulunan en ucuz bilet bu dönemin ortanca fiyatından <b>%${Math.round((1-r)*100)}</b> düşük. Önbellek fiyatları hızla değişir; uygunsa beklemeden al.`);
      else if (r > 1.15) add('⏳', 'Fiyatlar ortalamanın üstünde', `Bu tarihler dönemin ortancasından %${Math.round((r-1)*100)} pahalı. Tarih esnekliği ya da fiyat takibi önerilir.`);
    }
  }
  // 6) alım zamanlaması
  if (until <= 7) add('⚡', 'Son dakika', `Uçuşa ${until} gün var. Fiyatlar son haftada genelde hızla yükselir; uygun bir seçenek bulduysan bekleme.`);
  else if (until < lo) add('⏰', 'İdeal alım aralığının sonundasın', `${domestic ? 'Yurtiçi' : 'Yurtdışı'} uçuşlarda biletler çoğunlukla kalkıştan ${lo}–${hi} gün önce en uygundur. ${until} gün kaldı; fazla beklemek fiyatı artırabilir.`);
  else if (until <= hi) add('🎯', 'Tam zamanı', `${domestic ? 'Yurtiçi' : 'Yurtdışı'} uçuşlar için en uygun alım aralığı (kalkıştan ${lo}–${hi} gün önce) içindesin.`);
  else add('🧘', 'Acele etme', `Kalkışa ${until} gün var. ${domestic ? 'Yurtiçi' : 'Yurtdışı'} uçuşlarda fiyatlar genelde ${hi} günden yakın dönemde iner; aramayı tekrarlayarak fiyatı takip et (son aramalar listesinde değişimi görürsün).`);
  // 7) yoğun dönem
  const hit = peakHits(iso(addDays(dep, -Q.flex)), Q.ret || iso(addDays(dep, Q.flex)));
  hit.forEach(p => add('🎉', `${p[2]} dönemine denk geliyor`, `${fmtDate(p[0],{day:'numeric',month:'long'})} – ${fmtDate(p[1],{day:'numeric',month:'long'})}. ${p[3]}`));
  // 8) genel ipuçları
  if (!all.length) {
    add('🗓️', 'Hafta ortası genelde daha ucuz', 'Salı, çarşamba ve cumartesi kalkışları çoğu rotada cuma ve pazara göre daha uygundur.');
    add('🌙', 'Erken sabah ve gece uçuşları', 'İlk sabah ve geç saat uçuşları talep düşük olduğu için genellikle daha ucuzdur ve rötar riski de azdır.');
  }
  add('🎒', 'Toplam maliyeti karşılaştır', 'Düşük maliyetli havayollarında bagaj ve koltuk seçimi ücretlidir. Fiyatları bagaj dahil karşılaştır; "Bileti gör" bağlantısında güncel fiyatı mutlaka doğrula.');
  $('#tips').innerHTML = tips.join('');
  window.afterTips && afterTips();
}

/* =========================================================
   KAMPANYALAR
   ========================================================= */
let CITIES = null, campLoadedFor = null;
const AIRLINE_PAGES = [
  ['TK','Türk Hava Yolları','https://www.turkishairlines.com/tr-tr/kampanyalar/','Kampanyalar ve Miles&Smiles fırsatları'],
  ['PC','Pegasus','https://www.flypgs.com/kampanyalar','Dönemsel indirimler ve BolPuan fırsatları'],
  ['VF','AJet','https://ajet.com/tr/kampanyalar','Yurtiçi ve yurtdışı uygun fiyat kampanyaları'],
  ['XQ','SunExpress','https://www.sunexpress.com/','Akdeniz ve Avrupa rotaları'],
  ['XC','Corendon Airlines','https://www.corendonairlines.com/','Tatil ve Avrupa uçuşları'],
  ['W6','Wizz Air','https://wizzair.com/','Avrupa düşük maliyetli fırsatları'],
  ['J2','AZAL','https://www.azal.az/','Bakü uçuşları'],
  ['QR','Qatar Airways','https://www.qatarairways.com/','Körfez ve aktarmalı uzak rotalar'],
  ['EK','Emirates','https://www.emirates.com/','Dubai aktarmalı uzak rotalar']
];
function renderStatic(){
  $('#airlinePages').innerHTML = AIRLINE_PAGES.map((a,i) => `<a class="deal" href="${a[2]}" target="_blank" rel="noopener" style="animation-delay:${i*40}ms"><div style="display:flex;gap:10px;align-items:center"><img src="https://pics.avs.io/80/80/${a[0]}.png" alt="" style="width:36px;height:36px;border-radius:8px;background:#fff;object-fit:contain"><div class="city">${a[1]}</div></div><div class="meta">${a[3]}</div><div class="meta" style="color:var(--accent-2)">Siteye git ↗</div></a>`).join('');
  const now = iso(today());
  $('#peaks').innerHTML = PEAKS.filter(p => p[1] >= now).slice(0, 6).map((p,i) => {
    const d = daysBetween(today(), parseISO(p[0]));
    return `<div class="deal" style="animation-delay:${i*40}ms"><div class="city">🎉 ${p[2]}</div><div class="meta">${fmtDate(p[0],{day:'numeric',month:'long',year:'numeric'})} – ${fmtDate(p[1],{day:'numeric',month:'long'})}</div><div style="font-size:13px;color:var(--ink-2)">${p[3]}</div><div class="meta" style="color:${d <= 45 ? 'var(--warn)' : 'var(--accent-2)'}">${d > 0 ? d + ' gün sonra' : 'Şu an'}${d > 0 && d <= 45 ? ' · biletini şimdi al' : ''}</div></div>`; }).join('');
}
renderStatic();
async function cityName(code){
  // Tek bir indirme: aynı anda gelen çağrılar aynı sözü (promise) bekler; hata olursa sonraki çağrı yeniden dener
  if (!CITIES) CITIES = api('/api/tp/data/tr/cities.json').then(c => { const m = {}; c.forEach(x => m[x.code] = x.name || x.name_translations?.en); return m; }).catch(() => { CITIES = null; return {}; });
  return (await CITIES)[code] || code;
}
async function loadCampaigns(force){
  const from = getPlace($('#kfrom')) || {code:'IST'};
  if (!force && campLoadedFor === from.code) return;
  if (!SERVER || !TOKEN) { $('#offers').innerHTML = $('#cheapDest').innerHTML = '<div class="muted">Canlı veri için Ayarlar\'dan API anahtarı ekleyin.</div>'; return; }
  campLoadedFor = from.code;
  $('#offers').innerHTML = $('#cheapDest').innerHTML = '<div class="muted"><div class="spin" style="margin:0"></div></div>';
  // özel teklifler
  try {
    const r = await api(`/api/tp/aviasales/v3/get_special_offers?origin=${from.code}&currency=try&locale=tr&market=tr`);
    const list = (r.data || []).slice(0, 18);
    const html = await Promise.all(list.map(async (o,i) => {
      const dest = o.destination_name || await cityName(o.destination);
      const link = o.link ? (o.link.startsWith('http') ? o.link : 'https://www.aviasales.com' + o.link) : '#';
      return `<a class="deal" href="${esc(link)}" target="_blank" rel="noopener" style="animation-delay:${i*40}ms"><div style="display:flex;gap:10px;align-items:center"><img src="https://pics.avs.io/80/80/${esc(o.airline)}.png" alt="" style="width:32px;height:32px;border-radius:7px;background:#fff;object-fit:contain" onerror="this.style.visibility='hidden'"><div class="city">${esc(dest)}</div></div>
        ${o.title && !/^Flight deals/i.test(o.title) ? `<div style="font-size:13px;color:var(--ink-2)">${esc(o.title)}</div>` : ''}<div class="pr">${o.price ? fmtTL(o.price) : ''}</div><div class="meta">${esc(o.airline_title || airlineName(o.airline))}${o.departure_at ? ' · ' + fmtDate(o.departure_at) : ''}${o.mean_price && o.price ? ` · ortalamadan %${Math.round((1 - o.price/o.mean_price)*100)} ucuz` : ''}</div></a>`; }));
    $('#offers').innerHTML = html.join('') || '<div class="muted">Bu şehirden şu an aktif özel teklif yok.</div>';
  } catch(e){ $('#offers').innerHTML = '<div class="muted">Özel teklifler alınamadı.</div>'; }
  // en ucuz rotalar
  try {
    const m1 = iso(today()).slice(0,7), m2 = iso(new Date(today().getFullYear(), today().getMonth()+1, 1)).slice(0,7);
    const rs = await Promise.all([m1, m2].map(m => api(`/api/tp/aviasales/v3/prices_for_dates?origin=${from.code}&departure_at=${m}&unique=true&sorting=price&limit=40&one_way=true&currency=try&market=tr`).catch(() => ({data:[]}))));
    const best = {}; rs.flatMap(r => r.data || []).forEach(t => { if (t.departure_at >= iso(today()) && (!best[t.destination] || t.price < best[t.destination].price)) best[t.destination] = t; });
    const list = Object.values(best).sort((a,b) => a.price - b.price).slice(0, 18);
    const html = await Promise.all(list.map(async (t,i) => `<a class="deal" data-price="${+t.price}" href="https://www.aviasales.com${esc(t.link)}" target="_blank" rel="noopener" style="animation-delay:${i*40}ms"><div class="city">${esc(await cityName(t.destination))} <span class="muted">${esc(t.destination)}</span></div><div class="pr">${fmtTL(t.price)}</div><div class="meta">Tek yön · ${fmtDate(t.departure_at)} · ${esc(airlineName(t.airline))} · ${(t.transfers||0) === 0 ? 'aktarmasız' : t.transfers + ' aktarma'}</div></a>`));
    $('#cheapDest').innerHTML = html.join('') || '<div class="muted">Önbellekte fiyat bulunamadı.</div>';
  } catch(e){ $('#cheapDest').innerHTML = '<div class="muted">Ucuz rotalar alınamadı.</div>'; }
  window.afterCampaigns && afterCampaigns();
}

/* =========================================================
   UÇUŞ RADARI
   ========================================================= */
const PRESETS = [['İstanbul (IST)',41.275,28.752],['İstanbul (SAW)',40.898,29.309],['Ankara (ESB)',40.128,32.995],['İzmir (ADB)',38.292,27.157],['Antalya (AYT)',36.899,30.8],['Trabzon (TZX)',40.995,39.79],['Erzincan (ERC)',39.71,39.527],['Bakü (GYD)',40.467,50.047],['Dubai (DXB)',25.253,55.365],['Londra (LHR)',51.47,-0.454],['Frankfurt (FRA)',50.037,8.562]];
$('#rpreset').innerHTML = PRESETS.map((p,i) => `<option value="${i}">${p[0]}</option>`).join('');
let rmap, rLayer, aptLayer, baseLayers = [], rTimer = null, animTimer = null, rPaused = false, rCenter = [PRESETS[0][1], PRESETS[0][2]], rDist = 120, RAC = [], rSel = null, trails = {}, trailLine = null, markers = {};
const isGround = a => a.alt_baro === 'ground' || (a.alt_baro != null && a.alt_baro < 200 && (a.gs || 0) < 50);
const altColor = a => { if (a === 'ground' || a == null || a < 500) return '#d95926'; const s = [[0,'#d95926'],[8000,'#c98500'],[18000,'#0ca30c'],[30000,'#3987e5'],[40000,'#9085e9']]; for (let i = s.length-1; i >= 0; i--) if (a >= s[i][0]) return s[i][1]; return s[0][1]; };
// Renk: klasik sarı (yerdekiler gri) ya da irtifaya göre
const planeColor = a => isGround(a) ? '#8f8e88' : $('#rcolor').value === 'alt' ? altColor(a.alt_baro) : '#f2b705';
// Boyut: ADS-B kategorisine göre (A5 ağır gövde, A1-A2 küçük, A7 helikopter); yerdekiler küçük
const planeSize = a => isGround(a) ? 18 : ({A5:32, A4:28, A3:26, A2:22, A1:20, A7:20}[a.category] || 25);
const PLANE_PATH = 'M12 2c.8 0 1.3.8 1.3 1.8V9l7.7 4.6v2l-7.7-2.3v4.9l2.2 1.7V21L12 20l-3.5 1v-1.1l2.2-1.7v-4.9L3 15.6v-2L10.7 9V3.8C10.7 2.8 11.2 2 12 2z';
const HELI_PATH = 'M11 4h2v3h7v1.5h-7V10a3 3 0 0 1 1 2.2V15l4 1v1.5l-4-.5v3l2 .8V22h-8v-1.2l2-.8v-3l-4 .5V16l4-1v-2.8A3 3 0 0 1 11 10V8.5H4V7h7z';
const planeSvg = (a, sel) => { const s = planeSize(a); return `<svg width="${s}" height="${s}" viewBox="0 0 24 24"><path d="${a.category === 'A7' ? HELI_PATH : PLANE_PATH}" fill="${planeColor(a)}" stroke="${sel ? '#d03b3b' : '#3a3936'}" stroke-width="${sel ? 2 : .9}"/></svg>`; };
const BASES = {
  light: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
  dark:  ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
  topo:  ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'],
  sat:   ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}']
};
function setBase(k){
  baseLayers.forEach(l => rmap.removeLayer(l));
  baseLayers = BASES[k].map((u, i) => L.tileLayer(u, {maxZoom:17, attribution: i ? '' : 'Harita &copy; Esri · ADS-B: adsb.lol, adsb.fi'}).addTo(rmap));
  baseLayers.forEach(l => l.bringToBack());
  store.set('ua.rstyle', k);
}
const AIRPORTS = [['IST','İstanbul Havalimanı',41.2753,28.7519],['SAW','Sabiha Gökçen',40.8986,29.3092],['ESB','Ankara Esenboğa',40.1281,32.9951],['ADB','İzmir Adnan Menderes',38.2924,27.157],['AYT','Antalya',36.8987,30.8005],['TZX','Trabzon',40.9951,39.7897],['ERC','Erzincan',39.7102,39.5270],['TEQ','Tekirdağ Çorlu',41.1382,27.9191],['YEI','Bursa Yenişehir',40.2552,29.5626],['DLM','Dalaman',36.7131,28.7925],['BJV','Bodrum',37.2506,27.6643],['ADA','Adana Şakirpaşa',36.9822,35.2804],['GZT','Gaziantep',36.9472,37.4787],['ASR','Kayseri',38.7704,35.4954],['KYA','Konya',37.979,32.5619],['EZS','Elazığ',38.6069,39.2914],['HTY','Hatay',36.3628,36.2822],['GYD','Bakü Haydar Aliyev',40.4675,50.0467],['ATH','Atina',37.9364,23.9445],['SOF','Sofya',42.6967,23.4114]];
function radarInit(){
  if (rmap) return;
  rmap = L.map('rmap', {zoomControl:true, attributionControl:true, preferCanvas:false}).setView(rCenter, 8);
  $('#rstyle').value = store.get('ua.rstyle', 'light'); setBase($('#rstyle').value);
  $('#rcolor').value = store.get('ua.rcolor', 'yellow'); $('#altLegend').style.display = $('#rcolor').value === 'alt' ? 'flex' : 'none';
  $('#rlabels').checked = store.get('ua.rlabels', true);
  aptLayer = L.layerGroup().addTo(rmap);
  AIRPORTS.forEach(p => L.marker([p[2], p[3]], {icon: L.divIcon({className:'', html:'<div class="apt-ic"></div>', iconSize:[18,18], iconAnchor:[9,18]}), zIndexOffset:-1000, keyboard:false})
    .bindTooltip(`<b>${p[0]}</b> · ${p[1]}`, {className:'pt', direction:'top', offset:[0,-16]}).addTo(aptLayer));
  rLayer = L.layerGroup().addTo(rmap);
  rmap.on('click', () => selectPlane(null));
  // Harita kaydırılınca / yakınlaştırılınca görünen alanın uçakları otomatik yüklenir
  rmap.on('moveend', () => { clearTimeout(rMoveT); rMoveT = setTimeout(viewportChanged, 700); });
  rmap.on('zoomend', updateLabelClass);
  updateLabelClass();
}
let rMoveT;
function viewportChanged(){
  const c = rmap.getCenter(), b = rmap.getBounds();
  const radiusNm = rmap.distance(c, b.getNorthEast()) / 1852;
  // Servisleri yormamak için merkez 0,1° ve yarıçap sabit adımlara yuvarlanır; aynı bölge önbellekten gelir
  const step = [40, 80, 120, 180, 250].find(s => s >= radiusNm) || 250;
  const nc = [Math.round(c.lat * 10) / 10, Math.round(c.lng * 10) / 10];
  $('#rnote').textContent = radiusNm > 250 ? 'Harita çok uzak: yalnızca merkezin 250 deniz mili çevresindeki uçaklar gösteriliyor. Yakınlaştırın.' : '';
  if (nc[0] === rCenter[0] && nc[1] === rCenter[1] && step === rDist) return;
  rCenter = nc; rDist = step; rFails = 0; radarFetch();
}
function updateLabelClass(){ $('#rmap').classList.toggle('hide-labels', !$('#rlabels').checked || rmap.getZoom() < 8); }
// İki kaynaktan gelen listeyi birleştirir: aynı uçak (ICAO hex) için en taze konum seçilir
function mergeSources(d){
  const by = {}, counts = [];
  (d.sources || []).forEach(s => {
    const list = (s.data && (s.data.ac || s.data.aircraft)) || [];
    counts.push(`${s.name} ${list.length}`);
    list.forEach(a => {
      if (a.lat == null || a.lon == null || !a.hex) return;
      const cur = by[a.hex];
      if (!cur || (a.seen_pos ?? 99) < (cur.seen_pos ?? 99)) by[a.hex] = {...cur, ...a, _src: s.name};
    });
  });
  return {list: Object.values(by).filter(a => (a.seen_pos ?? 0) < 60), counts};
}
async function radarFetch(){
  if (!SERVER) { $('#rupd').textContent = 'Veri servisine ulaşılamıyor'; return; }
  if (rBusy) return; rBusy = true;
  try {
    const r = await fetch(`/api/radar?lat=${rCenter[0].toFixed(2)}&lon=${rCenter[1].toFixed(2)}&dist=${rDist}`);
    const d = await r.json().catch(() => ({}));
    let list, counts = [];
    if (d.sources) ({list, counts} = mergeSources(d));
    else if (d.ac) list = d.ac.filter(a => a.lat != null && a.lon != null); // eski sunucu sürümü
    if (!r.ok || !list) throw Object.assign(new Error(d.error || ('HTTP ' + r.status)), {code: d.error});
    const now = Date.now();
    list.forEach(a => { a._t = now - (a.seen_pos || 0) * 1000; a._lat = a.lat; a._lon = a.lon; });
    RAC = list;
    RAC.forEach(a => { const t = trails[a.hex] = trails[a.hex] || []; const last = t.at(-1); if (!last || last[0] !== a.lat || last[1] !== a.lon) t.push([a.lat, a.lon]); if (t.length > 300) t.shift(); });
    $('#rsrc').textContent = counts.length ? `ADS-B: ${counts.join(' + ')} → ${RAC.length} uçak` : 'ADS-B: adsb.lol';
    const stale = r.headers.get('X-Radar-Stale');
    rFails = stale ? rFails + 1 : 0;
    $('#rupd').textContent = stale
      ? `Radar servisi yoğun; ${stale} sn önceki konumlar gösteriliyor · yeniden denenecek`
      : 'Son güncelleme ' + new Date().toLocaleTimeString('tr-TR') + ' · her 10 sn, arada tahmini hareket';
    radarDraw();
  } catch(e){
    rFails++;
    // Eldeki uçaklar haritada kalır; servis sınır koyduysa giderek daha seyrek denenir (en fazla 60 sn)
    const wait = Math.min(60, 10 * 2 ** Math.min(rFails, 3));
    const why = e.code === 'rate_limit' ? 'Radar servisi kısa süreliğine istek sınırı koydu' : e.code === 'baglanti' ? 'Radar servisine bağlanılamadı' : 'Radar verisi alınamadı';
    $('#rupd').textContent = `${why}; ${wait} sn sonra yeniden denenecek${RAC.length ? ' · son bilinen konumlar gösteriliyor' : ''}`;
    if (e.message === 'Failed to fetch') $('#rupd').textContent = 'Bağlantı kurulamadı — internetinizi kontrol edin';
  } finally { rBusy = false; }
}
let rBusy = false, rFails = 0, rNext = 0;
function radarMatches(a){ const q = $('#rq').value.trim().toUpperCase(); if (!q) return true; return [a.flight, a.r, a.t, a.hex, a.desc].some(v => v && String(v).toUpperCase().includes(q)); }
function radarDraw(){
  const list = RAC.filter(radarMatches);
  const keep = new Set(list.map(a => a.hex));
  Object.keys(markers).forEach(h => { if (!keep.has(h)) { rLayer.removeLayer(markers[h]); delete markers[h]; } });
  list.forEach(a => {
    const sel = rSel === a.hex, s = planeSize(a), cs = (a.flight || '').trim();
    const icon = L.divIcon({className:'', html:`<div class="plane-ic"><div style="transform:rotate(${a.track ?? a.true_heading ?? 0}deg);width:${s}px;height:${s}px">${planeSvg(a, sel)}</div>${cs && !isGround(a) ? `<span class="cl">${esc(cs)}</span>` : ''}</div>`, iconSize:[s,s], iconAnchor:[s/2,s/2]});
    const pos = predicted(a);
    if (markers[a.hex]) { markers[a.hex].setLatLng(pos).setIcon(icon); }
    else { markers[a.hex] = L.marker(pos, {icon, zIndexOffset: isGround(a) ? -500 : (a.alt_baro || 0) / 10}).addTo(rLayer).on('click', e => { L.DomEvent.stopPropagation(e); selectPlane(a.hex); }); }
    if (sel) markers[a.hex].setZIndexOffset(10000);
    markers[a.hex].unbindTooltip().bindTooltip(`<b>${esc((a.flight||'').trim() || a.r || a.hex)}</b> · ${esc(a.t || '')}<br>${a.alt_baro === 'ground' ? 'Yerde' : (a.alt_baro ?? '—') + ' ft'} · ${Math.round(a.gs || 0)} kt`, {className:'pt', direction:'top', offset:[0,-10]});
  });
  const air = RAC.filter(a => !isGround(a)), tc = RAC.filter(a => (a.r || '').startsWith('TC-'));
  $('#rc').textContent = RAC.length; $('#ra').textContent = air.length; $('#rt').textContent = tc.length;
  const sorted = [...list].sort((a,b) => ((a.flight||'').trim() || 'zz').localeCompare((b.flight||'').trim() || 'zz'));
  $('#rlist').innerHTML = sorted.slice(0, 200).map(a => `<div class="ritem ${rSel === a.hex ? 'sel' : ''}" data-h="${a.hex}"><span class="cs"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${planeColor(a)};margin-right:6px"></span>${esc((a.flight||'').trim() || '— ' + a.hex)}</span><span class="m">${a.alt_baro === 'ground' ? 'Yerde' : (a.alt_baro ?? '—') + ' ft'}</span><span class="m">${esc(a.r || '')} · ${esc(a.t || '?')}</span><span class="m">${Math.round(a.gs || 0)} kt</span></div>`).join('') || '<div class="muted">Uçak bulunamadı.</div>';
  $$('#rlist .ritem').forEach(el => el.onclick = () => { selectPlane(el.dataset.h); const a = RAC.find(x => x.hex === el.dataset.h); a && rmap.panTo(predicted(a)); });
  if (rSel) showPlaneInfo();
}
// Tahmini konum: son ADS-B konumundan hız ve yöne göre ilerletilir (en fazla 45 sn) — FR24'teki akıcı hareket gibi
function predicted(a){
  if (isGround(a) || !a.gs || a.track == null || !a._t) return [a.lat, a.lon];
  const dt = Math.min(45, Math.max(0, (Date.now() - a._t) / 1000));
  const d = a.gs * dt / 3600 / 60, tr = a.track * Math.PI / 180;
  return [a._lat + d * Math.cos(tr), a._lon + d * Math.sin(tr) / Math.cos(a._lat * Math.PI / 180)];
}
function animate(){
  if (rPaused || document.hidden || !rmap) return;
  RAC.forEach(a => { const m = markers[a.hex]; if (m) m.setLatLng(predicted(a)); });
  // Takip modu: seçili uçak haritanın ortasında tutulur
  if (rFollow && rSel) { const a = RAC.find(x => x.hex === rSel); if (a) rmap.panTo(predicted(a), {animate:true, duration:.8}); }
}
let rFollow = false;
async function selectPlane(hex){
  rSel = hex; if (trailLine) { rmap.removeLayer(trailLine); trailLine = null; } if (routeLine) { rmap.removeLayer(routeLine); routeLine = null; }
  if (!hex) { rFollow = false; $('#pinfo').style.display = 'none'; radarDraw(); return; }
  radarDraw();
  const a = RAC.find(x => x.hex === hex); if (!a) return;
  showPlaneInfo();
  // Rota ve uçak bilgisi: adsbdb.com (ücretsiz, anahtarsız); sonuçlar oturum boyunca önbellekte tutulur
  const cs = (a.flight || '').trim();
  const getJ = async u => { try { const r = await fetch(u); return r.ok ? (await r.json()).response : null; } catch(e){ return null; } };
  if (!(hex in INFO)) INFO[hex] = { route: cs ? undefined : null, ac: undefined };
  const inf = INFO[hex];
  const jobs = [];
  if (inf.route === undefined) jobs.push(getJ(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`).then(r => inf.route = r && r.flightroute || null));
  if (inf.ac === undefined) jobs.push(getJ(`https://api.adsbdb.com/v0/aircraft/${hex}`).then(r => inf.ac = r && r.aircraft || null));
  await Promise.all(jobs);
  if (rSel === hex) showPlaneInfo();
}
const INFO = {};
let routeLine = null;
function fixTxt(s){ try { return decodeURIComponent(escape(s)); } catch(e){ return s; } } // bazı adlar çift kodlanmış geliyor (GÃ¶kÃ§en → Gökçen)
function showPlaneInfo(){
  const a = RAC.find(x => x.hex === rSel); if (!a) return;
  const t = trails[a.hex] || [];
  if (trailLine) rmap.removeLayer(trailLine);
  if (t.length > 1) trailLine = L.polyline(t, {color: altColor(a.alt_baro), weight: 3, opacity: .85}).addTo(rmap);
  const inf = INFO[a.hex] || {}, fr = inf.route, ac = inf.ac;
  if (routeLine) { rmap.removeLayer(routeLine); routeLine = null; }
  if (fr && fr.origin && fr.destination) {
    routeLine = L.layerGroup([
      L.polyline([[fr.origin.latitude, fr.origin.longitude], predicted(a)], {color:'#52514e', weight:1.5, opacity:.6}),
      L.polyline([predicted(a), [fr.destination.latitude, fr.destination.longitude]], {color:'#2a78d6', weight:2, opacity:.9, dashArray:'6 6'}),
      L.circleMarker([fr.origin.latitude, fr.origin.longitude], {radius:5, color:'#52514e', fillOpacity:1}).bindTooltip(fr.origin.iata_code, {permanent:true, className:'pt', direction:'right'}),
      L.circleMarker([fr.destination.latitude, fr.destination.longitude], {radius:5, color:'#2a78d6', fillOpacity:1}).bindTooltip(fr.destination.iata_code, {permanent:true, className:'pt', direction:'right'})
    ]).addTo(rmap);
  }
  const apt = p => `<b>${esc(p.iata_code || p.icao_code)}</b> <span class="muted">${esc(fixTxt(p.municipality || p.name || ''))}</span>`;
  const route = fr === undefined ? '<span class="muted">Rota aranıyor…</span>' : fr && fr.origin ? `${apt(fr.origin)} → ${apt(fr.destination)}` : '<span class="muted">Rota bilgisi yok</span>';
  const vr = a.baro_rate || a.geom_rate || 0;
  const airline = fr && fr.airline ? fr.airline.name : (ac && ac.registered_owner) || a.ownOp || '';
  $('#pinfo').style.display = 'block';
  $('#pinfo').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:start;gap:8px"><div><div class="cs">${esc((a.flight||'').trim() || a.hex)}</div><div class="muted">${esc(airline)}${airline ? ' · ' : ''}${esc(ac && ac.type || a.desc || a.t || 'Bilinmeyen tip')}</div></div><button class="btn sm" id="pclose">✕</button></div>
    ${ac && ac.url_photo_thumbnail ? `<img src="${esc(ac.url_photo_thumbnail)}" alt="Uçak fotoğrafı" style="width:100%;max-height:140px;object-fit:cover;border-radius:8px;margin-top:10px" onerror="this.remove()">` : ''}
    <div style="margin-top:8px;font-size:14px">${route}</div>
    <dl><dt>Tescil</dt><dd>${esc(a.r || '—')}</dd><dt>İrtifa</dt><dd>${a.alt_baro === 'ground' ? 'Yerde' : (a.alt_baro ?? '—') + ' ft'} ${vr > 300 ? '↗ tırmanıyor' : vr < -300 ? '↘ alçalıyor' : ''}</dd>
    <dt>Yer hızı</dt><dd>${Math.round(a.gs || 0)} kt (${Math.round((a.gs || 0) * 1.852)} km/sa)</dd><dt>Yön</dt><dd>${Math.round(a.track || 0)}°</dd>
    <dt>Squawk</dt><dd>${esc(a.squawk || '—')}${['7500','7600','7700'].includes(a.squawk) ? ' ⚠️ acil durum kodu' : ''}</dd><dt>Konum</dt><dd>${a.lat.toFixed(3)}, ${a.lon.toFixed(3)}</dd><dt>ICAO hex</dt><dd>${esc(a.hex)}</dd></dl>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm ${rFollow ? 'primary' : ''}" id="pfollow" style="flex:1">${rFollow ? '🎯 Takip ediliyor' : '🎯 Haritada takip et'}</button><button class="btn sm" id="pshare">📤 Paylaş</button></div>`;
  $('#pclose').onclick = () => selectPlane(null);
  $('#pfollow').onclick = () => { rFollow = !rFollow; if (rFollow) rmap.panTo(predicted(a)); showPlaneInfo(); };
  $('#pshare').onclick = () => window.shareText && shareText(`✈ ${(a.flight||'').trim() || a.r || a.hex}${airline ? ' · ' + airline : ''}${fr && fr.origin ? ` · ${fr.origin.iata_code} → ${fr.destination.iata_code}` : ''}\n${a.alt_baro === 'ground' ? 'Yerde' : (a.alt_baro ?? '—') + ' ft'} · ${Math.round((a.gs || 0) * 1.852)} km/sa\nCanlı izle: https://globe.adsb.fi/?icao=${a.hex}`);
}
function radarStart(){ radarInit(); setTimeout(() => rmap.invalidateSize(), 50); if (rTimer) return; rNext = Date.now() + 9500; radarFetch(); rTimer = setInterval(() => {
  if (rPaused || document.hidden) return;
  const wait = rFails ? Math.min(60, 10 * 2 ** Math.min(rFails, 3)) : 10;
  if (Date.now() >= rNext) { rNext = Date.now() + wait * 1000 - 500; radarFetch(); }
}, 2000); animTimer = setInterval(animate, 1000); }
function radarStop(){ clearInterval(rTimer); rTimer = null; clearInterval(animTimer); animTimer = null; }
$('#rpreset').onchange = () => { const p = PRESETS[+$('#rpreset').value]; trails = {}; rmap.setView([p[1], p[2]], 8); };
$('#rstyle').onchange = () => setBase($('#rstyle').value);
$('#rcolor').onchange = () => { store.set('ua.rcolor', $('#rcolor').value); $('#altLegend').style.display = $('#rcolor').value === 'alt' ? 'flex' : 'none'; radarDraw(); };
$('#rlabels').onchange = () => { store.set('ua.rlabels', $('#rlabels').checked); updateLabelClass(); };
$('#rpause').onclick = () => { rPaused = !rPaused; $('#rpause').textContent = rPaused ? '▶ Devam et' : '⏸ Duraklat'; };
$('#rq').addEventListener('input', () => radarDraw());

/* =========================================================
   Başlangıç
   ========================================================= */
updateTrip();
checkServer().then(() => { const h = location.hash.slice(1), v = $('#v-' + h) ? h : store.get('ua.view', 'ara'); if (v !== 'ara' && $('#v-' + v)) showView(v); window.afterStart && afterStart(); });

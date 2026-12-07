/* =========================================================
   Mobil uygulamaya özgü özellikler: tema, favoriler, fiyat alarmları, yolculuklar,
   hava durumu, bütçe filtresi, konum, paylaşım. app.js'ten sonra yüklenir.
   window.Android varsa yerel köprü kullanılır; yoksa (tarayıcıda) localStorage ile çalışır.
   ========================================================= */
const NATIVE = !!window.Android;

function toast(m){ const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }
function shareText(s){
  if (NATIVE) Android.share(s);
  else if (navigator.share) navigator.share({text: s}).catch(() => {});
  else { navigator.clipboard && navigator.clipboard.writeText(s); toast('Panoya kopyalandı'); }
}
function segSet(id, v){ $$(`#${id} button`).forEach(b => b.classList.toggle('on', b.dataset.v === String(v))); }
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'az önce' : m < 60 ? `${m} dk önce` : m < 1440 ? `${Math.round(m/60)} sa önce` : `${Math.round(m/1440)} gün önce`; };

/* ---------- tema ---------- */
function sysDark(){ return NATIVE && Android.isSystemDark ? Android.isSystemDark() : matchMedia('(prefers-color-scheme: dark)').matches; }
function applyTheme(){
  const t = store.get('ua.theme', 'system'), dark = t === 'dark' || (t === 'system' && sysDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (NATIVE) Android.setBars(dark);
}
window.onSistemTema = applyTheme;
applyTheme();
$('#theme').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; store.set('ua.theme', b.dataset.v); applyTheme(); });

/* ---------- favori rotalar ---------- */
const favKey = f => f.from.code + '-' + f.to.code;
function renderFavs(){
  const f = store.get('ua.favs', []);
  $('#favs').innerHTML = f.length ? '<span class="muted" style="align-self:center">Favoriler:</span>' + f.map((s,i) => `<span class="chip" data-i="${i}">⭐ ${esc(s.from.name)} → ${esc(s.to.name)}</span>`).join('') : '';
  $$('#favs .chip').forEach(c => c.onclick = () => { const s = store.get('ua.favs', [])[+c.dataset.i]; if (!s) return; setPlace($('#from'), s.from); setPlace($('#to'), s.to); search(); });
}
function updateFavBtn(){
  const on = Q && store.get('ua.favs', []).some(f => favKey(f) === favKey(Q));
  $('#actFav').textContent = on ? '⭐ Favorilerde' : '☆ Favorilere ekle';
  $('#actFav').classList.toggle('onn', !!on);
}
$('#actFav').onclick = () => {
  if (!Q) return;
  let f = store.get('ua.favs', []);
  if (f.some(x => favKey(x) === favKey(Q))) { f = f.filter(x => favKey(x) !== favKey(Q)); toast('Favorilerden çıkarıldı'); }
  else { f = [{from: Q.from, to: Q.to}, ...f].slice(0, 8); toast('Favorilere eklendi'); }
  store.set('ua.favs', f); renderFavs(); updateFavBtn();
};

/* ---------- varış noktası hava durumu (Open-Meteo, anahtarsız) ---------- */
const WMO = c => c === 0 ? ['☀️','Açık'] : c <= 2 ? ['🌤️','Az bulutlu'] : c === 3 ? ['☁️','Bulutlu'] : c <= 48 ? ['🌫️','Sisli'] : c <= 57 ? ['🌦️','Çisenti'] : c <= 67 ? ['🌧️','Yağmur'] : c <= 77 ? ['❄️','Kar'] : c <= 82 ? ['🌧️','Sağanak'] : c <= 86 ? ['🌨️','Kar sağanağı'] : ['⛈️','Fırtına'];
const WX = {};
async function loadWeather(){
  const box = $('#weather'), to = Q && Q.to;
  if (!to || to.lat == null || to.lon == null) { box.style.display = 'none'; return; }
  try {
    if (!WX[to.code]) {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${to.lat}&longitude=${to.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16`);
      if (!r.ok) throw new Error(r.status);
      WX[to.code] = (await r.json()).daily;
    }
    if (!Q || Q.to.code !== to.code) return;
    const d = WX[to.code], i0 = d.time.indexOf(Q.dep), inRange = i0 >= 0;
    const from = inRange ? i0 : 0;
    let n = 6; if (inRange && Q.ret) n = Math.min(8, Math.max(3, daysBetween(parseISO(Q.dep), parseISO(Q.ret)) + 1));
    const days = d.time.slice(from, from + n).map((t, k) => { const i = from + k, w = WMO(d.weather_code[i]), rain = d.precipitation_probability_max[i];
      return `<div class="w" title="${w[1]}"><div class="d">${fmtDate(t, {weekday:'short', day:'numeric'})}</div><div class="e">${w[0]}</div><div class="t">${Math.round(d.temperature_2m_max[i])}° <span>${Math.round(d.temperature_2m_min[i])}°</span></div><div class="r">${rain != null && rain >= 20 ? '💧%' + rain : '&nbsp;'}</div></div>`; }).join('');
    box.innerHTML = `<h3>🌤️ ${esc(to.name)} hava durumu</h3><p class="muted" style="margin-top:4px">${inRange ? 'Yolculuk tarihlerin için tahmin' : 'Önümüzdeki günler · yolculuk tarihin henüz tahmin aralığında (16 gün) değil'}</p><div class="wx">${days}</div>`;
    box.style.display = 'block';
  } catch(e){ box.style.display = 'none'; }
}

window.afterTips = () => { if (!Q) return; $('#resActions').style.display = 'flex'; updateFavBtn(); loadWeather(); };

/* ---------- fiyat alarmları ---------- */
const Alerts = {
  load(){ try { return JSON.parse(NATIVE ? Android.getAlerts() : (localStorage.getItem('ua.alerts') || '[]')); } catch(e){ return []; } },
  save(a){ const s = JSON.stringify(a); if (NATIVE) Android.saveAlerts(s); else localStorage.setItem('ua.alerts', s); updateBadge(); }
};
const checkHours = () => NATIVE ? Android.getCheckHours() : store.get('ua.chk', 6);
function updateBadge(){
  const n = Alerts.load().filter(a => a.on && a.target && a.last && a.last <= a.target).length;
  $('#nbadge').style.display = n ? 'block' : 'none'; $('#nbadge').textContent = n;
}
$('#actAlert').onclick = () => {
  if (!Q) return;
  if (!TOKEN) { toast('Fiyat alarmı için önce Ayarlar\'dan API anahtarı ekleyin'); return; }
  const inW = OFFERS.filter(inWindow), best = inW.length ? Math.min(...inW.map(t => t.price)) : null;
  $('#alRoute').innerHTML = `<b>${esc(Q.from.name)} → ${esc(Q.to.name)}</b><br>${fmtDate(Q.dep)}${Q.ret ? ' – ' + fmtDate(Q.ret) : ' · tek yön'}${Q.flex ? ' · ±' + Q.flex + ' gün esnek' : ''}${best ? `<br>Şu anki en düşük: <b>${fmtTL(best)}</b>` : ''}`;
  $('#alTarget').value = best ? Math.floor(best * 0.9 / 50) * 50 : '';
  $('#alDirect').checked = segVal('stops') === 'direct';
  $('#alDlg').showModal();
};
$('#alCancel').onclick = () => $('#alDlg').close();
$('#alSave').onclick = () => {
  const direct = $('#alDirect').checked, tv = +$('#alTarget').value;
  const inW = OFFERS.filter(inWindow).filter(t => !direct || isDirect(t));
  const best = inW.length ? Math.min(...inW.map(t => t.price)) : null, now = Date.now();
  const target = tv > 0 ? tv : null;
  const all = Alerts.load();
  all.unshift({ id: now.toString(36), from: {code: Q.from.code, name: Q.from.name, country: Q.from.country}, to: {code: Q.to.code, name: Q.to.name, country: Q.to.country, lat: Q.to.lat, lon: Q.to.lon},
    dep: Q.dep, ret: Q.ret, flex: Q.flex, direct, target, on: true, last: best, lastAt: now, hist: best ? [[now, best]] : [], notified: target && best && best <= target ? best : null });
  Alerts.save(all.slice(0, 20));
  $('#alDlg').close(); toast('🔔 Alarm kuruldu · Takip sekmesinde');
  if (NATIVE && !Android.notifAllowed()) Android.askNotif();
};

// Tarayıcıda (yerel köprü yokken) aynı kontrolün JS karşılığı; uygulamada bu işi Alarmlar.kt yapar
async function alertPrice(a){
  const lo = iso(addDays(parseISO(a.dep), -(a.flex||0))), hi = iso(addDays(parseISO(a.dep), a.flex||0));
  const rlo = a.ret && iso(addDays(parseISO(a.ret), -(a.flex||0))), rhi = a.ret && iso(addDays(parseISO(a.ret), a.flex||0));
  let best = null;
  for (const m of new Set([lo.slice(0,7), a.dep.slice(0,7), hi.slice(0,7)])) for (const d of (a.direct ? ['true'] : ['false','true'])) {
    try {
      const r = await api(`/api/tp/aviasales/v3/prices_for_dates?origin=${a.from.code}&destination=${a.to.code}&departure_at=${m}&one_way=${!a.ret}&currency=try&market=tr&sorting=price&limit=1000&direct=${d}`);
      (r.data || []).forEach(t => {
        const dd = t.departure_at.slice(0,10); if (dd < lo || dd > hi) return;
        if (a.ret) { if (!t.return_at) return; const rr = t.return_at.slice(0,10); if (rr < rlo || rr > rhi || rr < dd) return; } else if (t.return_at) return;
        if (a.direct && ((t.transfers||0) > 0 || (a.ret && (t.return_transfers||0) > 0))) return;
        if (t.price > 0 && (best == null || t.price < best)) best = t.price;
      });
    } catch(e){}
  }
  return best;
}
async function checkAlertsJS(){
  const all = Alerts.load(), now = Date.now(); let n = 0;
  for (const a of all) {
    if (!a.on) continue;
    if (iso(addDays(parseISO(a.dep), a.flex||0)) < iso(today())) { a.on = false; a.expired = true; continue; }
    const p = await alertPrice(a); a.lastAt = now; n++;
    if (p == null) continue;
    a.hist = a.hist || []; const last = a.hist.at(-1);
    if (!last || last[1] !== p || now - last[0] > 12 * 3600e3) { a.hist.push([now, p]); a.hist = a.hist.slice(-40); }
    a.last = p;
  }
  Alerts.save(all); return n;
}

function spark(h){
  if (!h || h.length < 2) return '<div class="muted" style="font-size:12px">Fiyat geçmişi, kontroller yapıldıkça burada grafik olarak oluşur.</div>';
  const ps = h.map(x => x[1]), mn = Math.min(...ps), mx = Math.max(...ps), W = 300, H = 44, pad = 5;
  const pts = h.map((x, i) => `${(i / (h.length - 1) * W).toFixed(1)},${(mx === mn ? H / 2 : pad + (1 - (x[1] - mn) / (mx - mn)) * (H - 2 * pad)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Fiyat geçmişi"><polyline points="0,${H} ${pts} ${W},${H}" fill="var(--accent)" fill-opacity=".10" stroke="none"/><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
    <div class="muted" style="font-size:12px;display:flex;justify-content:space-between"><span>En düşük ${fmtTL(mn)}</span><span>${h.length} kayıt</span><span>En yüksek ${fmtTL(mx)}</span></div>`;
}
const TODO = [['id','Kimlik / pasaport'], ['ci','Online check-in (genelde kalkıştan 24 saat önce açılır)'], ['bg','Bagaj hakkını kontrol et'], ['tr','Havalimanına ulaşımı planla']];
const TODO_INT = [['vz','Vize ve giriş koşulları'], ['sg','Seyahat sağlık sigortası']];
function countdown(t){
  const ms = new Date(t.dep) - Date.now();
  if (isNaN(ms)) return '';
  if (ms < -6 * 3600e3) return 'Uçuş tamamlandı';
  if (ms < 0) return 'Kalkış saati geçti';
  const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 3600e3), m = Math.floor(ms % 3600e3 / 6e4);
  return d ? `${d} gün ${h} saat kaldı` : h ? `${h} saat ${m} dk kaldı` : `${m} dk kaldı`;
}
function renderTrack(){
  const all = Alerts.load();
  $('#alInfo').textContent = all.length ? (NATIVE ? `Uygulama kapalıyken de ${checkHours()} saatte bir kontrol edilir.` : 'Tarayıcıda yalnızca "Şimdi kontrol et" ile güncellenir.') : '';
  $('#alerts').innerHTML = all.length ? all.map((a, i) => {
    const first = a.hist && a.hist.length ? a.hist[0][1] : null, diff = a.last != null && first != null ? a.last - first : 0;
    return `<div class="acard ${a.on ? '' : 'off'}" data-i="${i}">
      <div class="hd"><div><div class="rt">${esc(a.from.name)} → ${esc(a.to.name)}</div><div class="muted">${fmtDate(a.dep)}${a.ret ? ' – ' + fmtDate(a.ret) : ' · tek yön'}${a.flex ? ' · ±' + a.flex + ' gün' : ''}${a.direct ? ' · aktarmasız' : ''}</div></div>
        <div><div class="pr">${a.last != null ? fmtTL(a.last) : '—'}</div>${Math.abs(diff) >= 1 ? `<div class="dl ${diff < 0 ? 'dn' : 'up'}">${diff < 0 ? '▼' : '▲'} ${fmtTL(Math.abs(diff))}</div>` : ''}</div></div>
      ${spark(a.hist)}
      <div class="muted">${a.target ? 'Hedef ' + fmtTL(a.target) + (a.last != null && a.last <= a.target ? ' · <b style="color:var(--good)">✓ ulaşıldı</b>' : '') : 'Hedef yok · her düşüşte haber verilir'}${a.lastAt ? ' · son kontrol ' + ago(a.lastAt) : ''}${a.last == null ? ' · henüz fiyat bulunamadı' : ''}${a.expired ? ' · tarihi geçti' : ''}</div>
      <div class="bt"><button class="btn sm" data-act="search">🔎 Ara</button>${a.expired ? '' : `<button class="btn sm" data-act="toggle">${a.on ? '⏸ Duraklat' : '▶ Sürdür'}</button>`}<button class="btn sm" data-act="del">🗑 Sil</button></div></div>`;
  }).join('') : `<div class="card empty">🔔<br><br>Henüz fiyat alarmın yok.<br><span class="muted">Bir arama yap, sonuçların üstündeki <b>Fiyat alarmı kur</b>'a dokun.</span></div>`;

  const trips = store.get('ua.trips', []).sort((a, b) => a.dep.localeCompare(b.dep));
  store.set('ua.trips', trips);
  $('#trips').innerHTML = trips.length ? trips.map((t, i) => {
    const items = t.intl ? [...TODO, ...TODO_INT] : TODO, done = t.todo || {};
    return `<div class="acard" data-i="${i}">
      <div class="hd"><div><div class="rt">${esc(t.fromName)} → ${esc(t.toName)}</div><div class="muted">${esc(t.airlineName)} · ${esc(t.airline)}${esc(t.no)} · ${esc(t.oa)} → ${esc(t.da)}</div></div><div class="pr" style="font-size:17px">${fmtTL(t.price)}</div></div>
      <div><div class="count">${countdown(t)}</div><div class="muted">Kalkış ${fmtDate(t.dep, {weekday:'long', day:'numeric', month:'long'})} ${hm(t.dep)}${t.ret ? ' · dönüş ' + fmtDate(t.ret) + ' ' + hm(t.ret) : ''}</div></div>
      <div class="todo">${items.map(([k, l]) => `<label class="chk ${done[k] ? 'done' : ''}"><input type="checkbox" data-k="${k}" ${done[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div class="bt">${t.link ? `<a class="btn sm" href="${esc(t.link)}" target="_blank" rel="noopener">Bileti gör ↗</a>` : ''}<button class="btn sm" data-act="tshare">📤 Paylaş</button><button class="btn sm" data-act="tdel">🗑 Sil</button></div></div>`;
  }).join('') : `<div class="card empty">🧳<br><br>Kayıtlı yolculuğun yok.<br><span class="muted">Arama sonuçlarında bir uçuşun yanındaki 🧳 düğmesine dokunarak geri sayım ve hazırlık listesi oluştur.</span></div>`;
  updateBadge();
}
$('#alerts').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'), card = e.target.closest('.acard'); if (!b || !card) return;
  const all = Alerts.load(), a = all[+card.dataset.i]; if (!a) return;
  if (b.dataset.act === 'search') {
    setPlace($('#from'), a.from); setPlace($('#to'), a.to); $('#dep').value = a.dep; $('#ret').value = a.ret || '';
    segSet('trip', a.ret ? 'rt' : 'ow'); segSet('flex', a.flex || 0); updateTrip(); showView('ara'); search(); return;
  }
  if (b.dataset.act === 'toggle') a.on = !a.on;
  if (b.dataset.act === 'del') { if (!confirm('Bu fiyat alarmı silinsin mi?')) return; all.splice(+card.dataset.i, 1); }
  Alerts.save(all); renderTrack();
});
$('#alCheck').onclick = async () => {
  if (!TOKEN) { toast('Önce Ayarlar\'dan API anahtarı ekleyin'); return; }
  if (!Alerts.load().some(a => a.on)) { toast('Kontrol edilecek açık alarm yok'); return; }
  $('#alCheck').disabled = true; $('#alCheck').textContent = 'Kontrol ediliyor…';
  if (NATIVE) Android.checkAlerts(); else onAlertsChecked(await checkAlertsJS().catch(() => -1));
};
window.onAlertsChecked = n => { $('#alCheck').disabled = false; $('#alCheck').textContent = '↻ Şimdi kontrol et'; renderTrack(); toast(n < 0 ? 'Fiyatlar kontrol edilemedi' : 'Fiyatlar güncellendi'); };

/* ---------- yolculuklarım ve uçuş paylaşımı ---------- */
const flightLink = t => t.link ? 'https://www.aviasales.com' + t.link : '';
$('#results').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]'); if (!b || !Q) return;
  const t = SHOWN[+b.dataset.i]; if (!t) return;
  if (b.dataset.act === 'share') {
    const tr = t.transfers || 0;
    shareText(`✈ ${Q.from.name} → ${Q.to.name}\n${airlineName(t.airline)} ${t.airline}${t.flight_number} · ${fmtDate(t.departure_at)} ${hm(t.departure_at)} · ${tr ? tr + ' aktarma' : 'aktarmasız'}${t.return_at ? '\nDönüş: ' + fmtDate(t.return_at) + ' ' + hm(t.return_at) : ''}\n${fmtTL(t.price)} (kişi başı${t.return_at ? ', gidiş-dönüş' : ''})\n${flightLink(t)}`);
  } else if (b.dataset.act === 'trip') {
    const trips = store.get('ua.trips', []), id = [t.airline, t.flight_number, t.departure_at].join('|');
    if (trips.some(x => x.id === id)) { toast('Bu uçuş zaten yolculuklarında'); return; }
    trips.push({ id, airline: t.airline, airlineName: airlineName(t.airline), no: t.flight_number, oa: t.origin_airport, da: t.destination_airport, fromName: Q.from.name, toName: Q.to.name,
      dep: t.departure_at, ret: t.return_at || null, price: t.price, link: flightLink(t), intl: !(Q.from.country === 'TR' && Q.to.country === 'TR'), todo: {} });
    store.set('ua.trips', trips.slice(-20)); toast('🧳 Yolculuklarına eklendi · Takip sekmesinde');
  }
});
$('#trips').addEventListener('click', e => {
  const card = e.target.closest('.acard'); if (!card) return;
  const trips = store.get('ua.trips', []), t = trips[+card.dataset.i]; if (!t) return;
  const b = e.target.closest('[data-act]');
  if (e.target.matches('input[data-k]')) { t.todo = t.todo || {}; t.todo[e.target.dataset.k] = e.target.checked; e.target.closest('.chk').classList.toggle('done', e.target.checked); store.set('ua.trips', trips); return; }
  if (!b) return;
  if (b.dataset.act === 'tshare') shareText(`🧳 ${t.fromName} → ${t.toName}\n${t.airlineName} ${t.airline}${t.no} · ${fmtDate(t.dep, {weekday:'long', day:'numeric', month:'long'})} ${hm(t.dep)}\n${countdown(t)}`);
  if (b.dataset.act === 'tdel') { if (!confirm('Bu yolculuk silinsin mi?')) return; trips.splice(+card.dataset.i, 1); store.set('ua.trips', trips); renderTrack(); }
});

/* ---------- bütçe filtresi ---------- */
function applyBudget(){
  const b = +segVal('budget'); let n = 0, tot = 0;
  $$('#cheapDest .deal').forEach(d => { tot++; const ok = !b || +d.dataset.price <= b; d.style.display = ok ? '' : 'none'; if (ok) n++; });
  $('#budgetNote').textContent = b && tot ? (n ? `${n} rota bu bütçeye uyuyor.` : 'Bu bütçeye uyan rota bulunamadı; bütçeyi artırmayı dene.') : '';
}
$('#budget').addEventListener('click', applyBudget);
window.afterCampaigns = applyBudget;

/* ---------- radar: konumum ---------- */
let meMarker = null;
$('#rloc').onclick = () => {
  toast('Konum alınıyor…');
  if (NATIVE) Android.locate();
  else if (navigator.geolocation) navigator.geolocation.getCurrentPosition(p => onNativeLocation(p.coords.latitude, p.coords.longitude), () => onNativeLocation(null, null, 'izin'));
  else onNativeLocation(null, null, 'yok');
};
window.onNativeLocation = (lat, lon, err) => {
  if (lat == null) { toast(err === 'izin' ? 'Konum izni verilmedi' : err === 'kapali' ? 'Telefonun konum servisi kapalı' : 'Konum alınamadı'); return; }
  if (!rmap) return;
  trails = {}; rmap.setView([lat, lon], 9);
  if (meMarker) rmap.removeLayer(meMarker);
  meMarker = L.circleMarker([lat, lon], {radius: 7, color: '#fff', weight: 2, fillColor: '#2a78d6', fillOpacity: 1}).addTo(rmap).bindTooltip('Konumun', {className: 'pt'});
  toast('Çevrendeki uçaklar gösteriliyor');
};

/* ---------- ayarlar ---------- */
function renderSettings(){
  $('#tokState').innerHTML = TOKEN ? '<b style="color:var(--good)">✓ Anahtar kayıtlı</b> · canlı fiyatlar açık. Değiştirmek için yenisini girip kaydedin.' : '<b style="color:var(--warn)">Anahtar kayıtlı değil</b> · canlı fiyatlar ve alarmlar kapalı.';
  segSet('theme', store.get('ua.theme', 'system')); segSet('chk', checkHours());
  const ok = !NATIVE || Android.notifAllowed();
  $('#notifState').textContent = NATIVE ? (ok ? '✓ Bildirimler açık.' : 'Bildirim izni verilmemiş; fiyat düşünce haber veremem.') : 'Bildirimler yalnızca telefondaki uygulamada çalışır.';
  $('#notifAsk').style.display = NATIVE && !ok ? 'inline-block' : 'none';
  $('#about').textContent = 'Uçuş Asistanı' + (NATIVE ? ' · sürüm ' + Android.version() : ' · tarayıcı sürümü');
}
$('#chk').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (NATIVE) Android.setCheckHours(+b.dataset.v); else store.set('ua.chk', +b.dataset.v); toast('Kontrol sıklığı güncellendi'); });
$('#notifAsk').onclick = () => Android.askNotif();
window.onBildirimIzni = () => renderSettings();
$('#clearData').onclick = () => { if (!confirm('Son aramalar ve favoriler silinsin mi?')) return; store.set('ua.recent', []); store.set('ua.favs', []); renderRecent(); renderFavs(); toast('Temizlendi'); };

/* ---------- gezinme kancaları ---------- */
window.viewHook = v => { if (v === 'takip') renderTrack(); if (v === 'ayarlar') renderSettings(); };
window.onUygulamaOne = () => { if (activeView === 'takip') renderTrack(); else updateBadge(); if (activeView === 'ayarlar') renderSettings(); };
// Telefonun geri tuşu: önce açık pencere/seçim kapanır, sonra Ara sekmesine dönülür; Ara'dayken uygulama arka plana alınır
window.geriTusu = () => {
  const d = $('dialog[open]'); if (d) { d.close(); return true; }
  if (activeView === 'radar' && rSel) { selectPlane(null); return true; }
  if (activeView !== 'ara') { showView('ara'); return true; }
  return false;
};
window.afterStart = () => { renderFavs(); updateBadge(); if (activeView === 'takip') renderTrack(); if (activeView === 'ayarlar') renderSettings(); };
renderFavs();

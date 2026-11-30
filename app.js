"use strict";
/* Trigemy · Video Takibi
   Veri: depodaki data.json (şifreli). Herkes okur; düzenleme modunda GitHub anahtarıyla aynı dosyaya commit atılır.
   Ekranda aşamalar sade adlarla görünür (Sırada · Kurguda · Kontrolünüzde · Düzeltiliyor · Tamamlandı); veri kimlikleri aynı.
   Yönetici planları: ozel.json, ayrı bir anahtarla şifreli; yalnız yönetici erişim anahtarları açar. */

const DURUMLAR = [
  { id: "bekliyor",    ad: "Montaj Bekliyor", renk: "--st-bekliyor" },
  { id: "montajda",    ad: "Montajda",        renk: "--st-montajda" },
  { id: "montajlandi", ad: "Montajlandı",     renk: "--st-montajlandi" },
  { id: "revize",      ad: "Revizede",        renk: "--st-revize" },
  { id: "yayinda",     ad: "Yayında",         renk: "--st-yayinda" },
];
const BITEN = new Set(["montajlandi", "yayinda"]);
const VIDEOLU = new Set(["montajlandi", "revize", "yayinda"]);   // montajlanınca Vimeo'ya konur, revize ve yayın aynı kartta sürer
const durumOf = (id) => DURUMLAR.find((d) => d.id === id) || DURUMLAR[0];
// revize akışının aşamaları (kartta herkese görünür; ayrıntı yalnız yöneticide)
const ASAMALAR = [
  { id: "geldi",     ad: "Geldi",     kart: "Revize geldi" },
  { id: "analiz",    ad: "Analiz",    kart: "İnceleniyor" },
  { id: "onay",      ad: "Onay",      kart: "İnceleniyor", yon: "Onayını bekliyor" },
  { id: "isleniyor", ad: "İşleniyor", kart: "İşleniyor" },
  { id: "hazir",     ad: "Hazır",     kart: "Hazır" },
];
const asamaIdx = (id) => Math.max(0, ASAMALAR.findIndex((a) => a.id === id));
// canlı iş adımı (r.is): video üzerinde çalışılırken herkese "şu an ne yapılıyor" gösterilir.
// Claude pano.mjs ile günceller; 8 saattir güncellenmeyen adım bayat sayılıp gösterilmez.
// sıra TRIGEMY kurgu akışı: hazırlık → analiz → kurgu → açı → slayt → renk → ses → kontrol → render → yükleme
const ISLER = [
  { id: "hazirlik", ad: "Ses ve görüntü eşleniyor" },
  { id: "analiz",   ad: "Gereksiz kısımlar ayıklanıyor" },
  { id: "kurgu",    ad: "Kurgu yapılıyor" },
  { id: "aci",      ad: "Kamera açıları seçiliyor" },
  { id: "slayt",    ad: "Slaytlar yerleştiriliyor" },
  { id: "renk",     ad: "Renk ayarı yapılıyor" },
  { id: "ses",      ad: "Ses düzenleniyor" },
  { id: "kontrol",  ad: "Son kontrol yapılıyor" },
  { id: "render",   ad: "Video dışa aktarılıyor" },
  { id: "yukleme",  ad: "Vimeo'ya yükleniyor" },
  { id: "revize",   ad: "Notlar uygulanıyor", ayri: true },   // revize turu: adım çizgisinde yer almaz
];
const IS_OMUR = 8 * 3600e3;
function isOf(r) {
  const x = r && r.is;
  if (!x || !x.adim) return null;
  const ts = Date.parse(x.tarih) || 0;
  if (Date.now() - ts > IS_OMUR) return null;
  const d = ISLER.find((a) => a.id === x.adim);
  const yuzde = Number.isFinite(x.yuzde) ? Math.max(0, Math.min(100, Math.round(x.yuzde))) : null;
  return { adim: x.adim, ad: d ? d.ad : String(x.adim), yuzde, ts, tarih: x.tarih };
}
const isMetni = (w) => w.ad + (w.yuzde != null ? ` · %${w.yuzde}` : "");

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

const CFG = Object.assign({ owner: "", repo: "", branch: "main", path: "data.json", api: "https://api.github.com" }, window.TRIGEMY || {});
if (!CFG.owner && location.hostname.endsWith(".github.io")) {
  CFG.owner = location.hostname.split(".")[0];
  CFG.repo = location.pathname.split("/").filter(Boolean)[0] || CFG.owner + ".github.io";
}
const REPO_API = CFG.owner && CFG.repo ? `${CFG.api}/repos/${CFG.owner}/${CFG.repo}` : "";
const API = REPO_API ? `${REPO_API}/contents/${CFG.path}` : "";
const OZEL_PATH = "ozel.json";
const OZEL_API = REPO_API ? `${REPO_API}/contents/${OZEL_PATH}` : "";
const TOKEN_KEY = "trigemy_gh_token";
const KEY_KEY = "trigemy_pano_anahtar";

const S = {
  data: { cekimler: [] }, sha: null, loaded: false,
  token: store.get(TOKEN_KEY), edit: false,
  view: "home", yeni: false,
  sekme: location.hash === "#yabanci" ? "yabanci" : location.hash === "#turkce" ? "tr" : store.get("trigemy_sekme") || "tr",
  tur: "", q: "", durumF: "", current: null, tab: "revize", saveTimer: null, saving: false, dirty: false,
  dek: null, enc: false, lastDoc: null, anahtarlar: [], myKeyId: null, myKeyStr: null, revize: {},   // dek: çözülmüş veri anahtarı
  ydek: null, ozel: null, ozelKeys: [], ozelSha: null, ozelDirty: false, secim: null,               // ydek: yönetici anahtarı
};

/* ---------- yardımcılar ---------- */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") n.textContent = v;
    else if (k === "style") n.style.cssText = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}
const svgNS = "http://www.w3.org/2000/svg";
function ico(d, size) {
  const s = document.createElementNS(svgNS, "svg");
  s.setAttribute("viewBox", "0 0 20 20"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true");
  if (size) s.style.cssText = `width:${size}px;height:${size}px`;
  s.innerHTML = d;
  return s;
}
const I = {
  play: '<path d="M7 4.5v11l9-5.5z" style="fill:currentColor;stroke:none"/>',
  rev: '<path d="M4 4h12v9H8l-4 3z"/>',
  yor: '<circle cx="10" cy="10" r="6.5"/><path d="M7.5 9h5M7.5 11.5h3"/>',
  cal: '<rect x="3.5" y="4.5" width="13" height="12" rx="2"/><path d="M3.5 8.5h13M7 2.5v4M13 2.5v4"/>',
  chk: '<path d="m4.5 10.5 3.5 3.5 7.5-8"/>',
  chk2: '<path d="m5 10.5 3.2 3 6.8-7" style="stroke-width:2.4"/>',
  spark: '<path d="M10 2.5l1.8 4.2 4.2 1.8-4.2 1.8L10 14.5l-1.8-4.2L4 8.5l4.2-1.8z"/>',
  lock: '<rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
  dl: '<path d="M10 3.5v9M6 9l4 4 4-4M4 16.5h12"/>',
};
const cssVar = (name) => `var(${name})`;
const trLower = (s) => (s || "").toLocaleLowerCase("tr");
function fmtGun(iso) {
  if (!iso) return "";
  const d = new Date(iso); if (isNaN(d)) return "";
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}
function fmtKisa(iso) {
  if (!iso) return "";
  const d = new Date(iso); if (isNaN(d)) return "";
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}
function fmtGoreli(iso) {
  if (!iso) return "";
  const t = new Date(iso).getTime(); if (isNaN(t)) return "";
  const dk = Math.round((Date.now() - t) / 60000);
  if (dk < 1) return "az önce";
  if (dk < 60) return dk + " dk önce";
  const sa = Math.round(dk / 60);
  if (sa < 24) return sa + " saat önce";
  const g = Math.round(sa / 24);
  if (g === 1) return "dün";
  if (g < 7) return g + " gün önce";
  return fmtKisa(iso);
}
const fmtSaatKisa = (ts) => new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
const bugunMu = (ts) => new Date(ts).toDateString() === new Date().toDateString();
const anOf = (ts) => (bugunMu(ts) ? "bugün " + fmtSaatKisa(ts) : fmtGoreli(new Date(ts).toISOString()));
// dil boşsa Türkçe; yabancı dil konuşan hocalar ayrı sekmede
const yabanci = (r) => !!r.dil && trLower(r.dil) !== "türkçe";
const sekmede = (r) => yabanci(r) === (S.sekme === "yabanci");
const cekimAdi = (r) => r.ad || (r.tur === "Ofis" ? "Ofis Çekimi" : r.tur + " Çekim");
const b64enc = (str) => { const b = new TextEncoder().encode(str); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = (b64) => new TextDecoder().decode(b64bytes(b64));
const b64bytes = (b64) => Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0));
const bytesb64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

// avatar: adın baş harfleri, addan türeyen sabit renk çifti
const GRAD = [["#7383ff", "#a37bff"], ["#43c58c", "#1f8f9b"], ["#f5a547", "#e0603d"], ["#b08cff", "#ff7ab6"], ["#4fb6ff", "#7383ff"], ["#ff8a65", "#f5a547"], ["#36c2c2", "#4f7cff"]];
const THUMB = ["linear-gradient(135deg,#2c3a6e,#141a2e 60%,#2b2140)", "linear-gradient(135deg,#1e4a44,#0f1a1e 60%,#22314a)", "linear-gradient(135deg,#4a3420,#16120e 60%,#3a2234)", "linear-gradient(135deg,#3b2a5e,#121020 60%,#1f3350)"];
const hashOf = (s) => { let x = 0; for (const c of s || "") x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
const basHarf = (s) => (s || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toLocaleUpperCase("tr");
const avStyle = (s) => { const g = GRAD[hashOf(s) % GRAD.length]; return `--a1:${g[0]};--a2:${g[1]}`; };
const av = (s, cls) => h("span", { class: "av" + (cls ? " " + cls : ""), style: avStyle(s), "aria-hidden": "true", text: basHarf(s) });

/* ---------- şifreleme ----------
   Veri rastgele bir veri anahtarıyla (AES-GCM) şifreli. Her erişim anahtarı bu veri anahtarını ayrı ayrı sarar;
   anahtar silinince onun sargısı da silinir, o kişi bir daha açamaz. Biçim sifrele.mjs ile aynı.
   ozel.json da aynı biçimde; ama onun anahtarını yalnız yönetici erişim anahtarları sarar. */
const KDF_ITER = 100000;
const ALFABE = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const normKey = (s) => (s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
function yeniAnahtar() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => ALFABE[x % ALFABE.length]).join("").match(/.{4}/g).join("-");
}
async function kek(n, salt, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(n), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function unwrapDek(doc, keyStr) {
  const n = normKey(keyStr);
  if (n.length < 12) return null;
  for (const a of doc.anahtarlar || []) {
    try {
      const k = await kek(n, b64bytes(a.salt), a.iter || KDF_ITER);
      const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64bytes(a.iv) }, k, b64bytes(a.k));
      return { dek: await crypto.subtle.importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]), id: a.id };
    } catch { /* bu sargı değil, sıradakine bak */ }
  }
  return null;
}
async function wrapEntry(id, keyStr, dek) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = await crypto.subtle.exportKey("raw", dek);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await kek(normKey(keyStr), salt, KDF_ITER), raw);
  return { id, iter: KDF_ITER, salt: bytesb64(salt), iv: bytesb64(iv), k: bytesb64(new Uint8Array(ct)) };
}
async function decryptDoc(doc, dek) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64bytes(doc.iv) }, dek, b64bytes(doc.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function encryptDoc(obj, dek, anahtarlar) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, dek, new TextEncoder().encode(JSON.stringify(obj)));
  return { sifreli: true, v: 2, iv: bytesb64(iv), ct: bytesb64(new Uint8Array(ct)), anahtarlar };
}

/* ---------- veri ---------- */
async function load({ quiet = false } = {}) {
  try {
    // İzleyiciler sitedeki kopyayı okur: GitHub API'nin anahtarsız kotası (saatte 60) aynı internet bağlantısındaki
    // herkes için ortak, ofisten 3-4 kişi bakınca doluyordu. Düzenleyen kişi (GitHub anahtarıyla) API'den okur:
    // sha ona lazım, site kopyası her kayıttan ~1 dk sonra yenilenir.
    let text = null;
    if (!S.token) {
      try { const r = await fetch(CFG.path + "?t=" + Date.now(), { cache: "no-store" }); if (r.ok) text = await r.text(); } catch {}
    }
    if (text == null && API) {
      const headers = { Accept: "application/vnd.github+json" };
      const tok = S.token || (REV() && REV().token);
      if (tok) headers.Authorization = "Bearer " + tok;
      const r = await fetch(`${API}?ref=${encodeURIComponent(CFG.branch)}`, { headers, cache: "no-store" });
      if (r.ok) { const j = await r.json(); S.sha = j.sha; text = b64dec(j.content); }
      else if (r.status === 401 && S.token) { logout("GitHub anahtarı geçersiz ya da süresi dolmuş. Yeniden bağlan."); }
    }
    if (text == null) throw new Error("data.json okunamadı");
    if (S.dirty || S.saving) return;   // kaydedilmemiş değişikliğin üstüne yazma
    const doc = JSON.parse(text);
    if (doc && doc.sifreli) {
      S.lastDoc = doc; S.anahtarlar = doc.anahtarlar || [];
      let plain = null;
      if (S.dek) { try { plain = await decryptDoc(doc, S.dek); } catch { S.dek = null; } }
      if (!plain && store.get(KEY_KEY)) {
        const u = await unwrapDek(doc, store.get(KEY_KEY));
        if (u) { S.dek = u.dek; S.myKeyId = u.id; S.myKeyStr = store.get(KEY_KEY); plain = await decryptDoc(doc, S.dek); }
        else store.set(KEY_KEY, null);   // anahtar silinmiş
      }
      if (!plain) { showLock(); return; }
      S.enc = true;
      setData(plain, doc.anahtarlar);
    } else {
      S.enc = false;
      setData(doc);
    }
    const ilk = !S.loaded || !S.data.cekimler.length;
    S.loaded = true;
    showMain();
    if (!quiet) banner("");
    if (ilk) rotaOku();
    render();
    loadRevize().then(() => { autoRevize(); render(); });
    loadOzel().then(render);
  } catch (e) {
    S.loaded = true;
    if (!S.data.cekimler.length) render();
    banner("Veriler yüklenemedi. Bağlantını kontrol edip sayfayı yenile.", "--danger");
    console.error(e);
  }
}
function normalize(d) {
  d = d && typeof d === "object" ? d : {};
  d.cekimler = Array.isArray(d.cekimler) ? d.cekimler.filter((x) => x && typeof x === "object") : [];
  for (const r of d.cekimler) {
    r.id = String(r.id || uid());
    if (!DURUMLAR.some((x) => x.id === r.durum)) r.durum = "bekliyor";
    if (!Array.isArray(r.gecmis)) r.gecmis = [];
  }
  return d;
}
const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = (o) => JSON.parse(JSON.stringify(o));
// S.base: depodan en son okunan/yazılan hal. Aynı anda başka biri kaydederse, bu tabana göre yalnız bizim değiştirdiğimiz
// kartlar onun halinin üstüne yazılır (eskiden bizim bütün halimiz onunkini siliyordu).
function setData(plain, anahtarlar) {
  S.data = normalize(plain); S.base = clone(S.data);
  if (anahtarlar) { S.anahtarlar = anahtarlar; S.baseKeys = clone(anahtarlar); }
}
const ayni = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function mergeList(base, mine, theirs) {
  const B = new Map((base || []).map((x) => [x.id, x])), M = new Map((mine || []).map((x) => [x.id, x]));
  const out = [], seen = new Set();
  for (const t of theirs || []) {
    seen.add(t.id);
    const b = B.get(t.id), m = M.get(t.id);
    if (!m) { if (!(b && ayni(b, t))) out.push(t); continue; }   // biz sildik; o arada onlar değiştirdiyse onlarınki kalır
    out.push(b && ayni(b, m) ? t : m);                             // biz dokunmadıysak onlarınki, dokunduysak bizimki
  }
  for (const m of mine || []) if (!seen.has(m.id) && (!B.has(m.id) || !ayni(B.get(m.id), m))) out.push(m);   // bizim eklediğimiz
  return out;
}
function mergeData(base, mine, theirs) {
  const out = { ...theirs };
  for (const k of ["cekimler", "erisim"]) out[k] = mergeList(base[k], mine[k], theirs[k]);
  if (!ayni(base.yukleme, mine.yukleme)) out.yukleme = mine.yukleme;
  out.guncelleme = mine.guncelleme;
  return out;
}

function mutate(fn, ozet) {
  fn();
  S.data.guncelleme = new Date().toISOString();
  S.dirty = true;   // ozet yalnız okunurluk için: depo herkese açık, kayıt açıklaması hep "Pano güncellendi"
  render();
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(save, 700);
  syncChip("Kaydediliyor…", "var(--st-revize)");
}

async function save(retry = true) {
  if (!S.token || !API) return;
  if (S.saving) { clearTimeout(S.saveTimer); S.saveTimer = setTimeout(save, 500); return; }
  S.saving = true; S.dirty = false;
  try {
    const sent = clone(S.data), sentKeys = clone(S.anahtarlar);
    const out = S.enc ? await encryptDoc(sent, S.dek, sentKeys) : sent;
    const body = JSON.stringify(out, null, 2) + "\n";
    const r = await fetch(API, {
      method: "PUT",
      headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + S.token, "Content-Type": "application/json" },
      // depo herkese açık: açıklamaya hoca adı yazılmaz (veri şifreli, açıklama değil)
      body: JSON.stringify({ message: "Pano güncellendi", content: b64enc(body), sha: S.sha || undefined, branch: CFG.branch }),
    });
    if (r.ok) {
      S.sha = (await r.json()).content.sha;
      S.base = sent; S.baseKeys = sentKeys;
      syncChip("Kaydedildi", "var(--ok)");
    } else if ((r.status === 409 || r.status === 422) && retry) {
      // dosya o arada başka biri tarafından kaydedilmiş: güncel hali oku, bizim değişikliklerimizi onun üstüne birleştir
      const g = await fetch(`${API}?ref=${encodeURIComponent(CFG.branch)}`, { headers: { Authorization: "Bearer " + S.token }, cache: "no-store" });
      if (!g.ok) throw new Error("güncel hal okunamadı: HTTP " + g.status);
      const j = await g.json(), doc = JSON.parse(b64dec(j.content));
      const theirs = normalize(doc.sifreli ? await decryptDoc(doc, S.dek) : doc);
      S.sha = j.sha;
      S.data = mergeData(S.base, S.data, theirs);
      if (doc.sifreli) S.anahtarlar = mergeList(S.baseKeys, S.anahtarlar, doc.anahtarlar);
      S.base = clone(theirs); S.baseKeys = clone(doc.anahtarlar || []);
      render();
      S.saving = false; return save(false);
    } else if (r.status === 401 || r.status === 403 || r.status === 404) {
      S.dirty = true;
      syncChip("Kaydedilemedi", "var(--danger)");
      banner("Kaydedilemedi: GitHub anahtarının bu depoya yazma izni yok (Contents: Read and write).", "--danger");
    } else throw new Error("HTTP " + r.status);
  } catch (e) {
    S.dirty = true;
    syncChip("Kaydedilemedi", "var(--danger)");
    banner("Değişiklik kaydedilemedi. İnternet bağlantısını kontrol et; sayfayı kapatmadan tekrar dene.", "--danger");
    console.error(e);
  } finally { S.saving = false; }
}

/* ---------- yönetici planları (ozel.json) ----------
   Revize gelince Claude maddeleri okur, kurgudaki yerlerine eşler ve bir plan yazar. Plan, hocaların anahtarıyla
   açılamayan ayrı bir dosyadadır: { planlar: { <çekim>: { asama, ozet, maddeler:[{tc,sn,metin,tur,durum}], onay } } }.
   Anahtarını yalnız "yönetici" işaretli erişim anahtarları sarar (pano sahibi ve Claude). */
const isAdmin = () => !!S.ydek;
const planOf = (id) => (S.ozel && S.ozel.planlar && S.ozel.planlar[id]) || null;
async function loadOzel() {
  if (!S.enc || !S.myKeyStr) return;
  try {
    let doc = null;
    if (S.token && OZEL_API) {
      const r = await fetch(`${OZEL_API}?ref=${encodeURIComponent(CFG.branch)}`, { headers: { Authorization: "Bearer " + S.token, Accept: "application/vnd.github+json" }, cache: "no-store" });
      if (r.ok) { const j = await r.json(); S.ozelSha = j.sha; doc = JSON.parse(b64dec(j.content)); }
      else if (r.status === 404) { S.ozelSha = null; await ozelKur(); return; }
    } else {
      const r = await fetch(OZEL_PATH + "?t=" + Date.now(), { cache: "no-store" });
      if (r.ok) doc = await r.json();
    }
    if (!doc || !doc.sifreli || S.ozelDirty) return;
    const u = S.ydek ? { dek: S.ydek } : await unwrapDek(doc, S.myKeyStr);
    if (!u) return;   // bu anahtar yönetici değil
    S.ydek = u.dek; S.ozelKeys = doc.anahtarlar || [];
    S.ozel = Object.assign({ planlar: {} }, await decryptDoc(doc, S.ydek));
    refreshPage();
  } catch (e) { console.error(e); }
}
// ozel.json yoksa: pano sahibi düzenleme moduna ilk girdiğinde kurulur, yalnız onun anahtarı açar
async function ozelKur() {
  if (!S.edit || !S.myKeyStr || !S.myKeyId || S.ydek) return;
  S.ydek = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  S.ozelKeys = [await wrapEntry(S.myKeyId, S.myKeyStr, S.ydek)];
  S.ozel = { planlar: {} };
  const me = (S.data.erisim || []).find((x) => x.id === S.myKeyId);
  if (me && !me.yonetici) mutate(() => { me.yonetici = true; }, "Yönetici anahtarı işaretlendi");
  await saveOzel();
}
async function saveOzel(retry = true) {
  if (!S.token || !OZEL_API || !S.ydek) return false;
  S.ozelDirty = true;
  try {
    const body = JSON.stringify(await encryptDoc(S.ozel, S.ydek, S.ozelKeys), null, 2) + "\n";
    const r = await fetch(OZEL_API, {
      method: "PUT", headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + S.token, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Pano güncellendi", content: b64enc(body), sha: S.ozelSha || undefined, branch: CFG.branch }),
    });
    if (r.ok) { S.ozelSha = (await r.json()).content.sha; S.ozelDirty = false; return true; }
    if ((r.status === 409 || r.status === 422) && retry) {
      // Claude o arada planı güncellemiş: güncel hali oku, çekim başına daha yeni olanı tut
      const g = await fetch(`${OZEL_API}?ref=${encodeURIComponent(CFG.branch)}`, { headers: { Authorization: "Bearer " + S.token }, cache: "no-store" });
      if (!g.ok) throw new Error("HTTP " + g.status);
      const j = await g.json(), doc = JSON.parse(b64dec(j.content)), theirs = await decryptDoc(doc, S.ydek);
      const out = { ...theirs, planlar: { ...(theirs.planlar || {}) } };
      for (const [id, p] of Object.entries(S.ozel.planlar || {})) {
        const t = out.planlar[id];
        if (!t || (p.guncelleme || "") >= (t.guncelleme || "")) out.planlar[id] = p;
      }
      const ids = new Set(S.ozelKeys.map((x) => x.id));
      S.ozelKeys = [...S.ozelKeys, ...(doc.anahtarlar || []).filter((x) => !ids.has(x.id) && (S.data.erisim || []).some((e) => e.id === x.id))];
      S.ozel = out; S.ozelSha = j.sha;
      return await saveOzel(false);
    }
    throw new Error("HTTP " + r.status);
  } catch (e) {
    console.error(e);
    S.ozelDirty = false;
    banner("Gizli plan kaydedilemedi. Bağlantını kontrol edip tekrar dene.", "--danger");
    return false;
  }
}
function planMutate(id, fn) {
  const p = planOf(id); if (!p) return;
  fn(p); p.guncelleme = new Date().toISOString();
  refreshPage();
  saveOzel().then(() => refreshPage());
}

/* ---------- revize durumu ----------
   Montajlandı ya da Yayında'daki bir karta, son durum değişikliğinden sonra revize isteği gelirse kart herkeste
   kendiliğinden Revizede'ye geçer (kayıt beklemeden). Pano sahibi düzenleme modundaysa ya da revize bekçisi
   çalışınca bu durum kalıcı olarak kaydedilir. */
const revlerOf = (r) => { const e = revOf(r.id); return [...e.dosyalar, ...e.notlar.filter((n) => n.tur === "revize")]; };
const yorumlarOf = (r) => revOf(r.id).notlar.filter((n) => n.tur === "yorum");
const sonDurumTs = (r) => Date.parse(r.gecmis.length ? r.gecmis[r.gecmis.length - 1].tarih : r.guncelleme) || 0;
// bu revize turunun başlangıcı: kartın en son Revizede dışı bir aşamaya geçtiği an
const turBasi = (r) => { for (let i = r.gecmis.length - 1; i >= 0; i--) if (r.gecmis[i].durum !== "revize") return Date.parse(r.gecmis[i].tarih) || 0; return 0; };
const sonRevTs = (r) => revlerOf(r).reduce((m, x) => Math.max(m, x.ts), 0);
// hoca "değişiklik gerekmiyor, onaylıyorum" dediyse: <çekim>/onay/ kaydı
const sonOnayTs = (r) => revOf(r.id).notlar.filter((n) => n.tur === "onay").reduce((m, x) => Math.max(m, x.ts), 0);
// otomatik taşıma bu özellik açıldıktan sonra gelen revizeler için: daha eski revizeler zaten elle işlendi
const OTO_BASLANGIC = Date.parse("2026-11-25T00:00:00+03:00");
function etkin(r) {
  const son = sonRevTs(r), ds = sonDurumTs(r), on = sonOnayTs(r);
  if (BITEN.has(r.durum) && son > OTO_BASLANGIC && son > ds && son > on) return "revize";
  if (r.durum === "montajlandi" && on > ds) return "yayinda";
  return r.durum;
}
function asamaOf(r) {
  if (r.durum !== "revize") return "geldi";
  const a = r.rev && r.rev.asama;
  if (!a) return "geldi";
  if ((a === "isleniyor" || a === "hazir") && sonRevTs(r) > (Date.parse(r.rev.tarih) || 0)) return "geldi";   // işlenirken yeni revize geldi
  return a;
}
const sicak = (r) => etkin(r) === "revize" && ["geldi", "analiz", "onay"].includes(asamaOf(r));
const yeniRevler = (r) => revlerOf(r).filter((x) => x.ts > turBasi(r));
function autoRevize() {
  if (!S.edit || !S.loaded) return;
  const now = new Date().toISOString();
  const kayan = S.data.cekimler.filter((r) => etkin(r) === "revize" && r.durum !== "revize");
  const tazele = S.data.cekimler.filter((r) => r.durum === "revize" && r.rev && asamaOf(r) !== r.rev.asama);
  const onaylanan = S.data.cekimler.filter((r) => r.durum === "montajlandi" && etkin(r) === "yayinda");
  if (!kayan.length && !tazele.length && !onaylanan.length) return;
  mutate(() => {
    for (const r of kayan) { r.durum = "revize"; r.guncelleme = now; r.gecmis.push({ durum: "revize", tarih: now, oto: true }); r.rev = { asama: "geldi", tarih: now }; }
    for (const r of tazele) r.rev = { asama: "geldi", tarih: now };
    for (const r of onaylanan) { r.durum = "yayinda"; r.guncelleme = now; r.gecmis.push({ durum: "yayinda", tarih: now, oto: "onay" }); delete r.is; }
  }, "Revize gelen kartlar Revizede'ye geçti");
}

/* ---------- görünüm ----------
   Ana sayfa "ne yapmam gerekiyor?" sırasıyla: sizi bekleyen videolar (montajlandı: hoca izleyip not bırakır),
   şu an hazırlananlar (kurguda + düzeltiliyor), sırada olanlar, tamamlananlar. Her yerde aynı 5 adımlık çizgi.
   Bir videoya basınca tam sayfa açılır: solda video, sağda notlar. */
const yon = () => isAdmin() || S.edit;
// pano sahibi: Claude'a dair yazıları ve düzeltme planını yalnız o görür (erişim anahtarında sahip:true; pano.mjs sahip <id>)
const sahip = () => !!S.myKeyId && !!((S.data.erisim || []).find((x) => x.id === S.myKeyId) || {}).sahip;
// ekranda görünen aşama adları (veri kimlikleri değişmez: bekliyor / montajda / montajlandi / revize / yayinda)
function gor(id) {
  const y = yon();
  return ({
    bekliyor:    { ad: "Sırada",       kisa: "Sırada",    renk: "sirada",   acik: "Çekim bize ulaştı, kurgu sırası bekliyor." },
    montajda:    { ad: "Kurguda",      kisa: "Kurguda",   renk: "kurgu",    acik: "Ses, kesimler, açılar, slaytlar ve renk hazırlanıyor." },
    montajlandi: { ad: y ? "Hoca kontrolünde" : "Kontrolünüzde", kisa: "Kontrolde", renk: "izleme", acik: y ? "İlk kurgu gönderildi, hocanın notları bekleniyor." : "İlk kurgu hazır. İzleyip notlarınızı bırakın." },
    revize:      { ad: "Düzeltiliyor", kisa: "Düzeltme",  renk: "duzeltme", acik: "Notlar tek tek uygulanıyor." },
    yayinda:     { ad: "Tamamlandı",   kisa: "Bitti",     renk: "bitti",    acik: "Videonun son hali hazır." },
  })[id] || { ad: id, kisa: id, renk: "sirada", acik: "" };
}
const sv = (id) => { const g = gor(id); return `--s:var(--c-${g.renk});--s-soft:var(--c-${g.renk}-s)`; };
const DI = Object.fromEntries(DURUMLAR.map((d, i) => [d.id, i]));
const HAT = ISLER.filter((a) => !a.ayri);
const SV = {
  play: '<path d="M6 4l10 6-10 6z" style="fill:currentColor;stroke:none"/>',
  right: '<path d="m8 5 5 5-5 5"/>',
  eye: '<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/><circle cx="10" cy="10" r="2.5"/>',
  note: '<path d="M4 4h12v9l-4 4H4z"/><path d="M12 17v-4h4"/>',
  clock: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/>',
  file: '<path d="M5 2.5h7l4 4V17a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 5 17z"/><path d="M12 2.5v4h4M8 11h5M8 14h5"/>',
  check: '<path d="m4 10 4 4 8-8"/>',
  bell: '<path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 2h-13z"/><path d="M8.5 18h3"/>',
  cog: '<circle cx="10" cy="10" r="2.5"/><path d="M10 2v2.5M10 15.5V18M2 10h2.5M15.5 10H18M4.3 4.3l1.8 1.8M13.9 13.9l1.8 1.8M4.3 15.7l1.8-1.8M13.9 6.1l1.8-1.8"/>',
  warn: '<path d="M10 3 2 17h16z"/><path d="M10 8v4M10 14.5v.5"/>',
  link: '<path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L10 5"/><path d="M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1"/>',
};
function toast(m, err) { const t = $("#toast"); t.textContent = m; t.classList.toggle("err", !!err); t.classList.add("on"); clearTimeout(toast.k); toast.k = setTimeout(() => t.classList.remove("on"), 3600); }
const gunFarki = (ts) => Math.floor((Date.now() - ts) / 86400000);
const bugun0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const gecikti = (r) => !!r.teslim && (r.durum === "bekliyor" || r.durum === "montajda") && new Date(r.teslim + "T23:59") < new Date();

function banner(text, color) {
  const b = $("#banner");
  b.textContent = text || ""; b.hidden = !text;
  if (color) b.style.setProperty("--c", cssVar(color));
}
function syncChip(text, color) {
  const s = $("#sync");
  if (!S.edit || !text) { s.hidden = true; return; }
  s.hidden = false; s.textContent = text; s.style.setProperty("--c", color);
}
function visible(r) {
  if (S.tur && r.tur !== S.tur) return false;
  if (S.q && !trLower(r.egitmen).includes(S.q) && !trLower(r.ad).includes(S.q) && !trLower(cekimAdi(r)).includes(S.q)) return false;
  return true;
}
const bySira = (a, b) => (a.sira ?? 1e9) - (b.sira ?? 1e9) || (a.egitmen || "").localeCompare(b.egitmen || "", "tr");

// video küçük resmi: Vimeo'dan gelirse gerçek kare, yoksa adından renkli bir çizim
function thumbEl(r, badge) {
  const v = vimeoParse(r.vimeo);
  const dur = h("span", { class: "dur mono" });
  const t = h("span", { class: "thumb", style: `--g:${THUMB[hashOf(r.egitmen) % THUMB.length]}` },
    h("span", { class: "tv" }), h("span", { class: "who" }), h("span", { class: "play" }, ico(SV.play)), dur,
    badge ? h("span", { class: "badge", text: badge }) : null);
  if (v) vimeoInfo(v).then((d) => {
    const u = thumbUrl(d); if (u) { t.style.backgroundImage = `url("${u}")`; t.classList.add("img"); }
    if (d && d.duration) dur.textContent = fmtSure(d.duration);
  });
  return t;
}
function stepsEl(r, big) {
  const st = etkin(r), c = DI[st];
  return h("div", { class: "steps" + (big ? " big" : ""), style: sv(st), "aria-label": "Aşama: " + gor(st).ad },
    DURUMLAR.map((d, i) => h("div", { class: "st " + (i < c || st === "yayinda" ? "done" : i === c ? "cur" : "") },
      h("span", { class: "bub" }), h("span", { class: "lbl", text: big ? gor(d.id).ad : gor(d.id).kisa }))));
}
// düzeltme listesi (Claude planının herkese açık özeti; r.duzeltme)
function duzListe(r) { const d = r.duzeltme; return d && Array.isArray(d.maddeler) && d.maddeler.length ? d : null; }
function duzSay(r) {
  const d = duzListe(r);
  if (d) return { n: d.maddeler.length, tamam: d.maddeler.filter((m) => m.durum === "yapildi" || m.durum === "yapilamadi").length };
  if (r.rev && r.rev.n) return { n: r.rev.n, tamam: r.rev.bitti || 0 };
  return null;
}
// satırdaki "şu an" cümlesi
function durumCumlesi(r) {
  const st = etkin(r), w = isOf(r);
  if (st === "montajda") {
    const i = w ? HAT.findIndex((a) => a.id === w.adim) : -1;
    return { b: w ? "Şu an: " + w.ad : "Kurgu yapılıyor", canli: !!w,
      s: [i >= 0 ? `${i + 1}. adım / ${HAT.length}` : null, r.teslim ? (gecikti(r) ? "Teslim tarihi geçti" : "Tahmini teslim " + fmtKisa(r.teslim)) : null].filter(Boolean).join(" · ") || "Kurgu sürüyor",
      p: i >= 0 ? (w.yuzde != null ? (i + w.yuzde / 100) / HAT.length : (i + 0.5) / HAT.length) : null };
  }
  if (st === "revize") {
    const a = asamaOf(r), say = duzSay(r);
    const b = w && w.adim !== "revize" ? "Şu an: " + w.ad : a === "geldi" ? "Notlar ekibe ulaştı" : (a === "analiz" || a === "onay") ? "Notlar inceleniyor" : a === "hazir" ? "Düzeltmeler bitti" : "Notlar uygulanıyor";
    return { b, canli: a === "isleniyor" || !!w, s: say ? `${say.n} maddenin ${say.tamam} tanesi tamam` : (yeniRevler(r).length ? `${yeniRevler(r).length} not geldi` : "Notlar okunuyor"),
      p: say && (a === "isleniyor" || a === "hazir") ? say.tamam / Math.max(1, say.n) : null };
  }
  if (st === "montajlandi") return { b: "İzlenmeyi bekliyor", s: "İlk kurgu " + fmtGoreli(new Date(sonDurumTs(r)).toISOString()) + " hazırlandı" };
  if (st === "bekliyor") return { b: "Kurgu sırasında", s: r.teslim ? "Planlanan teslim " + fmtKisa(r.teslim) : "Teslim tarihi henüz yok" };
  return { b: "Tamamlandı", s: fmtGoreli(new Date(sonDurumTs(r)).toISOString()) };
}
const kimEl = (r) => h("span", { class: "who-c" }, av(r.egitmen), h("span", null, h("b", { text: r.egitmen || "İsimsiz" }), h("small", { text: [cekimAdi(r), yabanci(r) ? r.dil : null].filter(Boolean).join(" · ") })));

function render() {
  if (S.view === "page") { renderPage(); return; }
  renderHome();
}
function renderHome() {
  $("#home").hidden = false; $("#page").hidden = true;
  const y = yon();
  const me = benimAdim();
  const ilk = me && me !== "İsimsiz" ? me.split(/\s+/)[0] : "";
  $("#hello-t").textContent = ilk ? `Merhaba ${ilk}` : "Merhaba";
  $("#btn-add").hidden = !S.edit;
  $("#btn-keys").hidden = !(S.edit && S.enc);
  $("#btn-forget").hidden = !S.enc;
  $("#btn-mode").hidden = !(y || S.token);
  $("#btn-mode").textContent = S.edit ? "Düzenlemeyi kapat" : "Düzenle";
  $("#btn-edit-foot").hidden = y || !!S.token || !S.loaded;
  $("#foot-upd").textContent = S.data.guncelleme ? "Son güncelleme: " + fmtGoreli(S.data.guncelleme) : "";

  const dilde = S.data.cekimler.filter(sekmede);
  const all = dilde.filter(visible);
  const say = Object.fromEntries(DURUMLAR.map((d) => [d.id, all.filter((r) => etkin(r) === d.id).length]));
  // özet cümlesi
  const oz = [];
  if (say.montajlandi) oz.push(h("span", null, h("b", { text: `${say.montajlandi} video` }), y ? " hocaların kontrolünde" : " izlemenizi bekliyor"));
  if (say.montajda + say.revize) oz.push(h("span", null, h("b", { text: String(say.montajda + say.revize) }), " video hazırlanıyor"));
  if (say.yayinda) oz.push(h("span", null, h("b", { text: String(say.yayinda) }), " video tamamlandı"));
  $("#hello-p").replaceChildren(...(!S.loaded ? ["Videolar yükleniyor…"] : oz.length ? oz.flatMap((x, i) => (i ? [" · ", x] : [x])) : ["Şu an gösterilecek video yok."]));

  renderTodo(dilde);
  // yol haritası: her aşama, ne demek olduğu ve sayısı; basınca yalnız o aşama
  const road = $("#road");
  road.setAttribute("aria-busy", String(!S.loaded));
  road.replaceChildren(...DURUMLAR.map((d, i) => { const g = gor(d.id); return h("button", {
    type: "button", "aria-pressed": String(S.durumF === d.id), style: sv(d.id), title: S.durumF === d.id ? "Hepsini göster" : "Yalnız bu aşamayı göster",
    onclick: () => { S.durumF = S.durumF === d.id ? "" : d.id; renderHome(); },
  }, h("span", { class: "rn" }, h("i", { text: String(i + 1) }), h("span", { class: "full", text: g.ad }), h("span", { class: "short", text: g.kisa })),
    h("span", { class: "rc mono", text: S.loaded ? String(say[d.id]) : "–" }), h("span", { class: "rd", text: g.acik })); }));
  // süzgeçler
  const yabN = S.data.cekimler.filter(yabanci).length;
  $("#dil-chips").replaceChildren(...[["tr", "Türkçe eğitmenler", S.data.cekimler.length - yabN], ["yabanci", "Yabancı dil eğitmenleri", yabN]].map(([k, ad, n]) =>
    h("button", { class: "chip", type: "button", "aria-pressed": String(S.sekme === k), onclick: () => {
      S.sekme = k; store.set("trigemy_sekme", k);
      try { history.replaceState(history.state, "", k === "yabanci" ? "#yabanci" : location.pathname + location.search); } catch {}
      renderHome();
    } }, ad, h("b", { text: String(n) }))));
  $("#tur-chips").replaceChildren(...["", "Teorik", "Klinik", "Ofis"].map((t) =>
    h("button", { class: "chip", type: "button", "aria-pressed": String(S.tur === t), onclick: () => { S.tur = t; renderHome(); } }, t || "Tüm çekimler")));

  const lists = $("#lists");
  if (!S.loaded) { lists.replaceChildren(h("div", { class: "skel" }), h("div", { class: "skel", style: "margin-top:14px" })); return; }
  const by = (id) => all.filter((r) => etkin(r) === id && (!S.durumF || S.durumF === id)).sort(bySira);
  const bek = by("montajlandi"), haz = [...by("revize"), ...by("montajda")], sir = by("bekliyor"), bit = by("yayinda").sort((a, b) => sonDurumTs(b) - sonDurumTs(a));
  const out = [];
  if (bek.length) out.push(h("section", { class: "sec", style: sv("montajlandi") },
    h("div", { class: "sec-h" }, h("span", { class: "dot" }), h("h2", { text: y ? "Hocaların kontrolünde" : "Sizi bekleyen videolar" }), h("span", { class: "cnt", text: String(bek.length) }),
      h("p", { text: y ? "İlk kurgu gönderildi; hocanın notları ya da onayı bekleniyor." : "İlk kurgu hazır. İzleyin; değişmesini istediğiniz yerde durdurup not yazın." })),
    h("div", { class: "wait" }, bek.map((r) => h("button", { class: "wcard", type: "button", onclick: () => openPage(r.id) }, thumbEl(r, "Yeni kurgu"),
      h("span", { class: "wbody" }, h("h3", { text: r.egitmen }), h("span", { class: "sub", text: [cekimAdi(r), yabanci(r) ? r.dil : null].filter(Boolean).join(" · ") }),
        h("span", { class: "msg", text: y ? `Hocaya ${fmtGoreli(new Date(sonDurumTs(r)).toISOString())} gönderildi.` : "Montaj bitti. Bir göz atıp notlarınızı bırakın." }),
        h("span", { class: "cta" }, ico(SV.eye), y ? "Aç" : "İzle ve not bırak")))))));
  if (haz.length) out.push(h("section", { class: "sec", style: sv("montajda") },
    h("div", { class: "sec-h" }, h("span", { class: "dot" }), h("h2", { text: "Şu an hazırlananlar" }), h("span", { class: "cnt", text: String(haz.length) })),
    h("div", { class: "rows" }, haz.map((r) => { const d = durumCumlesi(r); return h("button", { class: "row", type: "button", style: sv(etkin(r)), onclick: () => openPage(r.id) },
      kimEl(r), stepsEl(r),
      h("span", { class: "now" }, h("b", null, d.canli ? h("span", { class: "pulse" }) : null, d.b), h("small", { text: d.s }), d.p != null ? h("span", { class: "bar" }, h("i", { style: `width:${Math.round(d.p * 100)}%` })) : null),
      ico(SV.right)); }))));
  if (sir.length) out.push(h("section", { class: "sec", style: sv("bekliyor") },
    h("div", { class: "sec-h" }, h("span", { class: "dot" }), h("h2", { text: "Sırada bekleyenler" }), h("span", { class: "cnt", text: String(sir.length) }), h("p", { text: "Çekimi bize ulaştı, kurguya sırayla alınacak." })),
    h("div", { class: "queue" }, sir.map((r) => h("button", { class: "qitem", type: "button", onclick: () => openPage(r.id) }, kimEl(r),
      h("em", { class: gecikti(r) ? "late" : "", text: r.teslim ? (gecikti(r) ? "Gecikti · " : "") + fmtKisa(r.teslim) : "Tarih yok" }))))));
  if (bit.length) out.push(h("section", { class: "sec", style: sv("yayinda") },
    h("div", { class: "sec-h" }, h("span", { class: "dot" }), h("h2", { text: "Tamamlananlar" }), h("span", { class: "cnt", text: String(bit.length) })),
    h("div", { class: "done-grid" }, bit.map((r) => h("button", { class: "dcard", type: "button", onclick: () => openPage(r.id) }, thumbEl(r),
      h("span", null, h("b", { text: r.egitmen }), h("small", { text: `${cekimAdi(r)} · ${fmtGoreli(new Date(sonDurumTs(r)).toISOString())}` })))))));
  if (!out.length) out.push(h("div", { class: "empty", text: S.q || S.tur || S.durumF ? "Bu süzgeçle eşleşen video yok." : S.sekme === "yabanci" ? "Henüz yabancı dil çekimi eklenmedi." : "Henüz çekim eklenmedi." }));
  lists.replaceChildren(...out);
}

// yönetici: yapılması gerekenler
function renderTodo(all) {
  const box = $("#todo");
  if (!yon() || !S.loaded) { box.hidden = true; return; }
  const it = [];
  for (const r of all.filter(sicak).sort((a, b) => sonRevTs(b) - sonRevTs(a))) {
    const a = asamaOf(r), plan = planOf(r.id), n = yeniRevler(r).length;
    it.push(plan && a === "onay" && sahip()
      ? { s: "revize", ic: SV.note, b: `${r.egitmen} · düzeltme planı hazır`, t: `${(plan.maddeler || []).length} madde · onayınızı bekliyor`, btn: "Planı gör", warm: true, id: r.id }
      : { s: "revize", ic: SV.note, b: `${r.egitmen} · ${n || revlerOf(r).length} yeni not geldi`, t: sahip() ? (a === "analiz" ? "Claude notları okuyor" : "Claude okuyup plan çıkaracak") : "Notlar inceleniyor", btn: "Aç", id: r.id });
  }
  for (const r of all.filter((x) => x.durum === "montajlandi" && etkin(x) === "yayinda")) it.push({ s: "yayinda", ic: SV.check, b: `${r.egitmen} videoyu onayladı`, t: "Değişiklik istemedi; Tamamlandı'ya geçti", btn: "Aç", id: r.id });
  for (const r of all.filter((x) => etkin(x) === "montajda" && x.is && x.is.adim === "yukleme")) it.push({ s: "montajlandi", ic: SV.link, b: `${r.egitmen} · video hazır`, t: "Vimeo'ya yükleyip linkini ekleyin; hocaya gider", btn: "Link ekle", warm: true, id: r.id });
  for (const r of all.filter((x) => etkin(x) === "revize" && asamaOf(x) === "hazir")) it.push({ s: "yayinda", ic: SV.link, b: `${r.egitmen} · düzeltmeler bitti`, t: "Yeni hali Vimeo'ya yükleyip linkini ekleyin", btn: "Link ekle", warm: true, id: r.id });
  for (const r of all.filter((x) => etkin(x) === "montajlandi")) {
    if (!vimeoParse(r.vimeo)) it.push({ s: "montajlandi", ic: SV.link, b: `${r.egitmen} · Vimeo linki eksik`, t: "Hoca videoyu izleyemiyor", btn: "Ekle", id: r.id });
    else { const g = gunFarki(sonDurumTs(r)); if (g >= 3 && !revlerOf(r).some((x) => x.ts > sonDurumTs(r))) it.push({ s: "montajlandi", ic: SV.clock, b: `${r.egitmen} · ${g} gündür not gelmedi`, t: "İlk kurgu izlenmemiş olabilir; hocaya hatırlatabilirsiniz", btn: "Aç", id: r.id }); }
  }
  for (const r of all.filter(gecikti)) it.push({ s: "bekliyor", ic: SV.warn, b: `${r.egitmen} · teslim tarihi geçti`, t: `Planlanan: ${fmtGun(r.teslim)}`, btn: "Aç", id: r.id });
  box.hidden = !it.length;
  box.replaceChildren(h("div", { class: "todo-h" }, ico(SV.bell), "Sizin yapmanız gerekenler", h("span", { class: "n", text: String(it.length) })),
    ...it.slice(0, 8).map((x) => h("div", { class: "titem", style: sv(x.s) }, h("span", { class: "ic" }, ico(x.ic)),
      h("p", null, h("b", { text: x.b }), h("span", { text: x.t })),
      h("button", { class: "btn" + (x.warm ? " warm" : ""), type: "button", text: x.btn, onclick: () => openPage(x.id, x.btn === "Link ekle" ? { focus: "#v-hizli" } : x.btn === "Ekle" ? { focus: "#f-vimeo" } : {}) }))));
}

/* ---------- video sayfası ---------- */
function openPage(id, opts = {}) {
  S.current = id; S.view = "page"; S.secim = null; S.yeni = !id;
  try { history.pushState({ v: id || "yeni" }, "", "#v=" + (id || "yeni")); } catch {}
  renderPage(opts);
  scrollTo(0, 0);
  if (opts.focus) setTimeout(() => { const e = $(opts.focus); if (e) e.focus(); }, 60);
}
function closePage(push = true) {
  S.view = "home"; S.current = null; S.yeni = false; stopMedia();
  if (push) { try { history.pushState(null, "", S.sekme === "yabanci" ? "#yabanci" : location.pathname + location.search); } catch {} }
  renderHome(); scrollTo(0, 0);
}
addEventListener("popstate", () => {
  const m = location.hash.match(/^#v=(.+)$/);
  if (m && (m[1] === "yeni" || S.data.cekimler.some((x) => x.id === m[1]))) { S.current = m[1] === "yeni" ? null : m[1]; S.yeni = m[1] === "yeni"; S.view = "page"; renderPage(); }
  else if (S.view === "page") closePage(false);
});
$("#btn-back").addEventListener("click", () => closePage());
$("#home-link").addEventListener("click", (e) => { e.preventDefault(); if (S.view === "page") closePage(); else scrollTo(0, 0); });
const refreshPage = () => { if (S.view === "page") renderPage(); };
const curR = () => S.current && S.data.cekimler.find((x) => x.id === S.current);

const CALLOUT = {
  bekliyor: (r) => [SV.clock, "Bu çekim kurgu sırasında", r.teslim ? `Planlanan teslim ${fmtGun(r.teslim)}. Kurguya başlanınca bu sayfada adım adım görünecek.` : "Kurguya başlanınca bu sayfada adım adım görünecek."],
  montajda: (r) => { const w = isOf(r); return [SV.cog, "Kurgu yapılıyor", (w ? `Şu an: ${w.ad.toLocaleLowerCase("tr")}. ` : "") + "Video hazır olunca bu sayfada izleyebileceksiniz."]; },
  montajlandi: () => yon() ? [SV.eye, "Hocanın kontrolünde", "İlk kurgu hocaya gönderildi. Notları gelince burada ve yapılacaklar listenizde görünür."]
    : [SV.eye, "Bu video sizin kontrolünüzde", "İzleyin; değişmesini istediğiniz yerde durdurup sağa not yazın. Bitince “Notları gönder”e basın. Değişiklik gerekmiyorsa “Onaylıyorum” deyin."],
  revize: (r) => { const say = duzSay(r), a = asamaOf(r);
    return [SV.note, a === "hazir" ? "Düzeltmeler bitti" : a === "isleniyor" ? (yon() ? "Notlar uygulanıyor" : "Notlarınız uygulanıyor") : (yon() ? "Notlar inceleniyor" : "Notlarınız inceleniyor"),
      a === "hazir" ? "Videonun yeni hali hazırlanıyor; yüklenince buradan izleyebilirsiniz."
        : say ? `${say.n} maddenin ${say.tamam} tanesi tamam. Her maddenin durumu notlar listesinde.` : "Notlar okunup kurgudaki yerlerine eşleniyor. Uygulanmaya başlayınca her madde sağda işaretlenecek."]; },
  yayinda: () => [SV.check, "Video tamamlandı", "Bu, videonun son hali. Yine de bir şey gözünüze çarparsa not bırakabilirsiniz."],
};

function renderPage(opts = {}) {
  $("#home").hidden = true; $("#page").hidden = false;
  $("#btn-mode").hidden = !(yon() || S.token);
  $("#btn-mode").textContent = S.edit ? "Düzenlemeyi kapat" : "Düzenle";
  const r = curR();
  if (!r && !(S.yeni && S.edit)) {
    if (!S.loaded) return;
    closePage(false); return;
  }
  if (!r) {   // yeni çekim
    $("#pg-head").replaceChildren(h("span", { class: "av lg", style: avStyle("Yeni"), text: "+" }), h("div", null, h("h1", { text: "Yeni çekim" }), h("div", { class: "sub", text: "Bilgileri doldurup kaydedin" })));
    $("#pg-journey").hidden = true; $("#pg-notes").hidden = true; stopMedia(); $("#pg-pending").replaceChildren(); $("#pg-plan").replaceChildren();
    $("#pg-admin").replaceChildren(adminForm(null));
    return;
  }
  const st = etkin(r), g = gor(st);
  $("#pg-head").replaceChildren(...[av(r.egitmen, "lg"),
    h("div", null, h("h1", { text: r.egitmen }), h("div", { class: "sub", text: [cekimAdi(r), yabanci(r) ? r.dil : null, r.sira ? "#" + r.sira : null].filter(Boolean).join(" · ") })),
    h("span", { class: "sp" }),
    safeUrl(r.link) ? h("a", { class: "btn", href: safeUrl(r.link), target: "_blank", rel: "noopener noreferrer" }, ico(I.dl), "İndir") : null,
    h("span", { class: "tag", style: sv(st) }, g.ad)].filter(Boolean));
  const [ic, b, s] = CALLOUT[st](r);
  const j = $("#pg-journey"); j.hidden = false; j.setAttribute("style", sv(st));
  j.replaceChildren(stepsEl(r, true), h("div", { class: "callout" }, h("span", { class: "ic" }, ico(ic)), h("div", null, h("b", { text: b }), h("span", { text: s }))));

  // video ya da "henüz hazır değil"
  const v = vimeoParse(r.vimeo);
  const vk = S.edit ? vimeoKutusu(r) : null;   // yönetici: Vimeo linkini yapıştırma kutusu en görünür yerde
  if (v) { $("#pg-pending").replaceChildren(...(vk ? [vk] : [])); showMedia(v, opts); }
  else { stopMedia(); $("#pg-pending").replaceChildren(...[vk, pendingEl(r)].filter(Boolean)); }
  renderPlan(r);
  $("#pg-admin").replaceChildren(...(S.edit ? [adminForm(r)] : isAdmin() ? [h("p", { class: "muted", style: "margin:0;font-size:13.5px" }, "Aşamayı, Vimeo linkini ya da bilgileri değiştirmek için üstteki ", h("b", { text: "Düzenle" }), "'ye basın.")] : []));
  renderNotes(r);
  renderRail();
}
function pendingEl(r) {
  const st = etkin(r), w = isOf(r), c = st === "montajda" && w ? HAT.findIndex((a) => a.id === w.adim) : -1;
  const kurgu = st === "montajda";
  return h("div", { class: "novideo", style: sv(st) },
    h("span", { class: "tag" }, kurgu ? h("span", { class: "pulse" }) : null, kurgu ? "Çalışılıyor" : st === "bekliyor" ? "Sırada" : "Video bekleniyor"),
    h("h3", { text: "Video henüz hazır değil" }),
    h("p", { text: kurgu ? (c >= 0 ? "Kurgu adımları:" : "Kurgu adımları (sırasıyla):") : st === "bekliyor" ? "Kurguya başlanınca adımlar burada işaretlenecek." : "Video yüklenince burada izleyebileceksiniz." }),
    kurgu || st === "bekliyor" ? h("ul", { class: "substeps" }, HAT.map((a, i) => h("li", { class: i < c ? "ok" : i === c ? "cur" : "" }, h("i"), a.ad))) : null);
}

// notlar paneli: düzeltme listesi (madde durumları) + yazma kutusu + gönderilen notlar
function renderNotes(r) {
  const box = $("#pg-notes"); box.hidden = false;
  const st = etkin(r), video = !!vimeoParse(r.vimeo);
  const acik = !!(REV() && S.dek);
  const yazilir = acik && video && ["montajlandi", "revize", "yayinda"].includes(st);
  const kayit = [...revlerOf(r), ...yorumlarOf(r)].sort((a, b) => b.ts - a.ts);
  const taslak = taslaklar(r.id);
  const duz = duzListe(r), say = duzSay(r);

  const head = h("div", { class: "notes-h" }, h("h2", null, "Notlar ", kayit.length + taslak.length ? h("span", { text: String(kayit.length + taslak.length) }) : null),
    h("p", { text: yazilir ? (st === "montajlandi" ? "Her not, videoyu durdurduğunuz ana eklenir." : "Yeni bir not, düzeltme isteği olarak ekibe gider.") : !video && st !== "yayinda" ? "Video hazır olunca buradan not bırakabileceksiniz." : !acik ? "Not bırakma henüz açık değil." : "Bu videoya gelen notlar." }));
  const parts = [head];
  const scroll = h("div", { class: "nscroll" });
  if (say && duz) scroll.append(h("div", { class: "prog", style: sv(st === "yayinda" ? "yayinda" : "revize") }, h("b", { text: `${say.tamam} / ${say.n}` }), " ", h("span", { text: "madde tamamlandı" }), h("div", { class: "bar" }, h("i", { style: `width:${(say.tamam / Math.max(1, say.n)) * 100}%` }))));
  if (yazilir) scroll.append(composerFor(r));
  // taslaklar
  if (taslak.length) scroll.append(h("p", { class: "nsec", text: "Gönderilmemiş notlarınız" }), h("ul", { class: "nlist" }, taslak.map((x, i) => noteRow({
    sn: x.sn, metin: x.metin, dosya: x.file ? { ad: x.file.name, boyut: x.file.size } : null, badge: ["taslak", "Taslak · henüz gönderilmedi"],
    sil: () => { taslakSil(r.id, i); renderNotes(r); renderRail(); } }))));
  // düzeltme listesi: hocalar her maddenin durumunu görür
  if (duz) scroll.append(h("p", { class: "nsec", text: "Düzeltme listesi" }), h("ul", { class: "nlist" }, duz.maddeler.map((m) => noteRow({
    sn: Number.isFinite(m.sn) ? m.sn : null, tc: m.tc, metin: m.metin,
    badge: m.durum === "yapildi" ? ["yapildi", "✓ Yapıldı"] : m.durum === "yapilamadi" ? ["yapilamadi", "Yapılamadı"] : ["bekliyor", "Sırada"], neden: m.neden }))));
  // gönderilen notlar ve yorumlar
  if (kayit.length) scroll.append(h("p", { class: "nsec", text: duz ? "Gönderilen notlar" : "Notlar" }), h("ul", { class: "nlist" }, kayit.map((it) => kayitEl(r, it))));
  if (!kayit.length && !taslak.length && !duz) scroll.append(h("ul", { class: "nlist" }, h("li", { class: "note empty-note", text: yazilir ? "Henüz not yok. İlk notunuzu yukarıdan yazın." : "Henüz not yok." })));
  parts.push(scroll);
  // gönder / onayla
  if (yazilir && (taslak.length || st === "montajlandi")) {
    const gonder = h("button", { class: "btn pri lg", type: "button", disabled: !taslak.length, text: taslak.length ? `Notları montaj ekibine gönder (${taslak.length})` : "Notları montaj ekibine gönder" });
    const durum = h("span", { class: "hint", text: taslak.length ? "Notlarınız gönderilene kadar yalnız bu cihazda durur." : "" });
    gonder.addEventListener("click", () => notlariGonder(r, gonder, durum));
    const onay = st === "montajlandi" && !taslak.length && !yon() ? h("button", { class: "btn ok", type: "button" }, ico(SV.check), "Değişiklik gerekmiyor, onaylıyorum") : null;
    if (onay) onay.addEventListener("click", async () => {
      if (!onay.dataset.emin) { onay.dataset.emin = "1"; onay.lastChild.textContent = "Emin misiniz? Evet, video hazır"; return; }
      onay.disabled = true;
      try { await notYaz(r.id, "onay", "Video onaylandı", null, null); render(); toast("Teşekkürler! Video tamamlandı olarak işaretlendi."); }
      catch { onay.disabled = false; toast("Gönderilemedi. İnternet bağlantınızı kontrol edin.", true); }
    });
    parts.push(h("div", { class: "notes-f" }, gonder, onay, durum));
  }
  box.replaceChildren(...parts);
}
function noteRow(x) {
  const tcEl = Number.isFinite(x.sn) ? h("button", { class: "ts mono", type: "button", title: "Videoda bu ana git", text: fmtSure(x.sn), onclick: () => seek(x.sn) })
    : x.tc ? h("span", { class: "ts mono", text: x.tc.replace(/^00:/, "") }) : h("span", { class: "ts none", text: "Genel" });
  return h("li", { class: "note" }, tcEl,
    x.metin ? h("p", { text: x.metin }) : h("p", { class: "muted", text: x.dosya ? "Dosya eklendi" : "" }),
    x.dosya ? h("span", { class: "file" }, ico(SV.file), h("span", { text: x.dosya.ad + (x.dosya.boyut ? ` · ${Math.max(1, Math.round(x.dosya.boyut / 1024))} KB` : "") }), x.indir || null) : null,
    h("span", { class: "meta" }, x.badge ? h("span", { class: "st-badge " + x.badge[0], text: x.badge[1] }) : null, x.yazan ? x.yazan : null, x.zaman ? h("time", { text: x.zaman }) : null,
      x.sil ? h("button", { class: "del", type: "button", text: x.silMetin || "Sil", onclick: x.sil }) : null),
    x.neden ? h("span", { class: "why", text: x.neden }) : null);
}
function kayitEl(r, it) {
  const li = h("li", { class: "note" }, h("span", { class: "ts none", text: "…" }), h("p", { class: "muted", text: "Yükleniyor…" }));
  const doldur = (k) => {
    const ad = k.yazan || (it.eski ? "Yüklenen dosya" : "İsimsiz");
    const silebilir = !it.eski && (S.edit || (k.yazanId && k.yazanId === S.myKeyId));
    let indir = null;
    if (k.dosya) {
      indir = h("button", { class: "btn small", type: "button", text: "İndir" });
      indir.addEventListener("click", async () => { indir.disabled = true; try { await downloadRevize(k.dosya.path); } catch { indir.textContent = "İndirilemedi"; } finally { indir.disabled = false; } });
    }
    const yeni = noteRow({ sn: Number.isFinite(k.sn) ? k.sn : null, metin: k.metin, dosya: k.dosya, indir,
      badge: it.tur === "yorum" ? ["yorum", "Yorum"] : null, yazan: ad, zaman: fmtGoreli(k.tarih || new Date(it.ts).toISOString()),
      sil: silebilir ? async (e) => {
        const b = e.currentTarget;
        if (!b.dataset.onay) { b.dataset.onay = "1"; b.textContent = "Silinsin mi? Evet"; return; }
        b.disabled = true;
        try { await notSil(r.id, it.path, k); render(); } catch { b.disabled = false; b.textContent = "Silinemedi"; }
      } : null });
    li.replaceWith(yeni);
  };
  if (it.eski) setTimeout(() => doldur({ metin: "", yazan: "", tarih: new Date(it.ts).toISOString(), dosya: { path: it.path, ad: "Revize dosyası" } }), 0);
  else if (NOTLAR.has(it.path)) setTimeout(() => doldur(NOTLAR.get(it.path)), 0);
  else notOku(it.path).then((k) => { doldur(k); renderRail(); }).catch(() => li.replaceChildren(h("span"), h("p", { class: "muted", text: "Bu kayıt okunamadı." })));
  return li;
}

// taslak notlar: gönderilene kadar bu cihazda (metin localStorage'da, eklenen dosya yalnız bu oturumda)
const TASLAK = new Map();
function taslaklar(cid) {
  if (!TASLAK.has(cid)) { let a = []; try { a = JSON.parse(store.get("trigemy_taslak_" + cid) || "[]"); } catch {} TASLAK.set(cid, Array.isArray(a) ? a : []); }
  return TASLAK.get(cid);
}
const taslakKaydet = (cid) => store.set("trigemy_taslak_" + cid, taslaklar(cid).length ? JSON.stringify(taslaklar(cid).map(({ sn, metin }) => ({ sn, metin }))) : null);
function taslakEkle(cid, x) { taslaklar(cid).push(x); taslaklar(cid).sort((a, b) => (a.sn ?? -1) - (b.sn ?? -1)); taslakKaydet(cid); }
function taslakSil(cid, i) { taslaklar(cid).splice(i, 1); taslakKaydet(cid); }
async function notlariGonder(r, btn, durum) {
  const list = taslaklar(r.id); if (!list.length) return;
  btn.disabled = true;
  let ok = 0;
  try {
    while (list.length) {
      const x = list[0];
      durum.textContent = x.file ? `“${x.file.name}” yükleniyor…` : `Gönderiliyor… (${ok + 1})`;
      await notYaz(r.id, "revize", x.metin || "", Number.isFinite(x.sn) ? x.sn : null, x.file || null);
      list.shift(); taslakKaydet(r.id); ok++;
    }
    render();
    toast(`${ok} not montaj ekibine ulaştı. Düzeltmeleri bu sayfadan takip edebilirsiniz.`);
  } catch {
    taslakKaydet(r.id); render();
    toast("Bazı notlar gönderilemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.", true);
  }
}
const KABUL = ".pdf,.doc,.docx,.txt,.rtf,.odt,.pages,.md,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*";
// yazma kutusu: sayfa yenilense de aynı öğe kalır (yazılan metin kaybolmaz)
const COMP = { cid: null, el: null };
function composerFor(r) {
  if (COMP.cid === r.id && COMP.el) { stampLabel(); return COMP.el; }
  let file = null, zaman = true;
  const ta = h("textarea", { id: "c-metin", rows: "3", "aria-label": "Not", placeholder: "Örn. Burada hoca cümleyi tekrar ediyor, kesilebilir." });
  const tchip = h("button", { class: "tchip", type: "button", id: "c-stamp", title: "Notu videonun bu anına bağla / bağlama" }, ico(SV.clock, 14), h("span", { id: "c-stamp-t" }));
  const fileIn = h("input", { type: "file", class: "sr", accept: KABUL });
  const upl = h("label", { class: "upl" }, fileIn, ico(SV.file), h("span", null, "Notlarınız Word, PDF ya da metin dosyasında mı? ", h("b", { text: "Dosyayı ekleyin" })));
  const chipBox = h("span", { class: "file-chip", hidden: true });
  const ekle = h("button", { class: "btn pri", type: "button", text: "Not ekle" });
  const status = h("p", { class: "cstatus", role: "status" });
  const box = h("div", { class: "compose" }, ta, h("div", { class: "crow" }, tchip, chipBox, h("span", { class: "sp" }), ekle), upl, status);
  function setFile(f) {
    if (f && f.size > MAX_DOSYA) { status.textContent = "Dosya 15 MB'tan büyük olamaz."; return; }
    status.textContent = ""; file = f || null; fileIn.value = "";
    chipBox.hidden = !file;
    chipBox.replaceChildren(...(file ? [h("span", { text: file.name }), h("button", { type: "button", "aria-label": "Dosyayı çıkar", text: "×", onclick: () => setFile(null) })] : []));
    upl.hidden = !!file;
  }
  fileIn.addEventListener("change", () => setFile(fileIn.files[0]));
  box.addEventListener("dragover", (e) => { e.preventDefault(); box.classList.add("over"); });
  box.addEventListener("dragleave", (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove("over"); });
  box.addEventListener("drop", (e) => { e.preventDefault(); box.classList.remove("over"); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); });
  tchip.addEventListener("click", () => { zaman = !zaman; tchip.dataset.kapali = zaman ? "" : "1"; stampLabel(); });
  ta.addEventListener("focus", () => { if (P.player) P.player.pause().catch(() => {}); });   // yazarken video dursun, an kaymasın
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ekle.click(); } });
  ekle.addEventListener("click", () => {
    const metin = ta.value.trim();
    if (!metin && !file) { status.textContent = "Notunuzu yazın ya da bir dosya ekleyin."; ta.focus(); return; }
    const sn = zaman && P.player && P.t >= 0.5 ? Math.round(P.t * 10) / 10 : null;
    taslakEkle(r.id, { sn, metin, file });
    ta.value = ""; setFile(null); status.textContent = "";
    renderNotes(r); renderRail(); ta.focus();
  });
  COMP.cid = r.id; COMP.el = box;
  setTimeout(stampLabel, 0);
  return box;
}
function stampLabel() {
  const t = $("#c-stamp-t"), c = $("#c-stamp");
  if (!t || !c) return;
  const kapali = c.dataset.kapali === "1", oynadi = P.player && P.t >= 0.5;
  c.classList.toggle("off", kapali || !oynadi);
  t.textContent = kapali ? "Belirli bir ana bağlı değil" : oynadi ? fmtSure(P.t) + " anına eklenecek" : "Videoyu oynatınca o ana eklenir";
}

// yönetici: Claude'un planı (hocalar görmez; ozel.json'dan gelir)
const TURLER = [["kesim", "kesim"], ["aci", "açı"], ["ses", "ses"], ["slayt", "slayt / grafik"], ["renk", "renk"], ["cekim", "yeniden çekim"], ["diger", "diğer"]];
const turAd = (t) => (TURLER.find((x) => x[0] === t) || [t, t])[1];
function renderPlan(r) {
  const box = $("#pg-plan"), p = r && isAdmin() && sahip() ? planOf(r.id) : null;
  if (!p || etkin(r) !== "revize") { box.replaceChildren(); return; }
  const m = p.maddeler || [];
  const say = {}; for (const x of m) say[x.tur || "diger"] = (say[x.tur || "diger"] || 0) + 1;
  const soru = m.filter((x) => x.durum === "soru").length, yapildi = m.filter((x) => x.durum === "yapildi" || x.durum === "yapilamadi").length;
  const acts = h("div", { class: "acts" });
  if (p.onay) acts.append(h("span", { class: "ok-line", text: `Onaylandı · ${fmtGoreli(p.onay.tarih)}${p.onay.secilen ? ` · ${p.onay.secilen.length} madde` : ""}${yapildi ? ` · ${yapildi}/${m.length} tamam` : ""}` }));
  else if (m.length) {
    if (S.secim) acts.append(
      h("button", { class: "btn pri", type: "button", text: `Seçilen ${S.secim.size} maddeyi onayla`, disabled: !S.secim.size, onclick: () => onayla(r, [...S.secim].sort((a, b) => a - b)) }),
      h("button", { class: "btn", type: "button", text: "Vazgeç", onclick: () => { S.secim = null; renderPlan(r); } }));
    else acts.append(
      h("button", { class: "btn warm", type: "button", text: "Onayla, başla", onclick: () => onayla(r, null) }),
      h("button", { class: "btn", type: "button", text: "Maddeleri seç", onclick: () => { S.secim = new Set(m.map((_, i) => i).filter((i) => m[i].durum !== "soru")); renderPlan(r); } }));
  }
  const list = h("div", { class: "plist" });
  for (const [t] of TURLER.concat([...new Set(m.map((x) => x.tur || "diger"))].filter((t) => !TURLER.some((x) => x[0] === t)).map((t) => [t, t]))) {
    const items = m.map((x, i) => [x, i]).filter(([x]) => (x.tur || "diger") === t);
    if (!items.length) continue;
    list.append(h("div", { class: "grp", text: turAd(t) }));
    for (const [x, i] of items) {
      const sec = S.secim ? S.secim.has(i) : null, done = sec != null ? sec : x.durum === "yapildi";
      const ck = h("span", { class: "ck", role: "checkbox", "aria-checked": String(done), title: S.secim ? "Plana dahil et" : "Yapıldı olarak işaretle" }, ico(I.chk2, 12));
      ck.addEventListener("click", (e) => {
        e.stopPropagation();
        if (S.secim) { S.secim.has(i) ? S.secim.delete(i) : S.secim.add(i); renderPlan(r); return; }
        if (!S.edit) return;
        planMutate(r.id, (pp) => { pp.maddeler[i].durum = pp.maddeler[i].durum === "yapildi" ? "plan" : "yapildi"; });
      });
      const row = h("div", { class: "it" + (done ? " done" : "") }, ck, x.tc ? h("span", { class: "tc mono", text: x.tc }) : h("span"), h("p", { text: x.metin || "" }),
        h("span", { class: "s" + (x.durum === "soru" ? " ask" : ""), text: x.durum === "yapildi" ? "Yapıldı" : x.durum === "yapilamadi" ? "Yapılamadı" : x.durum === "soru" ? "Size soruldu" : "Planda", title: x.not || x.neden || null }));
      row.addEventListener("click", () => { if (Number.isFinite(x.sn)) seek(x.sn); });
      list.append(row);
    }
  }
  box.replaceChildren(h("section", { class: "private" },
    h("div", { class: "ph" }, ico(I.spark), "Claude'un düzeltme planı", h("span", { class: "lock-tag" }, ico(I.lock, 12), "Yalnız siz görürsünüz")),
    h("p", { text: p.ozet || `${m.length} madde okundu ve kurgudaki yerlerine eşlendi.${soru ? ` ${soru} madde sizin kararınız.` : ""}` }),
    m.length ? h("div", { class: "kinds" }, TURLER.filter(([t]) => say[t]).map(([t, ad]) => h("div", null, h("b", { text: String(say[t]) }), ad))) : null,
    acts, m.length ? list : null));
}
async function onayla(r, secilen) {
  if (!S.edit) { banner("Onaylamak için önce Düzenle ile düzenleme modunu açın.", "--st-revize"); scrollTo(0, 0); return; }
  const now = new Date().toISOString();
  const n = secilen ? secilen.length : (planOf(r.id).maddeler || []).length;
  S.secim = null;
  planMutate(r.id, (p) => { p.onay = { tarih: now, secilen }; p.asama = "onaylandi"; });
  mutate(() => { r.rev = { asama: "isleniyor", tarih: now, n, bitti: 0 }; }, `${r.egitmen} revize planı onaylandı`);
  toast("Plan onaylandı; Claude işe başlayacak.");
}

// yönetici (düzenleme modu): kart bilgileri
function adminForm(r) {
  const f = (id, label, el) => h("label", null, label, Object.assign(el, { id }));
  const inp = (attrs) => h("input", attrs);
  const durumSel = h("select", null, DURUMLAR.map((d) => h("option", { value: d.id, text: gor(d.id).ad + " (" + d.ad + ")" })));
  const turSel = h("select", null, ["Teorik", "Klinik", "Ofis"].map((t) => h("option", { text: t })));
  const form = h("form", { class: "admin", id: "item-form", novalidate: true },
    h("h3", null, ico(SV.cog), r ? "Yönetim" : "Çekim bilgileri", h("small", { text: "yalnız montaj ekibi görür" })),
    h("div", { class: "grid2" }, f("f-durum", "Aşama", durumSel), f("f-teslim", "Teslim tarihi", inp({ type: "date" }))),
    f("f-vimeo", "Vimeo linki", inp({ type: "url", inputmode: "url", autocomplete: "off", spellcheck: "false", placeholder: "https://vimeo.com/…" })),
    h("p", { class: "field-hint", id: "f-vimeo-hint", role: "status" }),
    h("div", { class: "grid2" }, f("f-egitmen", "Eğitmen", inp({ autocomplete: "off", required: true })), f("f-ad", "Çekim adı", inp({ autocomplete: "off", placeholder: "Ör. W&H Ofis Çekimi" }))),
    h("div", { class: "grid2" }, f("f-tur", "Çekim türü", turSel), f("f-dil", "Dil", inp({ autocomplete: "off", placeholder: "Türkçe", list: "diller" }))),
    h("datalist", { id: "diller" }, ["Türkçe", "İngilizce", "Arapça", "Almanca", "Fransızca", "Rusça", "İspanyolca", "Azerice"].map((x) => h("option", { value: x }))),
    h("div", { class: "grid2" }, f("f-sira", "Sıra no", inp({ type: "number", min: "1", step: "1", inputmode: "numeric" })), f("f-link", "İndirme linki", inp({ type: "url", inputmode: "url", autocomplete: "off", placeholder: "https://" }))),
    f("f-not", "İç not (yalnız ekip)", h("textarea", { rows: "2" })),
    h("p", { class: "form-err", id: "f-err", role: "alert" }),
    h("div", { class: "acts" }, h("button", { class: "btn pri", type: "submit", text: r ? "Kaydet" : "Çekimi ekle" }), h("span", { class: "sp" }),
      r ? h("button", { class: "btn danger", type: "button", id: "btn-del", text: "Sil" }) : h("button", { class: "btn", type: "button", text: "Vazgeç", onclick: () => closePage() }),
      h("span", { id: "del-confirm", hidden: true }, "Silinsin mi? ", h("button", { class: "btn danger solid", type: "button", id: "btn-del-yes", text: "Evet, sil" }))));
  $("#pg-admin").replaceChildren(form);   // alanlar id ile doldurulsun diye önce yerleştir
  $("#f-egitmen").value = r?.egitmen || "";
  $("#f-tur").value = r?.tur || "Teorik";
  $("#f-durum").value = r?.durum || "bekliyor";
  $("#f-sira").value = r?.sira ?? "";
  $("#f-teslim").value = r?.teslim || "";
  $("#f-ad").value = r?.ad || "";
  $("#f-dil").value = r ? r.dil || "Türkçe" : S.sekme === "yabanci" ? "İngilizce" : "Türkçe";
  $("#f-not").value = r?.not || "";
  $("#f-link").value = r?.link || "";
  $("#f-vimeo").value = r?.vimeo || "";
  $("#f-vimeo").addEventListener("input", vimeoHint);
  form.addEventListener("submit", (e) => { e.preventDefault(); formKaydet(r); });
  if (r) {
    $("#btn-del").addEventListener("click", () => { $("#del-confirm").hidden = false; $("#btn-del").hidden = true; });
    $("#btn-del-yes").addEventListener("click", () => {
      mutate(() => { S.data.cekimler = S.data.cekimler.filter((x) => x.id !== r.id); }, `${r.egitmen} (${cekimAdi(r)}) silindi`);
      closePage(); toast("Çekim silindi.");
    });
  }
  return form;
}
function formKaydet(r) {
  if (!S.edit) return;
  const egitmen = $("#f-egitmen").value.trim();
  if (!egitmen) { $("#f-err").textContent = "Eğitmen adını yazın."; $("#f-egitmen").focus(); return; }
  const sira = parseInt($("#f-sira").value, 10);
  const val = {
    egitmen, tur: $("#f-tur").value, durum: $("#f-durum").value, sira: Number.isFinite(sira) ? sira : null,
    teslim: $("#f-teslim").value, ad: $("#f-ad").value.trim(), dil: trLower($("#f-dil").value.trim()) === "türkçe" ? "" : $("#f-dil").value.trim(), not: $("#f-not").value.trim(),
    link: $("#f-link").value.trim(),
  };
  if (val.link && !safeUrl(val.link)) { $("#f-err").textContent = "İndirme linki http:// ya da https:// ile başlamalı."; return; }
  const vraw = $("#f-vimeo").value.trim(), vv = vimeoParse(vraw);
  if (vraw && !vv) { $("#f-err").textContent = "Vimeo linki tanınmadı. vimeo.com/… biçiminde bir link yapıştırın."; return; }
  val.vimeo = vv ? vv.url : "";
  const now = new Date().toISOString();
  if (r) {
    // aşama elle değiştirilmediyse yeni Vimeo linki aşamayı kendiliğinden ilerletir
    const ilerledi = val.durum === r.durum ? linkAsamasi(r.durum, r.vimeo, val.vimeo) : null;
    if (ilerledi) val.durum = ilerledi;
    mutate(() => {
      if (r.durum !== val.durum) { r.gecmis.push({ durum: val.durum, tarih: now }); if (val.durum === "revize") r.rev = { asama: "geldi", tarih: now }; else delete r.rev; delete r.is; }
      delete r.disk;   // eski "medya başka diskte" alanı artık kullanılmıyor
      Object.assign(r, val, { guncelleme: now });
    }, `${val.egitmen} (${cekimAdi(val)}) güncellendi`);
    toast(ilerledi ? linkMesaji(ilerledi) : "Kaydedildi.");
  } else {
    const id = uid();
    mutate(() => S.data.cekimler.push({ id, ...val, guncelleme: now, gecmis: [{ durum: val.durum, tarih: now }] }), `${val.egitmen} (${cekimAdi(val)}) eklendi`);
    toast("Çekim eklendi.");
    S.yeni = false; S.current = id;
    try { history.replaceState({ v: id }, "", "#v=" + id); } catch {}
    renderPage();
  }
}
// Vimeo linki gelince aşama ilerler: kurgudaki video hocaya gider (Kontrolünüzde), düzeltilen videonun
// yeni hali gelirse Tamamlandı. Link değişmediyse ya da kart başka aşamadaysa null.
function linkAsamasi(durum, eski, yeni) {
  if (!yeni || yeni === eski) return null;
  if (durum === "bekliyor" || durum === "montajda") return "montajlandi";
  if (durum === "revize") return "yayinda";
  return null;
}
const linkMesaji = (d) => d === "montajlandi" ? "Video hocaya gönderildi: kart Kontrolünüzde'ye geçti." : "Yeni hali yüklendi: kart Tamamlandı'ya geçti.";
function linkKaydet(r, url, durum) {
  const now = new Date().toISOString();
  mutate(() => {
    if (url) r.vimeo = url;
    if (durum && r.durum !== durum) { r.durum = durum; r.gecmis.push({ durum, tarih: now }); delete r.rev; delete r.is; }
    r.guncelleme = now;
  }, `${r.egitmen} (${cekimAdi(r)}) Vimeo videosu`);
  toast(durum ? linkMesaji(durum) : "Vimeo linki kaydedildi.");
}
// yönetici (düzenleme modu): videoyu Vimeo'ya yükledikten sonra linki tek adımda yapıştırma kutusu
function vimeoKutusu(r) {
  const st = etkin(r), var_ = !!vimeoParse(r.vimeo);
  const kurgu = st === "bekliyor" || st === "montajda", duz = st === "revize";
  if (!kurgu && !duz && var_) return null;
  const inp = h("input", { id: "v-hizli", type: "url", inputmode: "url", autocomplete: "off", spellcheck: "false", placeholder: "https://vimeo.com/…", "aria-label": "Vimeo linki" });
  const hint = h("p", { class: "field-hint", role: "status" });
  const gonder = h("button", { class: "btn pri", type: "button", text: kurgu ? "Kaydet ve hocaya gönder" : duz ? "Kaydet ve tamamla" : "Kaydet" });
  const uygula = () => {
    const v = vimeoParse(inp.value.trim());
    if (!v) { hint.style.color = "var(--danger)"; hint.textContent = "Bu bir Vimeo linki değil. Ör. https://vimeo.com/123456789"; inp.focus(); return; }
    linkKaydet(r, v.url, linkAsamasi(r.durum, r.vimeo, v.url) || (duz ? "yayinda" : null));
  };
  gonder.addEventListener("click", uygula);
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); uygula(); } });
  inp.addEventListener("paste", () => setTimeout(() => { const v = vimeoParse(inp.value.trim()); hint.style.color = v ? "var(--ok)" : ""; hint.textContent = v ? "Video bulundu. Göndermek için düğmeye basın." : ""; }, 0));
  const ayni = duz && var_ ? h("button", { class: "btn", type: "button", text: "Aynı linkte değiştirdim, tamamla", title: "Vimeo'da videoyu yeni haliyle değiştirdiyseniz (link aynı kaldıysa)" }) : null;
  if (ayni) ayni.addEventListener("click", () => linkKaydet(r, null, "yayinda"));
  return h("section", { class: "admin vbox", style: sv(kurgu ? "montajlandi" : "yayinda") },
    h("h3", null, ico(SV.link), kurgu ? "Videoyu hocaya gönder" : "Düzeltilmiş hali yükle", h("small", { text: "yalnız montaj ekibi görür" })),
    h("p", { class: "muted", style: "margin:0;font-size:13.5px", text: kurgu
      ? "Videoyu Vimeo'ya yükleyip linkini yapıştırın. Hoca videoyu bu sayfada izler; kart Kontrolünüzde'ye geçer."
      : "Yeni hali Vimeo'ya yükleyip linkini yapıştırın; kart Tamamlandı'ya geçer. Vimeo'da aynı videoyu değiştirdiyseniz alttaki düğme yeter." }),
    h("div", { class: "crow" }, inp, gonder), hint, ayni);
}
function vimeoHint() {
  const raw = $("#f-vimeo").value.trim(), v = vimeoParse(raw), hint = $("#f-vimeo-hint");
  hint.style.color = "";
  if (!raw) hint.textContent = "";
  else if (!v) { hint.style.color = "var(--danger)"; hint.textContent = "Bu bir Vimeo linki değil. Ör. https://vimeo.com/123456789"; }
  else {
    hint.style.color = "var(--ok)"; hint.textContent = "Video bulundu. Kaydedince oynatıcı gelir.";
    vimeoInfo(v).then((d) => {
      if ($("#f-vimeo") && $("#f-vimeo").value.trim() !== raw) return;
      hint.textContent = d && d.title ? `Video bulundu: ${d.title}. Kaydedince oynatıcı gelir.` : "Video bulundu. Oynatıcı açılmazsa Vimeo'da videonun gömme (embed) iznini kontrol edin.";
    });
  }
}

/* ---------- düzenleme modu ---------- */
const authDlg = $("#dlg-auth");
$("#btn-mode").addEventListener("click", () => {
  if (S.edit) { S.edit = false; syncChip(); render(); return; }
  if (!API) { banner("GitHub deposu ayarlı değil: index.html içindeki TRIGEMY ayarını doldur.", "--danger"); return; }
  if (S.token) { enterEdit(); return; }
  $("#f-token").value = ""; $("#auth-err").textContent = "";
  authDlg.showModal();
});
$("#auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const tok = $("#f-token").value.trim();
  if (!tok) return;
  $("#btn-auth").disabled = true; $("#auth-err").textContent = "";
  try {
    const r = await fetch(REPO_API, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error(r.status === 401 ? "Anahtar geçersiz." : "Bu anahtar depoyu göremiyor.");
    const j = await r.json();
    if (j.permissions && !j.permissions.push) throw new Error("Bu anahtarın depoya yazma izni yok.");
    S.token = tok; store.set(TOKEN_KEY, tok);
    authDlg.close();
    enterEdit();
  } catch (err) { $("#auth-err").textContent = err.message || "Bağlanılamadı."; }
  finally { $("#btn-auth").disabled = false; }
});
async function enterEdit() {
  S.edit = true;
  syncChip("Bağlanıyor…", "var(--st-revize)");
  render();
  await load({ quiet: true });          // güncel hali ve sha'yı al
  syncChip("Düzenleme açık", "var(--ok)");
  render();
}
function logout(msg) {
  S.token = null; S.edit = false; store.set(TOKEN_KEY, null);
  syncChip(); render();
  if (msg) banner(msg, "--danger");
}
$("#btn-edit-foot").addEventListener("click", () => $("#btn-mode").click());

/* ---------- kilit ve erişim anahtarları ---------- */
function showLock() {
  S.edit = false; syncChip();
  $("#main").hidden = true; $("#lock").hidden = false; $("#btn-mode").hidden = true; $("#search").hidden = true; $("#me").hidden = true;
  $("#lock-pass").value = ""; $("#lock-err").textContent = "";
  $("#lock-pass").focus();
}
function showMain() {
  $("#lock").hidden = true; $("#main").hidden = false; $("#search").hidden = false;
  const ad = S.myKeyId ? benimAdim() : "";
  $("#me").hidden = !ad || ad === "İsimsiz";
  if (ad) $("#me").replaceChildren(av(ad, "sm"), h("span", { text: ad }));
}
// adres çubuğundaki #v=<çekim> doğrudan o videonun sayfasını açar (link paylaşılabilir)
function rotaOku() {
  const m = location.hash.match(/^#v=(.+)$/);
  if (m && S.data.cekimler.some((x) => x.id === m[1])) { S.view = "page"; S.current = m[1]; }
}
$("#lock-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const key = $("#lock-pass").value;
  if (!key || !S.lastDoc) return;
  $("#lock-btn").disabled = true; $("#lock-err").textContent = "";
  try {
    const u = await unwrapDek(S.lastDoc, key);
    if (!u) throw new Error("yanlış");
    const plain = await decryptDoc(S.lastDoc, u.dek);
    S.dek = u.dek; S.myKeyId = u.id; S.myKeyStr = normKey(key); S.enc = true;
    if ($("#lock-remember").checked) store.set(KEY_KEY, normKey(key));
    setData(plain, S.lastDoc.anahtarlar); S.loaded = true;
    rotaOku(); showMain(); banner(""); render();
    load({ quiet: true });   // kilit ekranındaki kopya eski olabilir: güncel hali oku (revize ve plan da onunla gelir)
  } catch { $("#lock-err").textContent = "Anahtar geçersiz."; $("#lock-pass").select(); }
  finally { $("#lock-btn").disabled = false; }
});
$("#btn-forget").addEventListener("click", () => {
  store.set(KEY_KEY, null); S.dek = null; S.ydek = null; S.ozel = null; S.myKeyStr = null; S.myKeyId = null; S.data = { cekimler: [] };
  S.view = "home"; stopMedia();
  if (S.lastDoc) showLock();
});
for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", () => b.closest("dialog").close());
for (const d of document.querySelectorAll("dialog")) d.addEventListener("click", (e) => { if (e.target === d) d.close(); });

const keysDlg = $("#dlg-keys");
const siteUrl = () => location.origin + location.pathname;
function renderKeys() {
  // Claude'un anahtarı yalnız pano sahibinin listesinde görünür
  const list = (S.data.erisim || []).filter((k) => sahip() || !/^claude\b/i.test(k.ad || "")).sort((a, b) => (a.olusturma || "").localeCompare(b.olusturma || ""));
  $("#key-list").replaceChildren(...list.map((k) => {
    const mine = k.id === S.myKeyId;
    const del = h("button", { class: "btn danger small", type: "button", text: "Sil", disabled: mine || list.length < 2,
      title: mine ? "Şu an bu anahtarla girdin" : list.length < 2 ? "Son anahtar silinemez" : null });
    const yes = h("button", { class: "btn danger solid small", type: "button", text: "Evet, sil", hidden: true });
    del.addEventListener("click", () => { del.hidden = true; yes.hidden = false; });
    yes.addEventListener("click", () => {
      mutate(() => {
        S.data.erisim = S.data.erisim.filter((x) => x.id !== k.id);
        S.anahtarlar = S.anahtarlar.filter((x) => x.id !== k.id);
      }, `Erişim anahtarı silindi: ${k.ad}`);
      if (S.ozelKeys.some((x) => x.id === k.id)) { S.ozelKeys = S.ozelKeys.filter((x) => x.id !== k.id); saveOzel(); }
      renderKeys();
    });
    return h("li", { class: "key-row" },
      h("div", { class: "key-info" }, h("b", { text: k.ad || "İsimsiz" }),
        k.yonetici ? h("span", { class: "chip", style: "--c:var(--st-revize)", text: "Yönetici" }) : null,
        mine ? h("span", { class: "chip", text: "Bu cihaz" }) : null,
        h("small", { text: "Oluşturma: " + fmtGun(k.olusturma) })),
      h("div", { class: "key-actions" }, del, yes));
  }));
  $("#key-count").textContent = list.length + " anahtar";
  $("#keyadmin-row").hidden = !(isAdmin() && sahip());
}
$("#btn-keys").addEventListener("click", () => {
  $("#key-new").hidden = true; $("#f-keyname").value = ""; $("#f-keyadmin").checked = false; $("#key-err").textContent = "";
  renderKeys(); renderRevSettings(); keysDlg.showModal();
});
$("#key-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ad = $("#f-keyname").value.trim(), yon = $("#f-keyadmin").checked && isAdmin() && sahip();
  if (!ad) { $("#key-err").textContent = "Anahtarın kimin için olduğunu yaz."; return; }
  if (!S.dek) return;
  $("#btn-keygen").disabled = true; $("#key-err").textContent = "";
  try {
    const key = yeniAnahtar(), id = uid();
    const entry = await wrapEntry(id, key, S.dek);
    if (yon) {
      S.ozelKeys.push(await wrapEntry(id, key, S.ydek));
      if (!(await saveOzel())) { S.ozelKeys = S.ozelKeys.filter((x) => x.id !== id); throw new Error("ozel"); }
    }
    mutate(() => {
      S.anahtarlar.push(entry);
      (S.data.erisim ||= []).push({ id, ad, olusturma: new Date().toISOString(), ...(yon ? { yonetici: true } : {}) });
    }, `Erişim anahtarı eklendi: ${ad}`);
    $("#key-value").textContent = key;
    $("#key-for").textContent = ad + (yon ? " · yönetici" : "");
    $("#key-new").hidden = false; $("#f-keyname").value = ""; $("#f-keyadmin").checked = false;
    renderKeys();
  } catch { $("#key-err").textContent = "Anahtar üretilemedi."; }
  finally { $("#btn-keygen").disabled = false; }
});
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = "Kopyalandı"; setTimeout(() => (btn.textContent = t), 1500); }
  catch { btn.textContent = "Kopyalanamadı"; }
}
$("#btn-copy-key").addEventListener("click", (e) => copy($("#key-value").textContent, e.currentTarget));
$("#btn-copy-msg").addEventListener("click", (e) => copy(
  `Trigemy montaj takibi: ${siteUrl()}\nErişim anahtarınız: ${$("#key-value").textContent}`, e.currentTarget));

/* ---------- Vimeo ----------
   Yayındaki video Vimeo linkiyle gelir: link (ya da gömme kodu) yapıştırılınca oynatıcı ve küçük resim kendiliğinden çıkar.
   Liste dışı (unlisted) videolarda linkteki gizli kod (vimeo.com/<id>/<kod>) korunur. */
const VIMEO_SDK = "https://cdn.jsdelivr.net/npm/@vimeo/player@2.30.4/dist/player.min.js";
function vimeoParse(s) {
  s = (s || "").trim();
  const src = s.match(/src=["']([^"']+)["']/i); if (src) s = src[1];
  if (!/vimeo\.com\//i.test(s)) return null;
  let u; try { u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s.replace(/^\/+/, "")); } catch { return null; }
  if (!/(^|\.)vimeo\.com$/i.test(u.hostname)) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  const i = parts.findIndex((p) => /^\d{5,}$/.test(p));
  if (i < 0) return null;
  const id = parts[i], next = parts[i + 1] || "";
  const hash = (u.searchParams.get("h") || (/^[0-9a-f]{6,}$/i.test(next) ? next : "")).replace(/[^0-9a-f]/gi, "");
  return {
    id, hash, url: `https://vimeo.com/${id}${hash ? "/" + hash : ""}`,
    embed: `https://player.vimeo.com/video/${id}?${hash ? "h=" + hash + "&" : ""}title=0&byline=0&portrait=0&dnt=1`,
  };
}
const OEMBED = new Map();
function vimeoInfo(v) {
  if (!OEMBED.has(v.url)) OEMBED.set(v.url, fetch(`https://vimeo.com/api/oembed.json?width=960&url=${encodeURIComponent(v.url)}`)
    .then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return OEMBED.get(v.url);
}
const thumbUrl = (d) => (d && /^https:\/\/i\.vimeocdn\.com\/[^\s"'()\\]+$/.test(d.thumbnail_url || "") ? d.thumbnail_url : "");
function fmtSure(sn) {
  sn = Math.max(0, Math.floor(sn || 0));
  const s = String(sn % 60).padStart(2, "0"), m = Math.floor(sn / 60) % 60, sa = Math.floor(sn / 3600);
  return sa ? `${sa}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
const fmtTc = (sn) => { sn = Math.max(0, Math.floor(sn || 0)); return [Math.floor(sn / 3600), Math.floor(sn / 60) % 60, sn % 60].map((x) => String(x).padStart(2, "0")).join(":"); };

// sayfada oynatıcı; zaman kodu için Vimeo'nun oynatıcı kütüphanesi yalnız gerektiğinde yüklenir
const P = { el: null, embed: "", player: null, t: 0, dur: 0, sdk: null };
function loadSdk() {
  if (window.Vimeo && window.Vimeo.Player) return Promise.resolve();
  return (P.sdk ||= new Promise((res, rej) => document.head.append(h("script", { src: VIMEO_SDK, onload: res, onerror: () => { P.sdk = null; rej(); } }))));
}
function showMedia(v, opts = {}) {
  if (!v) { stopMedia(); return; }
  if (P.embed === v.embed && P.el && P.el.isConnected) return;   // aynı video zaten açık
  stopMedia();
  const ifr = h("iframe", { src: v.embed + (opts.play ? "&autoplay=1" : ""), title: "Vimeo videosu", allowfullscreen: true,
    allow: "autoplay; fullscreen; picture-in-picture; clipboard-write", referrerpolicy: "strict-origin-when-cross-origin" });
  const rail = h("div", { class: "rail", id: "rail", title: "Videoda bir ana gitmek için tıklayın" }, h("span", { class: "pos" }));
  rail.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button") || !P.dur) return;
    const b = rail.getBoundingClientRect(); seek(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * P.dur);
  });
  $("#pg-media").replaceChildren(h("div", { class: "player-box" }, h("div", { class: "player" }, ifr),
    h("div", { class: "media-bar" }, h("span", { id: "rail-t", class: "mono", text: "0:00" }), rail, h("span", { id: "rail-d", class: "mono", text: "" }),
      h("a", { href: v.url, target: "_blank", rel: "noopener noreferrer", title: "Vimeo'da aç" }, "Vimeo ↗"))));
  P.el = ifr; P.embed = v.embed; P.t = 0; P.dur = 0;
  vimeoInfo(v).then((d) => { if (d && d.duration && P.el === ifr) { P.dur = d.duration; $("#rail-d").textContent = fmtSure(d.duration); renderRail(); } });
  loadSdk().then(() => {
    if (P.el !== ifr) return;
    const p = new window.Vimeo.Player(ifr);
    P.player = p;
    p.getDuration().then((d) => { if (d && P.el === ifr) { P.dur = d; $("#rail-d").textContent = fmtSure(d); renderRail(); } }).catch(() => {});
    p.on("timeupdate", (d) => { P.t = d.seconds; tick(); });
    p.on("seeked", (d) => { P.t = d.seconds; tick(); });
  }).catch(() => {});
}
function tick() {
  stampLabel();
  const t = $("#rail-t"), pos = $("#rail .pos");
  if (t) t.textContent = fmtSure(P.t);
  if (pos && P.dur) pos.style.width = Math.min(100, (P.t / P.dur) * 100) + "%";
}
function stopMedia() {
  if (P.player) { try { P.player.destroy(); } catch {} }
  P.el = null; P.embed = ""; P.player = null; P.t = 0; P.dur = 0;
  const box = $("#pg-media"); if (box) box.replaceChildren();
}
function seek(sn) {
  if (!P.player) return;
  P.player.setCurrentTime(sn).then(() => P.player.play()).catch(() => {});
}
// oynatıcının altındaki çubuk: notlar ve düzeltme maddeleri işaret olarak; tıklanınca o ana gider
function renderRail() {
  const rail = $("#rail"), r = curR();
  if (!rail || !r || !P.dur) return;
  const pts = [], d = duzListe(r);
  if (d) for (const m of d.maddeler) if (Number.isFinite(m.sn)) pts.push({ sn: m.sn, cls: m.durum === "yapildi" ? "yapildi" : m.durum === "yapilamadi" ? "yapilamadi" : "", t: (m.tc || fmtTc(m.sn)) + " · " + (m.metin || "") });
  for (const x of taslaklar(r.id)) if (Number.isFinite(x.sn)) pts.push({ sn: x.sn, cls: "taslak", t: fmtSure(x.sn) + " · " + (x.metin || "") });
  if (!d) for (const it of [...revlerOf(r), ...yorumlarOf(r)]) {
    const k = NOTLAR.get(it.path);
    if (k && Number.isFinite(k.sn)) pts.push({ sn: k.sn, cls: it.tur === "yorum" ? "yor" : "", t: fmtSure(k.sn) + " · " + (k.metin || "").slice(0, 80) });
  }
  rail.replaceChildren(h("span", { class: "pos", style: `width:${Math.min(100, (P.t / P.dur) * 100)}%` }),
    ...pts.map((x) => h("button", { type: "button", class: x.cls, title: x.t, "aria-label": x.t, style: `left:${Math.min(100, (x.sn / P.dur) * 100)}%`, onclick: () => seek(x.sn) })));
}

/* ---------- yorumlar ve revizeler ----------
   Hocalar ve ekip ayrı bir depoya (ör. Trigemy-revize) yazar; yalnız o depoya yazabilen anahtar şifreli veride durur.
   Her kayıt veri anahtarıyla şifreli ayrı bir dosyadır, aynı anda yazanlar çakışmaz:
     <çekim>/yorum/<zaman>-<rastgele>.enc    yorum
     <çekim>/revize/<zaman>-<rastgele>.enc   revize isteği (isteğe bağlı ek dosyayla)
     <çekim>/ek/<zaman>-<rastgele>.enc       revize isteğine eklenen dosya
     <çekim>/onay/<zaman>-<rastgele>.enc     hoca "değişiklik gerekmiyor" dedi (kart Tamamlandı'ya geçer)
     <çekim>/<zaman>-<rastgele>.enc          eski sürümde tek başına yüklenen revize dosyası
   Yazanın adı, girdiği erişim anahtarının adıdır (yönetici her kişiye ayrı anahtar üretir). */
const REV = () => (S.data.yukleme && S.data.yukleme.token && S.data.yukleme.repo ? S.data.yukleme : null);
const safeUrl = (u) => (/^https?:\/\/[^\s]+$/i.test(u || "") ? u : "");
const MAX_DOSYA = 15 * 1024 * 1024;
const revApi = (y, path = "") => `${CFG.api}/repos/${y.repo}/contents/${path}`;
const revHeaders = (y, raw) => ({ Authorization: "Bearer " + y.token, Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json" });
const NOTLAR = new Map();    // yol → çözülmüş kayıt (kayıt dosyaları değişmez, önbellek güvenli)
const SHA = new Map();       // yol → dosya sha'sı (silmek için)
const BEKLEYEN = new Map();  // yeni yazılan, depo listesine henüz düşmemiş kayıtlar
const SILINEN = new Map();   // silinen, depo listesinden henüz düşmemiş kayıtlar
const revOf = (id) => S.revize[id] || { dosyalar: [], notlar: [] };
const benimAdim = () => ((S.data.erisim || []).find((x) => x.id === S.myKeyId) || {}).ad || "İsimsiz";
const rid = () => Math.random().toString(36).slice(2, 8);
const fmtSaat = (ts) => new Date(ts).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

async function sifreleBayt(plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, S.dek, plain));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return out;
}
const cozBayt = async (buf) => new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, S.dek, buf.subarray(12)));

async function revPut(path, bytes, message) {
  const y = REV();
  for (let i = 0; ; i++) {
    const r = await fetch(revApi(y, path), {
      method: "PUT", headers: { ...revHeaders(y), "Content-Type": "application/json" },
      body: JSON.stringify({ message, content: bytesb64(bytes), branch: y.branch || "main" }),
    });
    if (r.ok) { const sha = (await r.json()).content.sha; SHA.set(path, sha); return sha; }
    if (r.status === 409 && i < 3) { await new Promise((ok) => setTimeout(ok, 700 * (i + 1))); continue; }   // aynı anda başka kayıt yazıldı
    throw new Error("HTTP " + r.status);
  }
}
// Şifreli kayıtlar git blob'u olarak okunur: GitHub'ın "raw" ve contents yanıtları bazı ikili dosyaları
// UTF-16 metin sanıp UTF-8'e çeviriyordu (kayıt bozuk görünüyordu, aslında depoda sağlamdı).
async function revGet(path) {
  const y = REV();
  let sha = SHA.get(path);
  if (!sha) {
    const m = await fetch(revApi(y, path) + "?ref=" + encodeURIComponent(y.branch || "main"), { headers: revHeaders(y), cache: "no-store" });
    if (!m.ok) throw new Error("HTTP " + m.status);
    sha = (await m.json()).sha; SHA.set(path, sha);
  }
  const r = await fetch(`${CFG.api}/repos/${y.repo}/git/blobs/${sha}`, { headers: revHeaders(y), cache: "force-cache" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return b64bytes((await r.json()).content);
}
async function revDel(path) {
  const y = REV(), sha = SHA.get(path);
  if (!sha) throw new Error("sha yok");
  const r = await fetch(revApi(y, path), {
    method: "DELETE", headers: { ...revHeaders(y), "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Kayıt silindi", sha, branch: y.branch || "main" }),
  });
  if (!r.ok && r.status !== 404) throw new Error("HTTP " + r.status);
}

async function loadRevize() {
  const y = REV();
  if (!y || !S.dek) { S.revize = {}; return; }
  try {
    const r = await fetch(`${CFG.api}/repos/${y.repo}/git/trees/${y.branch || "main"}?recursive=1`, { headers: revHeaders(y), cache: "no-store" });
    if (!r.ok && r.status !== 404 && r.status !== 409) return;   // 404/409: depo boş
    const tree = r.ok ? (await r.json()).tree || [] : [];
    const m = {}, seen = new Set();
    const of = (cid) => (m[cid] ||= { dosyalar: [], notlar: [] });
    for (const t of tree) {
      if (t.type !== "blob") continue;
      seen.add(t.path); SHA.set(t.path, t.sha);
      if (SILINEN.has(t.path)) continue;
      let mm;
      if ((mm = t.path.match(/^([^/]+)\/(yorum|revize|onay)\/(\d+)-[a-z0-9]+\.enc$/))) of(mm[1]).notlar.push({ path: t.path, tur: mm[2], ts: +mm[3] });
      else if ((mm = t.path.match(/^([^/]+)\/(\d+)-[a-z0-9]+\.enc$/))) of(mm[1]).dosyalar.push({ path: t.path, ts: +mm[2], eski: true });
    }
    const now = Date.now();
    for (const [path, b] of BEKLEYEN) {
      if (seen.has(path) || now - b.eklendi > 300000) BEKLEYEN.delete(path);
      else of(b.cid).notlar.push(b.kayit);
    }
    for (const [path, t] of SILINEN) if (!seen.has(path) || now - t > 300000) SILINEN.delete(path);
    S.revize = m;
    refreshPage();
  } catch { /* liste alınamadı; sonraki tazelemede tekrar denenir */ }
}

async function dosyaYukle(cid, file) {
  const head = new TextEncoder().encode(JSON.stringify({ ad: file.name, tip: file.type, boyut: file.size, tarih: new Date().toISOString(), yukleyen: benimAdim() }));
  const plain = new Uint8Array(4 + head.length + file.size);
  new DataView(plain.buffer).setUint32(0, head.length);
  plain.set(head, 4); plain.set(new Uint8Array(await file.arrayBuffer()), 4 + head.length);
  const path = `${cid}/ek/${Date.now()}-${rid()}.enc`;
  await revPut(path, await sifreleBayt(plain), "Revize eki");
  return path;
}
async function downloadRevize(path) {
  const plain = await cozBayt(await revGet(path));
  const n = new DataView(plain.buffer).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + n)));
  const url = URL.createObjectURL(new Blob([plain.subarray(4 + n)], { type: head.tip || "application/octet-stream" }));
  const a = h("a", { href: url, download: head.ad || "revize" });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return head;
}
async function notYaz(cid, tur, metin, sn, file) {
  const dosya = file ? { path: await dosyaYukle(cid, file), ad: file.name, boyut: file.size } : null;
  const kayit = { tur, metin, sn, yazan: benimAdim(), yazanId: S.myKeyId || "", tarih: new Date().toISOString(), dosya };
  const ts = Date.now(), path = `${cid}/${tur}/${ts}-${rid()}.enc`;
  await revPut(path, await sifreleBayt(new TextEncoder().encode(JSON.stringify(kayit))), tur === "revize" ? "Revize isteği" : tur === "onay" ? "Onay" : "Yorum");
  NOTLAR.set(path, kayit);
  const n = { path, tur, ts };
  (S.revize[cid] ||= { dosyalar: [], notlar: [] }).notlar.push(n);
  BEKLEYEN.set(path, { cid, kayit: n, eklendi: Date.now() });
  if (tur === "revize" || tur === "onay") autoRevize();
}
async function notOku(path) {
  if (!NOTLAR.has(path)) NOTLAR.set(path, JSON.parse(new TextDecoder().decode(await cozBayt(await revGet(path)))));
  return NOTLAR.get(path);
}
async function notSil(cid, path, kayit) {
  await revDel(path);
  if (kayit && kayit.dosya && SHA.has(kayit.dosya.path)) revDel(kayit.dosya.path).catch(() => {});
  const e = S.revize[cid]; if (e) e.notlar = e.notlar.filter((x) => x.path !== path);
  BEKLEYEN.delete(path); SILINEN.set(path, Date.now());
}

// yönetici: revize yükleme ayarı
$("#btn-rev-save").addEventListener("click", async () => {
  const repo = $("#f-rev-repo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "");
  const token = $("#f-rev-token").value.trim();
  const out = $("#rev-msg"); out.style.color = ""; out.textContent = "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { out.textContent = "Depoyu kullanıcı/depo biçiminde yaz (ör. MonarkCo/Trigemy-revize)."; return; }
  if (!token && !REV()) { out.textContent = "Yükleme anahtarını gir."; return; }
  const tok = token || REV().token;
  $("#btn-rev-save").disabled = true;
  try {
    const r = await fetch(`${CFG.api}/repos/${repo}`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error("Bu anahtar depoyu göremiyor.");
    const j = await r.json();
    if (j.permissions && !j.permissions.push) throw new Error("Bu anahtarın depoya yazma izni yok.");
    if (repo.toLowerCase() === `${CFG.owner}/${CFG.repo}`.toLowerCase()) throw new Error("Ana pano deposunu değil, ayrı bir revize deposunu kullan.");
    mutate(() => { S.data.yukleme = { repo, token: tok, branch: j.default_branch || "main" }; }, "Revize yükleme ayarı güncellendi");
    $("#f-rev-token").value = "";
    out.style.color = "var(--ok)"; out.textContent = `Ayarlandı: ${repo}`;
    loadRevize().then(render);
  } catch (e) { out.textContent = e.message || "Ayarlanamadı."; }
  finally { $("#btn-rev-save").disabled = false; }
});
function renderRevSettings() {
  const y = REV();
  $("#f-rev-repo").value = y ? y.repo : `${CFG.owner}/${CFG.repo}-revize`;
  $("#f-rev-token").placeholder = y ? "Ayarlı (değiştirmek için yenisini gir)" : "github_pat_…";
  $("#rev-msg").style.color = y ? "var(--ok)" : "";
  $("#rev-msg").textContent = y ? `Açık: revizeler ${y.repo} deposuna yazılıyor.` : "Henüz ayarlanmadı: hocalar revize yazamaz.";
}

/* ---------- araç çubuğu ---------- */
let qt; $("#q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { S.q = trLower(e.target.value.trim()); if (S.view === "page") closePage(); else renderHome(); }, 120); });
$("#btn-add").addEventListener("click", () => openPage(null));
$("#btn-theme").addEventListener("click", () => {
  const root = document.documentElement;
  const koyu = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = koyu ? "light" : "dark";
  store.set("trigemy_tema", root.dataset.theme);
});
document.addEventListener("keydown", (e) => {
  const yazi = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (e.key === "/" && !yazi && !document.querySelector("dialog[open]")) { e.preventDefault(); $("#q").focus(); }
  if (e.key === "Escape" && S.view === "page" && !yazi && !document.querySelector("dialog[open]")) closePage();
});
addEventListener("beforeunload", (e) => { if (S.dirty || S.saving || S.ozelDirty || [...TASLAK.values()].some((a) => a.some((x) => x.file))) { e.preventDefault(); e.returnValue = ""; } });

// arada bir tazele; yazı yazılırken, düzenleme formu açıkken ya da pencere açıkken bekler
const yaziyor = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.id !== "q";
const tazelenir = () => !document.hidden && S.loaded && $("#lock").hidden && !S.dirty && !S.saving && !document.querySelector("dialog[open]") && !yaziyor() && !(S.view === "page" && S.edit);
setInterval(() => { if (tazelenir()) load({ quiet: true }); }, 180000);
// bir videonun üzerinde çalışılırken izleyenler adımı (Renderlanıyor…) daha sık görsün
setInterval(() => { if (tazelenir() && S.data.cekimler.some(isOf)) load({ quiet: true }); }, 45000);
document.addEventListener("visibilitychange", () => { if (tazelenir()) load({ quiet: true }); });

showMain();
render();
load();

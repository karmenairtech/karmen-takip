// Bilsoft V3 entegrasyonu (https://apidocument.bilsoft.com/collection/bilsoft-v3)
// Giriş bilgileri Secret Manager'da "BILSOFT" adlı gizli değerde JSON olarak durur; koda ve tarayıcıya hiç gelmez.
// { "ortam": "test" | "canli", "vergiNumarasi", "kullaniciAdi", "kullaniciSifre", "veritabaniAd", "donemYil", "subeAd",
//   "apiKullaniciAdi", "apiKullaniciSifre", "macAdresi" (boşsa "-"), "base" (isteğe bağlı; adres değişirse) }
const { defineSecret } = require("firebase-functions/params");
const BILSOFT = defineSecret("BILSOFT");
const URL = { test: "https://apiv3test.bilsoft.com", canli: "https://apiv3.bilsoft.com" };

function ayar() {
  let c; try { c = JSON.parse(BILSOFT.value() || "{}"); } catch (e) { throw new Error("BILSOFT gizli değeri geçerli JSON değil"); }
  const eksik = ["vergiNumarasi", "kullaniciAdi", "kullaniciSifre", "apiKullaniciAdi", "apiKullaniciSifre"].filter(k => !c[k]);
  if (eksik.length) throw new Error("BILSOFT gizli değerinde eksik alan: " + eksik.join(", "));
  c.ortam = c.ortam === "canli" ? "canli" : "test"; c.base = String(c.base || URL[c.ortam]).replace(/\/+$/, "");
  return c;
}
// Yanıtın içinden token'ı bul (alan adı belgede yok: token / accessToken / data.token ...)
function tokenBul(o, d = 0) {
  if (!o || d > 4) return null;
  if (typeof o === "string") return o.length > 20 && !/\s/.test(o) ? o : null;
  if (typeof o !== "object") return null;
  for (const [k, v] of Object.entries(o)) if (/token/i.test(k) && typeof v === "string" && v.length > 20) return v;
  for (const v of Object.values(o)) { const t = tokenBul(v, d + 1); if (t) return t; }
  return null;
}
const kisa = (x, n = 300) => { const s = typeof x === "string" ? x : JSON.stringify(x); return s && s.length > n ? s.slice(0, n) + "…" : s; };
async function istek(c, yol, govde, token, method = "POST") {
  const r = await fetch(c.base + yol, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, ...(method === "GET" ? {} : { body: JSON.stringify(govde || {}) }), signal: AbortSignal.timeout(25000) });
  const metin = await r.text(); let j = null; try { j = JSON.parse(metin); } catch (e) { }
  return { status: r.status, ok: r.ok, j, metin };
}
let TOK = null, TOK_AT = 0;
async function giris(c, zorla) {
  if (!zorla && TOK && Date.now() - TOK_AT < 20 * 60e3) return TOK;
  const r = await istek(c, "/api/Auth/GirisYap", { vergiNumarasi: c.vergiNumarasi, kullaniciAdi: c.kullaniciAdi, kullaniciSifre: c.kullaniciSifre, veritabaniAd: c.veritabaniAd || "", donemYil: String(c.donemYil || new Date().getFullYear()), subeAd: c.subeAd || "", apiKullaniciAdi: c.apiKullaniciAdi, apiKullaniciSifre: c.apiKullaniciSifre, macAdresi: c.macAdresi || "-" });
  const t = r.ok ? tokenBul(r.j) : null;
  if (!t) throw new Error(`Giriş başarısız (HTTP ${r.status}): ${kisa(r.j && (r.j.mesaj || r.j.message || r.j.Message) || r.metin)}`);
  TOK = t; TOK_AT = Date.now(); return t;
}
// Bağlantı testi: yalnızca okuma yapar
async function baglantiTesti() {
  const A = [], c = ayar(); A.push({ ad: "Ortam", ok: true, mesaj: (c.ortam === "canli" ? "Canlı · " : "Test · ") + c.base.replace(/^https?:\/\//, "") + ` · dönem ${c.donemYil || "-"} · şube ${c.subeAd || "-"}` });
  const t = await giris(c, true); A.push({ ad: "Giriş (GirisYap)", ok: true, mesaj: "Token alındı" });
  const r = await istek(c, "/api/CariKart/getall", { pagingOptions: { pageSize: 5, pageNumber: 1 } }, t);
  const liste = (o => Array.isArray(o) ? o : o && (Array.isArray(o.data) ? o.data : Array.isArray(o.veri) ? o.veri : o.data && Array.isArray(o.data.items) ? o.data.items : null))(r.j);
  A.push({ ad: "Cari listesi (CariKart/getall)", ok: r.ok && !!liste, mesaj: r.ok ? (liste ? `${liste.length} kayıt okundu` : "Yanıt biçimi tanınmadı: " + kisa(r.j || r.metin, 200)) : `HTTP ${r.status}: ${kisa(r.j || r.metin, 200)}` });
  return { adimlar: A, ornek: (liste || []).slice(0, 5).map(x => x.faturaUnvan || x.unvan || x.cariKod || "").filter(Boolean), yanitAnahtarlar: r.j && typeof r.j === "object" ? Object.keys(r.j).slice(0, 12) : [] };
}
// ---- Cari kartlar ----
const listeBul = o => Array.isArray(o) ? o : o && (Array.isArray(o.data) ? o.data : Array.isArray(o.veri) ? o.veri : o.data && Array.isArray(o.data.items) ? o.data.items : o.data && Array.isArray(o.data.data) ? o.data.data : null);
const nesneBul = o => o && o.data && typeof o.data === "object" && !Array.isArray(o.data) ? o.data : o && o.veri && typeof o.veri === "object" && !Array.isArray(o.veri) ? o.veri : o;
const hataMi = r => !r.ok || !!(r.j && (r.j.success === false || r.j.basarili === false || r.j.isSuccess === false || r.j.Success === false));
const mesajOf = r => kisa((r.j && (r.j.mesaj || r.j.message || r.j.Message || (Array.isArray(r.j.errors) ? r.j.errors.join("; ") : r.j.errors && JSON.stringify(r.j.errors)))) || r.metin || "HTTP " + r.status, 300);
// ERP'de kullanılan alanlar (Bilsoft adlarıyla)
const CARI_ALAN = ["id", "cariKod", "faturaUnvan", "vergiDairesi", "vergiNo", "faturaAdres", "adres", "faturaIl", "faturaIlce", "tel", "cep", "mail", "webAdresi", "yetkili", "grup"];
const cariSade = x => { const o = {}; CARI_ALAN.forEach(k => { o[k] = x[k] == null ? "" : x[k]; }); return o; };
async function cariHepsi() {
  const c = ayar(), t = await giris(c), M = new Map(), N = 500;
  for (let p = 1; p <= 60; p++) {
    const r = await istek(c, "/api/CariKart/getall", { pagingOptions: { pageSize: N, pageNumber: p } }, t);
    if (hataMi(r)) throw new Error("Cari listesi okunamadı: " + mesajOf(r));
    const L = listeBul(r.j); if (!L) throw new Error("Cari listesi yanıt biçimi tanınmadı: " + kisa(r.j || r.metin, 200));
    let yeni = 0; L.forEach(x => { if (x && x.id != null && !M.has(x.id)) { M.set(x.id, cariSade(x)); yeni++; } });
    if (!L.length || !yeni) break;   // sayfa boyutunu Bilsoft sınırlayabilir: boş sayfa gelene kadar devam
  }
  return [...M.values()];
}
// Yalnızca verilen alanları değiştirir: kartın tamamı okunur, alanlar üzerine yazılır, tamamı geri gönderilir
async function cariGuncelle(id, alan) {
  const c = ayar(), t = await giris(c);
  const g = await istek(c, "/api/CariKart/getbyid?id=" + encodeURIComponent(id), null, t, "GET");
  if (hataMi(g)) throw new Error("Kart okunamadı: " + mesajOf(g));
  const obj = nesneBul(g.j); if (!obj || obj.id == null) throw new Error("Kart yanıtı tanınmadı: " + kisa(g.j || g.metin, 200));
  const yeni = { ...obj, ...alan, id: obj.id };
  const u = await istek(c, "/api/CariKart/update", yeni, t, "PUT");
  if (hataMi(u)) throw new Error(mesajOf(u));
  return cariSade(yeni);
}
async function cariEkle(alan) {
  const c = ayar(), t = await giris(c);
  const r = await istek(c, "/api/CariKart/add", { ...alan }, t);
  if (hataMi(r)) throw new Error(mesajOf(r));
  const o = nesneBul(r.j); let id = o && typeof o === "object" ? o.id : (typeof r.j === "number" ? r.j : null);
  if (id == null && alan.cariKod) {   // eklenen kartı koduyla bul
    const q = await istek(c, "/api/CariKart/getall", { veri: { cariKod: alan.cariKod }, pagingOptions: { pageSize: 20, pageNumber: 1 } }, t);
    const L = listeBul(q.j) || []; const x = L.find(z => String(z.cariKod) === String(alan.cariKod)); if (x) id = x.id;
  }
  return cariSade({ ...alan, id: id == null ? null : id });
}
// ---- Satış faturası (Bilsoft'un tarif ettiği tek istek: başlık + cariKart[].cariIsl[] + fatIsl[] + stokIsl[]) ----
// Stoksuz satır, açık hesap. Tutarlar Bilsoft'ta hesaplanmaz: gönderilen değerler kaydedilir. Tarihler yerel saat, sonunda "Z" yok.
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const yerel = d => { const x = new Date(d.getTime() + 3 * 3600e3).toISOString(); return x.slice(0, 19); };   // Türkiye saati
let SON = null, SON_AT = 0;
async function sonSatisFaturasi(c, t) {   // evrak no tahmini ve kullanıcı/şube bilgisi için en son satış faturası (son 60 gün)
  if (SON && Date.now() - SON_AT < 60e3) return SON;
  const L = (await faturaListe(c, t, 60)).filter(f => String(f.faturaTuru || "").toLocaleUpperCase("tr") === "SATIŞ FATURASI");
  SON = L[0] || null; SON_AT = Date.now(); return SON;
}
const sonrakiNo = no => { const m = String(no || "").match(/^(.*?)(\d+)$/); if (!m) return ""; const n = String(BigInt(m[2]) + 1n); return m[1] + n.padStart(m[2].length, "0"); };
async function evrakNoAl(c, t, son) {
  try {
    const r = await istek(c, "/api/Fatura/getevrakno", { veri: { faturaTuru: "SATIŞ FATURASI" } }, t);
    if (!hataMi(r)) { const j = r.j, v = typeof j === "string" ? j : j && (typeof j.data === "string" ? j.data : j.evrakNo || (j.data && j.data.evrakNo)); if (v && typeof v === "string" && /\d/.test(v)) return { no: v, kaynak: "Bilsoft (getevrakno)" }; }
  } catch (e) {}
  const n = son ? sonrakiNo(son.evrakNo) : ""; return { no: n, kaynak: son ? `son satış faturası ${son.evrakNo} + 1` : "" };
}
// e-fatura alanlarının Bilsoft'ta kullanılan gerçek değerleri: son faturalardan okunur (Bilsoft yanıtında değerler şablon kalmıştı)
const EF = ["eFaturaSenaryo", "eFaturaSenaryoTipi", "eFaturaTipi", "eFaturaDurum"];
async function senaryoOrnek(c, t, cariId) {
  const L = (await faturaHepsi(c, t).catch(() => [])).slice(0, 1500);
  const say = {}, cari = L.find(f => f.cariId === cariId && f.eFaturaSenaryo);
  EF.forEach(k => { say[k] = {}; L.forEach(f => { const v = f[k]; if (v != null && String(v).trim() !== "") say[k][v] = (say[k][v] || 0) + 1; }); });
  const ornek = L.filter(f => f.eFaturaSenaryo).slice(0, 6).map(f => ({ id: f.id, evrakNo: f.evrakNo || "", unvan: f.unvan || "", senaryo: f.eFaturaSenaryo, senaryoTipi: f.eFaturaSenaryoTipi || "", tip: f.eFaturaTipi || "", durum: f.eFaturaDurum || "" }));
  return { degerler: say, cariSon: cari ? { senaryo: cari.eFaturaSenaryo, senaryoTipi: cari.eFaturaSenaryoTipi || "", tip: cari.eFaturaTipi || "", evrakNo: cari.evrakNo || "" } : null, ornek, bakilan: L.length };
}
// p: { bsCariId, tarih: "YYYY-AA-GG", vadeGun, aciklama, siparisNo, siparisTarihi, irsaliyeNo, yazi, evrakNo?, kalemler: [{ kod, ad, miktar, birim, fiyat, isk, kdv }] }
async function faturaKes(p, kuru) {
  const c = ayar(), t = await giris(c);
  const g = await istek(c, "/api/CariKart/getbyid?id=" + encodeURIComponent(p.bsCariId), null, t, "GET");
  const cr = !hataMi(g) ? nesneBul(g.j) : null; if (!cr || cr.id == null) throw new Error("Bilsoft cari kartı okunamadı: " + mesajOf(g));
  const K = (p.kalemler || []).slice(0, 200); if (!K.length) throw new Error("Faturada kalem yok");
  const son = await sonSatisFaturasi(c, t).catch(() => null);
  const kul = (son && son.kullaniciAdi) || c.kullaniciAdi || "", sube = c.subeAdi || (son && son.subeAdi) || "Merkez";
  const tarih = /^\d{4}-\d{2}-\d{2}$/.test(p.tarih || "") ? p.tarih : yerel(new Date()).slice(0, 10);
  const saat = yerel(new Date()).slice(11, 16), ft = `${tarih}T${saat}:00`;
  const vd = new Date(tarih + "T12:00:00Z"); vd.setUTCDate(vd.getUTCDate() + Math.max(0, Math.round(Number(p.vadeGun) || 0)));
  const vade = vd.toISOString().slice(0, 10) + `T${saat}:00`;
  let brutT = 0, iskT = 0, kdvT = 0;
  const fatIsl = K.map(k => { const m = Number(k.miktar) || 0, f = r2(k.fiyat), brut = r2(m * f), isk = r2(brut * (Number(k.isk) || 0) / 100), net = r2(brut - isk), kdv = r2(net * (Number(k.kdv) || 0) / 100);
    brutT += brut; iskT += isk; kdvT += kdv;
    return { stokId: null, urunKodu: String(k.kod || "").slice(0, 50), ad: String(k.ad || "").slice(0, 250), miktar: String(m), birim: String(k.birim || "Adet"), brfiyat: f, topfiyat: net,
      iskontoOran: Number(k.isk) || 0, iskontoTutar: isk, kdvOran: String(Number(k.kdv) || 0), kdvTutar: kdv, gtopfiyat: r2(net + kdv), kullaniciAdi: kul, subeAdi: sube }; });
  const net = r2(brutT - iskT), genel = r2(net + r2(kdvT));
  // Taslak: evrak no, e-fatura no ve durum boş gider; numarayı Bilsoft ekranından onaya gönderilince entegratör verir
  const ev = { no: "", kaynak: "Bilsoft onayında entegratör verir" };
  const uuid = require("crypto").randomUUID(); // e-fatura ETTN: Bilsoft eFaturaNo alanında tutar, boşsa "Uuid boş olamaz" hatası verir
  let senaryoTipi = String(p.senaryoTipi || "").trim(); const senaryo = String(p.senaryo || "").trim(), efTip = String(p.efTip || "SATIS").trim();
  if (!senaryo) throw new Error("e-Fatura senaryosu seçilmedi (boş giderse fatura kağıt fatura olarak kaydedilir)");
  if (!kuru && !["E-Fatura", "E-Arşiv"].includes(senaryo)) throw new Error("Senaryo E-Fatura ya da E-Arşiv olmalı");
  if (senaryo === "E-Arşiv") senaryoTipi = "EARSIVFATURA";
  else if (senaryo === "E-Fatura" && !["TEMELFATURA", "TICARIFATURA"].includes(senaryoTipi)) throw new Error("E-Fatura için senaryo tipi TEMELFATURA ya da TICARIFATURA olmalı");
  const aciklama = String(p.aciklama || "").slice(0, 500);
  const govde = { id: 0, cariId: cr.id, cariKod: cr.cariKod || "", unvan: cr.faturaUnvan || "", vd: cr.vergiDairesi || "", vn: cr.vergiNo || "", adres: cr.faturaAdres || cr.adres || "", il: cr.faturaIl || "", ilce: cr.faturaIlce || "",
    tel: cr.tel || "", cep: cr.cep || "", cariMail: cr.mail || "", yetkili: cr.yetkili || "", postakodu: cr.postakodu || "",
    fatTarih: ft, sevkTarih: ft, saat, faturaTuru: "SATIŞ FATURASI", odemeSekli: "Açık Hesap", evrakNo: "",
    eFaturaSenaryo: senaryo, eFaturaTipi: efTip, eFaturaSenaryoTipi: senaryoTipi, eFaturaDurum: p.durumTaslak === false ? "" : "Taslak", eFaturaNo: uuid,
    toplam: net, kdv: r2(kdvT), gtoplam: genel, iskonto: r2(iskT), yazi: String(p.yazi || ""), aciklama, kullaniciAdi: kul, subeAdi: sube,
    siparisNo: String(p.siparisNo || "").slice(0, 60), irsaliyeNo: String(p.irsaliyeNo || "").slice(0, 120), ...(p.siparisTarihi ? { siparisTarihi: p.siparisTarihi + "T00:00:00" } : {}),
    cariKart: [{ id: cr.id, cariIsl: [{ cariId: cr.id, tarih: ft, vade, tip: "SATIŞ FATURASI", odemeSekli: "Açık Hesap", aciklama: `Satış faturası${p.siparisNo ? " · sipariş " + String(p.siparisNo).slice(0, 60) : ""}`, evrakNo: "", borc: genel, alacak: 0, kullaniciAdi: kul, subeAdi: sube }] }],
    fatIsl,
    stokIsl: [{ stokId: null, tur: "ÇIKIŞ", adet: "0", tarih: ft, aciklama: String(p.siparisNo || "").slice(0, 60), kullaniciAdi: kul, subeAdi: sube }],
    faturaKodlar: [], faturaTeslimAdres: [], sevkBilgileri: [], soforBilgileri: [] };
  const ozet = { cari: { id: cr.id, kod: cr.cariKod || "", unvan: cr.faturaUnvan || "" }, evrakNo: ev.no, evrakKaynak: ev.kaynak, sonFatura: son ? { id: son.id, evrakNo: son.evrakNo || "", tarih: String(son.fatTarih || "").slice(0, 10) } : null,
    tarih: ft, vade: vade.slice(0, 10), kullanici: kul, sube, eFatura: { senaryo, senaryoTipi, tip: efTip, uuid }, toplam: { brut: r2(brutT), iskonto: r2(iskT), net, kdv: r2(kdvT), genel }, satirSayi: fatIsl.length };
  if (kuru) return { kuru: true, ...ozet, senaryoBilgi: await senaryoOrnek(c, t, cr.id).catch(e => ({ hata: e.message })) };
  const a = await istek(c, "/api/Fatura/Add", govde, t);
  if (hataMi(a)) throw new Error("Fatura kaydedilemedi: " + mesajOf(a));
  let fid = (o => o && typeof o === "object" ? o.id : null)(nesneBul(a.j)); if (fid == null && typeof a.j === "number") fid = a.j;
  const ham = kisa(a.j || a.metin || ("HTTP " + a.status), 600);
  if (!fid) { const L = await faturaHepsi(c, t, true).catch(() => []); const x = L.find(z => z.cariId === cr.id && !String(z.evrakNo || "").trim() && Math.abs(Number(z.gtoplam) - genel) < 0.05); if (x) fid = x.id; }
  SON = null;
  if (!fid) throw new Error("Bilsoft isteği hatasız yanıtladı ama fatura Bilsoft'ta bulunamadı; ERP'de işaretlenmedi. Bilsoft yanıtı: " + ham);
  let kayit = await istek(c, "/api/Fatura/getbyid?id=" + encodeURIComponent(fid), null, t, "GET").then(r => nesneBul(r.j)).catch(() => null), uuidYol = "Add ile kaydedildi";
  if (kayit && !String(kayit.eFaturaNo || "").trim()) { // Fatura/Add eFaturaNo alanını yok sayıyor: kayıt güncellenerek yazılır
    const u = await uuidYaz(c, t, kayit, uuid); uuidYol = u.mesaj; if (u.kayit) kayit = u.kayit;
  }
  return { kuru: false, faturaId: fid, yanit: ham, ...ozet, bilsoft: kayit ? { evrakNo: kayit.evrakNo || "", senaryo: kayit.eFaturaSenaryo || "", senaryoTipi: kayit.eFaturaSenaryoTipi || "", durum: kayit.eFaturaDurum || "", gtoplam: kayit.gtoplam, uuid: kayit.eFaturaNo || "", uuidYol } : null };
}
const fatSade = f => ({ id: f.id, evrakNo: f.evrakNo || "", tarih: String(f.fatTarih || "").slice(0, 16), unvan: f.unvan || "", gtoplam: f.gtoplam, faturaTuru: f.faturaTuru || "", sube: f.subeAdi || "", kullanici: f.kullaniciAdi || "", efatura: f.eFaturaDurum || "", senaryo: f.eFaturaSenaryo || "", senaryoTipi: f.eFaturaSenaryoTipi || "", cariId: f.cariId });
// Bilsoft getall "veri" ve "orderBy" alanlarını dikkate almıyor: arama kelimesi ve tarih aralığıyla okunur, süzme burada yapılır
const gunStr = (g) => { const d = new Date(Date.now() + 3 * 3600e3 + g * 864e5); return d.toISOString().slice(0, 10); };
async function faturaListe(c, t, gunGeri, ek) {
  const M = new Map(), ekle = r => (listeBul(r.j) || []).forEach(f => { if (f && f.id != null) M.set(f.id, f); });
  const tarih = { baslangicTarih: gunStr(-gunGeri) + "T00:00:00", bitisTarih: gunStr(1) + "T23:59:59", tarihSutunAdi: "fatTarih" };
  for (let p = 1; p <= 10; p++) { const r = await istek(c, "/api/Fatura/GetListFatTarih", { ...tarih, ...(ek || {}), pagingOptions: { pageSize: 500, pageNumber: p } }, t); if (hataMi(r)) break; const n = M.size; ekle(r); if ((listeBul(r.j) || []).length < 500 || M.size === n) break; }
  return [...M.values()].sort((a, b) => b.id - a.id);
}
let FH = null, FH_AT = 0;
async function faturaHepsi(c, t, taze) {
  if (!taze && FH && Date.now() - FH_AT < 5 * 60e3) return FH;
  const M = new Map(), tarih = { baslangicTarih: "2015-01-01T00:00:00", bitisTarih: gunStr(1) + "T23:59:59" };
  for (let p = 1; p <= 40; p++) {
    const r = await istek(c, "/api/Fatura/getall", { ...tarih, pagingOptions: { pageSize: 500, pageNumber: p } }, t);
    if (hataMi(r)) { if (p === 1) throw new Error("Fatura listesi okunamadı: " + mesajOf(r)); break; }
    const L = listeBul(r.j) || [], n = M.size; L.forEach(f => { if (f && f.id != null) M.set(f.id, f); });
    if (!L.length || M.size === n) break;
  }
  FH = [...M.values()].sort((a, b) => b.id - a.id); FH_AT = Date.now(); return FH;
}
async function faturaAra(c, t, no) {
  const M = new Map();
  (await faturaHepsi(c, t, true)).forEach(f => M.set(f.id, f));
  return [...M.values()].filter(f => String(f.evrakNo || "").trim() === no).sort((a, b) => b.id - a.id);
}
// Evrak numarasıyla ve son 10 günün faturaları arasında arar (yalnızca okuma)
async function uuidYaz(c, t, f, uuid) {
  uuid = uuid || require("crypto").randomUUID(); const hata = [];
  for (const [yol, m] of [["/api/Fatura/Update", "POST"], ["/api/Fatura/update", "PUT"]]) {
    const r = await istek(c, yol, { ...f, eFaturaNo: uuid }, t, m).catch(e => ({ ok: false, status: 0, metin: e.message }));
    const g = await istek(c, "/api/Fatura/getbyid?id=" + f.id, null, t, "GET").then(r => nesneBul(r.j)).catch(() => null);
    if (g && String(g.eFaturaNo || "").trim()) return { ok: true, kayit: g, mesaj: `UUID ${yol} (${m}) ile yazıldı` };
    hata.push(`${yol} ${m}: HTTP ${r.status} ${hataMi(r) ? mesajOf(r) : "yanıt olumlu ama alan boş kaldı"}`);
  }
  return { ok: false, mesaj: "UUID yazılamadı · " + hata.join(" | ") };
}
// Tek faturanın tüm dolu alanları (#id ile aranınca): Bilsoft'un neyi nerede tuttuğunu görmek için
const doluAlan = f => { const o = {}; Object.keys(f || {}).forEach(k => { const v = f[k]; if (v != null && v !== "" && typeof v !== "object") o[k] = v; else if (Array.isArray(v)) o[k] = `[${v.length}]`; }); return o; };
// Arama birkaç yoldan yapılır; her yolun sonucu "tani" olarak döner (hangi uç kaç kayıt döndü, hata ne)
const efAlan = f => { const o = {}; Object.keys(f || {}).forEach(k => { if (/^e?fatura(no|durum|senaryo|tipi|senaryotipi)|uuid|ettn|^efatura/i.test(k)) o[k] = f[k]; }); return o; };
let S_UUID_ATA = false;
async function faturaBul(no, uuidAta) {
  S_UUID_ATA = !!uuidAta;
  const c = ayar(), t = await giris(c); no = String(no || "").trim();
  const tani = [], M = new Map(), tarih = { baslangicTarih: "2015-01-01T00:00:00", bitisTarih: gunStr(1) + "T23:59:59" };
  const dene = async (ad, yol, govde, filtre) => {
    try { const r = await istek(c, yol, govde, t), L = listeBul(r.j);
      tani.push({ ad, http: r.status, sayi: L ? L.length : null, mesaj: hataMi(r) ? mesajOf(r) : L ? "" : "Yanıt biçimi tanınmadı: " + kisa(r.j || r.metin, 160) });
      (L || []).filter(filtre || (() => true)).forEach(f => { if (f && f.id != null) M.set(ad.startsWith("Tmp") ? "tmp" + f.id : f.id, { ...f, _kaynak: ad }); }); return L || []; }
    catch (e) { tani.push({ ad, http: 0, sayi: null, mesaj: String(e.message || e).slice(0, 160) }); return []; } };
  const idAra = /^#?\d{1,9}$/.test(no) ? Number(no.replace("#", "")) : null;
  if (idAra) {
    const f = await istek(c, "/api/Fatura/getbyid?id=" + idAra, null, t, "GET").then(r => nesneBul(r.j)).catch(() => null);
    const g = await istek(c, "/api/Fatura/GetByIdAll?id=" + idAra, null, t, "GET").then(r => r.j).catch(() => null);
    if (!f || f.id == null) return { aranan: no, eslesen: [], son: [], tani: [{ ad: "Fatura/getbyid", http: 0, sayi: 0, mesaj: "Bu kimlikle fatura yok" }] };
    let uuid = null; if (S_UUID_ATA && !String(f.eFaturaNo || "").trim()) uuid = await uuidYaz(c, t, f);
    const f2 = uuid && uuid.kayit ? uuid.kayit : f;
    return { aranan: no, eslesen: [fatSade(f2)], son: [], detay: [{ id: f2.id, evrakNo: f2.evrakNo || "", alanlar: efAlan(f2) }], tumAlan: doluAlan(f2), ekler: g && typeof g === "object" ? Object.keys(nesneBul(g) || {}).filter(k => Array.isArray((nesneBul(g) || {})[k])).map(k => `${k}: ${(nesneBul(g) || {})[k].length}`) : [], uuid, tani: [] };
  }
  const esit = f => !!no && (String(f.evrakNo || "").trim() === no || String(f.eFaturaNo || "").trim() === no);
  const sg = { pagingOptions: { pageSize: 50, pageNumber: 1 } };
  if (no) {
    await dene("Fatura/getall · evrakNo", "/api/Fatura/getall", { aranacakKelime: no, aranacakKelimeSutuns: ["evrakNo"], ...sg }, esit);
    await dene("Fatura/getall · evrakNo + tarih", "/api/Fatura/getall", { aranacakKelime: no, aranacakKelimeSutuns: ["evrakNo"], ...tarih, ...sg }, esit);
    await dene("Fatura/GetListAll · evrakNo + tarih", "/api/Fatura/GetListAll", { aranacakKelime: no, aranacakKelimeSutuns: ["evrakNo"], ...tarih, ...sg }, esit);
    await dene("Fatura/getall · eFaturaNo", "/api/Fatura/getall", { aranacakKelime: no, aranacakKelimeSutuns: ["eFaturaNo"], ...tarih, ...sg }, esit);
  }
  let H = []; try { H = await faturaHepsi(c, t, true); tani.push({ ad: "Fatura/getall · tüm faturalar (sayfa sayfa, burada süzülür)", http: 200, sayi: H.length, mesaj: H.length ? `en eski #${H[H.length - 1].id} · en yeni #${H[0].id}` : "" }); }
  catch (e) { tani.push({ ad: "Fatura/getall · tüm faturalar", http: 0, sayi: null, mesaj: String(e.message || e).slice(0, 200) }); }
  H.filter(esit).forEach(f => M.set(f.id, { ...f, _kaynak: "tüm faturalar" }));
  const es = [...M.values()].filter(esit).sort((a, b) => b.id - a.id);
  const sonL = await dene("Fatura/GetListFatTarih · son 30 gün", "/api/Fatura/GetListFatTarih", { baslangicTarih: gunStr(-30) + "T00:00:00", bitisTarih: gunStr(1) + "T23:59:59", tarihSutunAdi: "fatTarih", pagingOptions: { pageSize: 500, pageNumber: 1 } });
  const sonG = sonL.length || true ? [] : await dene("Fatura/getall · son kayıtlar", "/api/Fatura/getall", { ...tarih, pagingOptions: { pageSize: 30, pageNumber: 1 } });
  const tmp = await dene("TmpFatura/getall (taslak tablosu?)", "/api/TmpFatura/getall", { ...tarih, pagingOptions: { pageSize: 20, pageNumber: 1 } });
  // bulunan faturanın tam kaydı: e-fatura alanlarının Bilsoft'ta nasıl yazıldığını görmek için
  const detay = [];
  for (const f of es.slice(0, 2)) { const d = await istek(c, "/api/Fatura/getbyid?id=" + f.id, null, t, "GET").then(r => nesneBul(r.j)).catch(() => null); if (d) detay.push({ id: f.id, evrakNo: d.evrakNo || "", alanlar: efAlan(d) }); }
  const son = (H.length ? H : [...sonL, ...sonG]).slice().sort((a, b) => b.id - a.id).slice(0, 15);
  const dag = {}; ["eFaturaSenaryo", "eFaturaSenaryoTipi", "eFaturaTipi", "eFaturaDurum"].forEach(k => { dag[k] = {}; H.forEach(f => { const v = f[k] == null || f[k] === "" ? "(boş)" : f[k]; dag[k][v] = (dag[k][v] || 0) + 1; }); });
  return { aranan: no, eslesen: es.map(f => ({ ...fatSade(f), kaynak: f._kaynak })), son: son.map(fatSade), detay, dag, toplam: H.length, tmp: tmp.slice(0, 10).map(f => ({ ...fatSade(f), ef: efAlan(f) })), tani };
}
// Taslak faturayı siler; bağlı cari/stok hareketleri de silinir. Yalnızca e-fatura numarası almamış (onaya gönderilmemiş) faturalar.
async function faturaSil(id) {
  const c = ayar(), t = await giris(c); id = Number(id); if (!(id > 0)) throw new Error("Fatura kimliği geçersiz");
  const f = await istek(c, "/api/Fatura/getbyid?id=" + id, null, t, "GET").then(r => nesneBul(r.j)).catch(() => null);
  if (!f || f.id == null) throw new Error("Fatura Bilsoft'ta bulunamadı (id " + id + ")");
  if (!/^e-?(fatura|ar[sş]iv)$/i.test(String(f.eFaturaSenaryo || "").trim()) || String(f.evrakNo || "").trim()) throw new Error("Yalnızca ERP'den kaydedilen, numarası olmayan e-fatura/e-arşiv taslakları silinebilir (bu kayıt: " + (f.evrakNo || f.eFaturaSenaryo || "kağıt fatura") + ")");
  if (/gönder|onay|kabul|basar|başar|kuyruk|gib|işlem/i.test(String(f.eFaturaDurum || ""))) throw new Error(`Bu fatura onaya/GİB'e gönderilmiş (${f.eFaturaNo || f.eFaturaDurum}); ERP'den silinemez`);
  const r = await istek(c, "/api/Fatura/ControlDeleteById?entityId=" + id, null, t, "DELETE");
  if (hataMi(r)) throw new Error("Silinemedi: " + mesajOf(r));
  const geri = await istek(c, "/api/Fatura/getbyid?id=" + id, null, t, "GET").then(r => nesneBul(r.j)).catch(() => null);
  if (geri && geri.id == id) throw new Error("Bilsoft silme isteğini yanıtladı ama fatura hâlâ duruyor: " + kisa(r.j || r.metin, 300));
  return { silindi: true, id, evrakNo: f.evrakNo || "", unvan: f.unvan || "", gtoplam: f.gtoplam };
}
module.exports = { BILSOFT, baglantiTesti, cariHepsi, cariGuncelle, cariEkle, faturaKes, faturaBul, faturaSil };

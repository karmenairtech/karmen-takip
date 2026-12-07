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
// ---- Satış faturası ----
// Bilsoft'ta fatura başlığı (Fatura/Add) ve satırları (FatIsl/add) ayrı kaydedilir. Tür, ödeme şekli, döviz, KDV dahil/hariç, depo gibi
// kod alanları belgede yok: Bilsoft'taki en son satış faturası "şablon" alınır ve aynı değerler kullanılır.
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const yak = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.05;
const BAS_KOPYA = ["faturaTuru", "faturaTurId", "odemeSekli", "odemeSekliId", "dovizTurId", "paraBirimi", "dovizKur", "subeAdi", "kullaniciAdi", "ulke", "faturaUlke"];
const SAT_KOPYA = ["kdvDahil", "kdvDahilId", "otvDahil", "otvDahilId", "oivDahil", "oivDahilId", "depoId", "satisDovizTurId", "satisDovizKur", "alisDovizTurId", "alisDovizKur", "kdvDurum", "kullaniciAdi", "subeAdi"];
let SAB = null, SAB_AT = 0;
async function faturaSablon(zorla) {
  if (!zorla && SAB && Date.now() - SAB_AT < 6 * 3600e3) return SAB;
  const c = ayar(), t = await giris(c);
  const r = await istek(c, "/api/Fatura/getall", { pagingOptions: { pageSize: 40, pageNumber: 1 }, orderBy: "id", desc: true }, t);
  if (hataMi(r)) throw new Error("Faturalar okunamadı: " + mesajOf(r));
  const L0 = listeBul(r.j) || [], L = L0.filter(f => /sat/i.test(String(f.faturaTuru || "")) && !/iade|alı?ş/i.test(String(f.faturaTuru || ""))).sort((a, b) => b.id - a.id);
  if (!L.length) throw new Error("Bilsoft'ta örnek alınacak satış faturası bulunamadı. Son faturaların türleri: " + kisa([...new Set(L0.map(f => f.faturaTuru))].join(", ") || "yok", 200));
  const f = L[0]; let satir = null;
  const g = await istek(c, "/api/Fatura/GetByIdAll?id=" + encodeURIComponent(f.id), null, t, "GET");
  const o = !hataMi(g) ? nesneBul(g.j) : null;
  if (o && typeof o === "object") for (const v of Object.values(o)) if (Array.isArray(v) && v.length && v[0] && typeof v[0] === "object" && ("brfiyat" in v[0] || "miktar" in v[0])) { satir = v[0]; break; }
  if (!satir) { const q = await istek(c, "/api/FatIsl/getall", { veri: { fatId: f.id }, pagingOptions: { pageSize: 10, pageNumber: 1 } }, t); satir = (listeBul(q.j) || []).find(x => String(x.fatId) === String(f.id)) || null; }
  const bas = {}; BAS_KOPYA.forEach(k => { if (f[k] != null) bas[k] = f[k]; });
  const sat = {}; if (satir) SAT_KOPYA.forEach(k => { if (satir[k] != null) sat[k] = satir[k]; });
  // tutar alanlarının anlamı: toplam iskonto öncesi mi sonrası mı, satır toplamı brüt mü net mi
  const basBrut = !yak(f.gtoplam, (Number(f.toplam) || 0) + (Number(f.kdv) || 0)) && yak(f.gtoplam, (Number(f.toplam) || 0) - (Number(f.iskonto) || 0) + (Number(f.kdv) || 0));
  const satBrut = !!satir && Number(satir.iskontoTutar) > 0 && yak(satir.topfiyat, Number(satir.miktar) * Number(satir.brfiyat));
  const tip = {}; if (satir) ["miktar", "kdvOran", "brfiyat"].forEach(k => { tip[k] = typeof satir[k]; });
  SAB = { id: f.id, evrakNo: f.evrakNo || "", faturaTuru: f.faturaTuru || "", bas, sat, basBrut, satBrut, tip, satirVar: !!satir }; SAB_AT = Date.now();
  return SAB;
}
const istanbulSaat = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(11, 16);
// p: { bsCariId, tarih: "YYYY-AA-GG", aciklama, siparisNo, siparisTarihi, irsaliyeNo, yazi, kalemler: [{ kod, ad, miktar, birim, fiyat, isk, kdv }] }
async function faturaKes(p, kuru) {
  const c = ayar(), t = await giris(c), S = await faturaSablon(kuru);
  if (!S.satirVar) throw new Error(`Şablon faturanın (#${S.id}) satırları okunamadı; satır kod alanları belirlenemedi`);
  const g = await istek(c, "/api/CariKart/getbyid?id=" + encodeURIComponent(p.bsCariId), null, t, "GET");
  const cr = !hataMi(g) ? nesneBul(g.j) : null; if (!cr || cr.id == null) throw new Error("Bilsoft cari kartı okunamadı: " + mesajOf(g));
  const K = (p.kalemler || []).slice(0, 200); if (!K.length) throw new Error("Faturada kalem yok");
  let brutT = 0, iskT = 0, kdvT = 0;
  const tipli = (k, v) => S.tip[k] === "string" ? String(v) : v;
  const satirlar = K.map(k => { const m = Number(k.miktar) || 0, f = r2(k.fiyat), brut = r2(m * f), isk = r2(brut * (Number(k.isk) || 0) / 100), net = r2(brut - isk), kdv = r2(net * (Number(k.kdv) || 0) / 100);
    brutT += brut; iskT += isk; kdvT += kdv;
    return { ...S.sat, id: 0, fatId: 0, stokId: 0, urunKodu: String(k.kod || "").slice(0, 50), barkod: "", ad: String(k.ad || "").slice(0, 250), miktar: tipli("miktar", m), birim: String(k.birim || "Adet"), brfiyat: f,
      iskontoOran: Number(k.isk) || 0, iskontoTutar: isk, topfiyat: S.satBrut ? brut : net, kdvTutar: kdv, kdvOran: tipli("kdvOran", Number(k.kdv) || 0), gtopfiyat: r2(net + kdv), maliyet: 0 }; });
  const netT = r2(brutT - iskT);
  const tarih = /^\d{4}-\d{2}-\d{2}$/.test(p.tarih || "") ? p.tarih : new Date().toISOString().slice(0, 10);
  const bas = { ...S.bas, id: 0, cariId: cr.id, cariKod: cr.cariKod || "", unvan: cr.faturaUnvan || "", adres: cr.faturaAdres || cr.adres || "", vd: cr.vergiDairesi || "", vn: cr.vergiNo || "", il: cr.faturaIl || "", ilce: cr.faturaIlce || "",
    tel: cr.tel || "", cep: cr.cep || "", cariMail: cr.mail || "", yetkili: cr.yetkili || "", postakodu: cr.postakodu || "", sevkAdresi: cr.sevkAdresi || "", cariGrup: cr.grup || "", ticaretsicilno: cr.ticaretsicilno || "",
    fatTarih: tarih + "T00:00:00", sevkTarih: tarih + "T00:00:00", saat: istanbulSaat(), toplam: S.basBrut ? r2(brutT) : netT, iskonto: r2(iskT), kdv: r2(kdvT), gtoplam: r2(netT + kdvT), yazi: String(p.yazi || ""),
    odenen: 0, alinan: 0, maliyet: 0, evrakNo: "", fisno: 0, aciklama: String(p.aciklama || "").slice(0, 500), siparisNo: String(p.siparisNo || "").slice(0, 60), irsaliyeNo: String(p.irsaliyeNo || "").slice(0, 120),
    ...(p.siparisTarihi ? { siparisTarihi: p.siparisTarihi + "T00:00:00" } : {}), eFaturaNo: "", eFaturaDurum: "", eFaturaMailGonderildiMi: false, irsaliyeFaturalandi: false };
  const ozet = { sablon: { id: S.id, evrakNo: S.evrakNo, faturaTuru: S.faturaTuru, basBrut: S.basBrut, satBrut: S.satBrut }, cari: { id: cr.id, kod: cr.cariKod || "", unvan: cr.faturaUnvan || "" },
    toplam: { brut: r2(brutT), iskonto: r2(iskT), net: netT, kdv: r2(kdvT), genel: r2(netT + kdvT) }, satirSayi: satirlar.length,
    alanlar: Object.fromEntries(Object.entries(S.bas).map(([k, v]) => [k, String(v)])), satirAlan: Object.fromEntries(Object.entries(S.sat).map(([k, v]) => [k, String(v)])) };
  if (kuru) return { kuru: true, ...ozet };
  // 1) başlık
  const a = await istek(c, "/api/Fatura/Add", bas, t);
  if (hataMi(a)) throw new Error("Fatura başlığı kaydedilemedi: " + mesajOf(a));
  let fid = (o => o && typeof o === "object" ? o.id : null)(nesneBul(a.j)); if (fid == null && typeof a.j === "number") fid = a.j;
  if (fid == null || fid === 0) {   // yanıtta numara yoksa son faturalardan bul
    const q = await istek(c, "/api/Fatura/getall", { pagingOptions: { pageSize: 10, pageNumber: 1 }, orderBy: "id", desc: true }, t);
    const x = (listeBul(q.j) || []).filter(z => String(z.cariId) === String(cr.id) && yak(z.gtoplam, bas.gtoplam)).sort((u, v) => v.id - u.id)[0]; if (x) fid = x.id;
  }
  if (fid == null || fid === 0) throw new Error("Fatura başlığı kaydedildi ama Bilsoft fatura numarası okunamadı; Bilsoft'ta kontrol edin (satırlar eklenmedi). Yanıt: " + kisa(a.j || a.metin, 200));
  // 2) satırlar; biri hata verirse eklenenler ve başlık geri silinir
  const eklenen = [];
  try {
    for (const s of satirlar) { const r = await istek(c, "/api/FatIsl/add", { ...s, fatId: fid }, t); if (hataMi(r)) throw new Error(`Satır kaydedilemedi (${s.urunKodu || s.ad}): ` + mesajOf(r)); const o = nesneBul(r.j); if (o && o.id) eklenen.push(o.id); }
  } catch (e) {
    for (const id of eklenen) await istek(c, "/api/FatIsl/deletebyid?entityId=" + id, null, t, "DELETE").catch(() => {});
    const d = await istek(c, "/api/Fatura/deletebyid?entityId=" + fid, null, t, "DELETE").catch(() => null);
    throw new Error(e.message + (d && !hataMi(d) ? " · yarım kalan fatura Bilsoft'tan geri silindi" : ` · DİKKAT: Bilsoft'ta #${fid} numaralı yarım fatura kalmış olabilir, kontrol edin`));
  }
  // 3) oluşan faturayı oku (evrak no)
  let evrakNo = ""; try { const q = await istek(c, "/api/Fatura/getall", { veri: { id: fid }, pagingOptions: { pageSize: 5, pageNumber: 1 }, orderBy: "id", desc: true }, t); const x = (listeBul(q.j) || []).find(z => String(z.id) === String(fid)); if (x) evrakNo = x.evrakNo || x.eFaturaNo || ""; } catch (e) {}
  return { kuru: false, faturaId: fid, evrakNo, ...ozet };
}
module.exports = { BILSOFT, baglantiTesti, cariHepsi, cariGuncelle, cariEkle, faturaKes };

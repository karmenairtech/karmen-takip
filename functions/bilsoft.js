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
async function istek(c, yol, govde, token) {
  const r = await fetch(c.base + yol, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(govde || {}), signal: AbortSignal.timeout(25000) });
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
module.exports = { BILSOFT, baglantiTesti };

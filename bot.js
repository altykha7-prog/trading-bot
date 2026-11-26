/*****************************************************************
 بوت إشارات الذهب (XAU/USD) - نسخة سحابية مجانية على Google Apps Script
 - شغال 24 ساعة من غير موبايلك ومن غير Pydroid
 - ابعت أي رسالة (مثلا 1) في تليجرام: يرد في ثواني بالإشارة أو بالتحليل
 - 2: إحصائيات النتائج بالساعة
 - رقم سعر اكسنس (مثلا 3520.40): يحسبلك المستويات عليه
 - بيبعت الإشارات تلقائي لكل المشتركين، ويتابعها (الهدف/الستوب/تحريك الستوب/عكس الاتجاه)
 - للتجربة والتعليم فقط. مش نصيحة مالية
*****************************************************************/

// ================== الإعدادات (غيّر التلات الأولانيين) ==================
const TOKEN = "AAF4nzkEvK01IuLqV5J48 EitMJFtROTTOJs";          // التوكن الجديد من BotFather
const SECRET = "PUT_RANDOM_WORD_HERE";       // أي كلمة سرية عشوائية (حروف وأرقام بس)
const WEB_APP_URL = "PASTE_WEB_APP_URL_HERE"; // رابط النشر (بعد ما تنشر المشروع)

const SL_ATR = 1.5;          // الستوب = 1.5 x ATR
const RR = 1.5;              // الهدف = 1.5 x المخاطرة
const BE_R = 1.0;            // لما الربح يوصل 1 x المخاطرة: حرّك الستوب لنقطة الدخول
const ENTRY_TOL_ATR = 0.3;   // أبعد مسافة مسموح تدخل بعد سعر الدخول
const MIN_SCORE = 4;         // لازم الـ 4 شروط يتفقوا
const EXPIRE_HOURS = 12;     // التوصية اللي ماخلصتش تتقفل بعد كده
const PIP = 0.10;            // 1 بيب ذهب = 0.10$ (اتأكد من مواصفات الرمز في MT5)
const TZ = "Africa/Cairo";   // توقيت السجل بالساعات
const MAX_SUBS = 600;        // أقصى عدد مشتركين (حد التخزين المجاني)
// =====================================================================

const API = "https://api.telegram.org/bot" + TOKEN;
const PROPS = PropertiesService.getScriptProperties();
const DISCLAIMER = "⚠️ تعليمي وتجريبي، مش نصيحة مالية. التداول فيه خسارة، جرّب على Demo.";

const HELP =
  "أهلا 👋 بوت إشارات الذهب (XAU/USD) - تجريبي\n\n" +
  "• ابعت أي رسالة (مثلا 1): أرد بالإشارة أو التحليل الحالي.\n" +
  "• ابعت 2: إحصائيات النتائج بالساعة.\n" +
  "• ابعت سعر اكسنس كرقم (مثلا 3520.40): أحسبلك المستويات عليه.\n" +
  "• /stop: وقف التنبيهات التلقائية.\n\n" + DISCLAIMER;

// ---------------------------------------------------------------
// أدوات عامة
// ---------------------------------------------------------------
function dist(x) { return x.toFixed(2) + "$ ≈ " + Math.round(x / PIP) + " بيب"; }
function f2(x) { return Number(x).toFixed(2); }

function getJ(key, def) {
  const v = PROPS.getProperty(key);
  if (!v) return def;
  try { return JSON.parse(v); } catch (e) { return def; }
}
function setJ(key, val) { PROPS.setProperty(key, JSON.stringify(val)); }

// ---------------------------------------------------------------
// تليجرام
// ---------------------------------------------------------------
function tg(method, payload) {
  try {
    return UrlFetchApp.fetch(API + "/" + method, {
      method: "post", contentType: "application/json",
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
  } catch (e) { console.log("tg error", e); return null; }
}
function send(chatId, text) { tg("sendMessage", { chat_id: chatId, text: text }); }

function broadcast(text) {
  const subs = getJ("subs", []);
  if (!subs.length) return;
  const keep = [];
  for (let i = 0; i < subs.length; i += 25) {
    const chunk = subs.slice(i, i + 25);
    const reqs = chunk.map(function (id) {
      return { url: API + "/sendMessage", method: "post", contentType: "application/json",
               payload: JSON.stringify({ chat_id: id, text: text }), muteHttpExceptions: true };
    });
    let resps = null;
    try { resps = UrlFetchApp.fetchAll(reqs); } catch (e) { resps = null; }
    chunk.forEach(function (id, j) {
      if (resps && resps[j].getResponseCode() === 403) return; // المستخدم حظر البوت
      keep.push(id);
    });
    if (subs.length > 25) Utilities.sleep(1000);
  }
  if (keep.length !== subs.length) setJ("subs", keep);
}

function subscribe(chatId) {
  const subs = getJ("subs", []);
  if (subs.indexOf(chatId) === -1 && subs.length < MAX_SUBS) { subs.push(chatId); setJ("subs", subs); }
}
function unsubscribe(chatId) {
  setJ("subs", getJ("subs", []).filter(function (x) { return x !== chatId; }));
}

// ---------------------------------------------------------------
// الأسعار
// ---------------------------------------------------------------
function fetchJson(url, headers) {
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: headers || {} });
  if (r.getResponseCode() !== 200) throw new Error("HTTP " + r.getResponseCode());
  return JSON.parse(r.getContentText());
}

function getBinance() {
  const base = "https://fapi.binance.com/fapi/v1";
  const k = fetchJson(base + "/klines?symbol=XAUUSDT&interval=15m&limit=1000");
  const rows = k.map(function (x) { return [x[0] / 1000, +x[1], +x[2], +x[3], +x[4]]; });
  try {
    const p = +fetchJson(base + "/ticker/price?symbol=XAUUSDT").price;
    const L = rows[rows.length - 1];
    rows[rows.length - 1] = [L[0], L[1], Math.max(L[2], p), Math.min(L[3], p), p];
  } catch (e) {}
  return rows;
}

function getYahoo(sym) {
  const j = fetchJson("https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(sym) + "?interval=15m&range=30d", { "User-Agent": "Mozilla/5.0" });
  const res = j.chart.result[0], q = res.indicators.quote[0], rows = [];
  for (let i = 0; i < res.timestamp.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) continue;
    rows.push([res.timestamp[i], o, h, l, c]);
  }
  return rows;
}

const SOURCES = [
  ["Binance XAUUSDT", getBinance],
  ["Yahoo XAUUSD=X", function () { return getYahoo("XAUUSD=X"); }],
  ["Yahoo GC=F (احتياطي، فرق السعر أكبر)", function () { return getYahoo("GC=F"); }]
];

function freshRows() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get("rows");
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  let lastErr = "";
  for (let i = 0; i < SOURCES.length; i++) {
    const name = SOURCES[i][0];
    try {
      let rows = SOURCES[i][1]();
      if (rows.length < 300) { lastErr = "بيانات قليلة من " + name; continue; }
      if (Date.now() / 1000 - rows[rows.length - 1][0] > 45 * 60) {
        lastErr = "السوق مقفول حاليا (أو البيانات قديمة)"; continue;
      }
      rows = rows.slice(-1000);
      const out = { rows: rows, source: name };
      try { cache.put("rows", JSON.stringify(out), 40); } catch (e) {}
      return out;
    } catch (e) { lastErr = name + ": " + e.message; }
  }
  return { err: lastErr || "مفيش مصدر أسعار شغال دلوقتي" };
}

// ---------------------------------------------------------------
// المؤشرات
// ---------------------------------------------------------------
function ema(v, n) {
  const k = 2 / (n + 1), o = [v[0]];
  for (let i = 1; i < v.length; i++) o.push(v[i] * k + o[i - 1] * (1 - k));
  return o;
}
function rsi(c, n) {
  n = n || 14;
  const a = 1 / n, o = [50];
  let ag = null, al = null;
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0);
    if (ag === null) { ag = g; al = l; } else { ag = a * g + (1 - a) * ag; al = a * l + (1 - a) * al; }
    o.push(al === 0 ? 100 : 100 - 100 / (1 + ag / al));
  }
  return o;
}
function atr(h, l, c, n) {
  n = n || 14;
  const a = 1 / n, o = [h[0] - l[0]];
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    o.push(a * tr + (1 - a) * o[i - 1]);
  }
  return o;
}

// التحليل على الشموع المقفولة بس
function analyze(rows) {
  const closed = rows.slice(0, -1);
  const h = closed.map(function (x) { return x[2]; });
  const l = closed.map(function (x) { return x[3]; });
  const c = closed.map(function (x) { return x[4]; });

  const e20 = ema(c, 20), e50 = ema(c, 50), r = rsi(c);
  const e12 = ema(c, 12), e26 = ema(c, 26);
  const macd = e12.map(function (v, i) { return v - e26[i]; });
  const sg = ema(macd, 9);
  const hist = macd.map(function (v, i) { return v - sg[i]; });
  const a = atr(h, l, c);

  const c1h = [];
  let lastKey = null;
  closed.forEach(function (x) {
    const key = Math.floor(x[0] / 3600);
    if (key === lastKey) c1h[c1h.length - 1] = x[4]; else { c1h.push(x[4]); lastKey = key; }
  });
  if (c1h.length < 210) return null;
  const h50 = ema(c1h, 50), h200 = ema(c1h, 200);

  const n = c.length - 1, m = c1h.length - 1;
  const price = c[n], live = rows[rows.length - 1][4], A = a[n];
  const rec = a.slice(-50);
  const dead = A < (rec.reduce(function (s, v) { return s + v; }, 0) / rec.length) * 0.7;
  const rv = r[n], rr = String(Math.round(rv));

  const buy = [
    ["اتجاه الساعة صاعد", h50[m] > h200[m] && c1h[m] > h50[m]],
    ["15د فوق المتوسطات", price > e50[n] && e20[n] > e50[n]],
    ["MACD إيجابي ويزيد", hist[n] > 0 && hist[n] > hist[n - 1]],
    ["RSI " + rr + " زخم صاعد غير مشبع", rv > 50 && rv < 68]
  ];
  const sell = [
    ["اتجاه الساعة هابط", h50[m] < h200[m] && c1h[m] < h50[m]],
    ["15د تحت المتوسطات", price < e50[n] && e20[n] < e50[n]],
    ["MACD سلبي ويقل", hist[n] < 0 && hist[n] < hist[n - 1]],
    ["RSI " + rr + " زخم هابط غير مشبع", rv > 32 && rv < 50]
  ];
  const sb = buy.filter(function (x) { return x[1]; }).length;
  const ss = sell.filter(function (x) { return x[1]; }).length;

  let side = null, reasons = [];
  if (!dead) {
    if (sb >= MIN_SCORE) { side = "BUY"; reasons = buy.filter(function (x) { return x[1]; }).map(function (x) { return x[0]; }); }
    else if (ss >= MIN_SCORE) { side = "SELL"; reasons = sell.filter(function (x) { return x[1]; }).map(function (x) { return x[0]; }); }
  }
  return { side: side, reasons: reasons, buy: buy, sell: sell, sb: sb, ss: ss,
           live: live, A: A, dead: dead, rsi: rv, trend: h50[m] > h200[m] ? "صاعد" : "هابط" };
}

// ---------------------------------------------------------------
// الرسائل
// ---------------------------------------------------------------
function planText(side, p, risk, tol, head, tracked) {
  const sign = side === "BUY" ? 1 : -1;
  const sl = p - sign * risk, tp = p + sign * risk * RR, be = p + sign * risk * BE_R, chase = p + sign * tol;
  const arrow = side === "BUY" ? "🟢 شراء BUY" : "🔴 بيع SELL";
  return head + "\n" + arrow + "\n\n" +
    "📍 ادخل من: " + f2(p) + " (أو سعر أحسن)\n" +
    "   ما تدخلش لو السعر عدّى " + f2(chase) + " (فات الوقت)\n" +
    "🎯 الهدف: " + f2(tp) + "  (+" + dist(risk * RR) + ")\n" +
    "🛑 الستوب: " + f2(sl) + "  (-" + dist(risk) + ")\n" +
    "🔒 لما السعر يوصل " + f2(be) + " (+" + dist(risk * BE_R) + "): حرّك الستوب لنقطة الدخول\n" +
    (tracked ? "↩️ هبعتلك لو الاتجاه اتعكس عشان تقفل بدري."
             : "⚠️ ده سيناريو مبدئي: مش متابَع ومش داخل في الإحصائيات. لو دخلت، خفّف حجم الصفقة.");
}

function statsLine(s) {
  if (!s.n) return "📈 لسه مفيش صفقات مقفولة.";
  return "📈 الإحصائيات: " + s.n + " صفقة | نسبة النجاح " + (100 * s.w / s.n).toFixed(1) +
         "% | صافي الربح " + s.r.toFixed(2) + "R";
}

function statsReport() {
  const s = getJ("stats", { n: 0, w: 0, r: 0, h: {} });
  let out = statsLine(s) + "\n\n🕒 النتائج بالساعة (توقيت القاهرة):\n";
  const hours = Object.keys(s.h).map(Number).sort(function (a, b) { return a - b; });
  if (!hours.length) return out + "لسه مفيش بيانات كفاية.\n\n" + DISCLAIMER;
  hours.forEach(function (hr) {
    const x = s.h[hr];
    out += String(hr).padStart(2, "0") + ":00 → " + x.n + " صفقة | نجاح " +
           Math.round(100 * x.w / x.n) + "% | " + (x.r >= 0 ? "+" : "") + x.r.toFixed(2) + "R\n";
  });
  if (s.n < 30) out += "\n⚠️ العينة لسه صغيرة (أقل من 30 صفقة)، متعتمدش على الأرقام دي لسه.";
  return out + "\n\n" + DISCLAIMER;
}

function noSignalText(a, source, p) {
  const base = p || a.live;
  const why = a.dead ? "التذبذب ضعيف جدا (سوق ميت)، الأحسن تستنى."
                     : "المؤشرات مش متفقة، الأحسن تستنى بدل ما تدخل بالعافية.";
  let near, lst, score;
  if (a.sb >= a.ss) { near = "شراء"; lst = a.buy; score = a.sb; } else { near = "بيع"; lst = a.sell; score = a.ss; }
  let out = "⏸ مفيش إشارة مؤكدة دلوقتي\n" +
    "السعر: " + f2(a.live) + "  (" + source + ")\n" +
    "اتجاه الساعة: " + a.trend + " | RSI: " + Math.round(a.rsi) + "\n\n" +
    "أقرب سيناريو: " + near + " (" + score + "/4)\n" +
    lst.map(function (x) { return (x[1] ? "✔ " : "✖ ") + x[0]; }).join("\n") + "\n\n" + why;
  if (!a.dead && score >= 3) {
    out += "\n\n" + planText(near === "شراء" ? "BUY" : "SELL", base, a.A * SL_ATR, a.A * ENTRY_TOL_ATR,
                             "🧪 سيناريو مبدئي (" + score + "/4) لو لازم تدخل", false);
  }
  return out + "\n\n" + DISCLAIMER;
}

// ---------------------------------------------------------------
// الحالة والصفقات
// ---------------------------------------------------------------
function loadState() {
  return {
    sigs: getJ("sigs", []),
    stats: getJ("stats", { n: 0, w: 0, r: 0, h: {} }),
    seq: Number(PROPS.getProperty("seq") || 0),
    lastCandle: PROPS.getProperty("lastCandle") || ""
  };
}
function saveState(st) {
  setJ("sigs", st.sigs.slice(-25));
  setJ("stats", st.stats);
  PROPS.setProperty("seq", String(st.seq));
  PROPS.setProperty("lastCandle", st.lastCandle);
}
function openSig(st) {
  let op = null;
  st.sigs.forEach(function (s) { if (!s.res) op = s; });
  return op;
}

function finish(st, s, res, header) {
  s.res = res;
  const hr = Number(Utilities.formatDate(new Date(s.t * 1000), TZ, "H"));
  const S = st.stats;
  S.n += 1; if (s.r > 0) S.w += 1; S.r += s.r;
  if (!S.h[hr]) S.h[hr] = { n: 0, w: 0, r: 0 };
  S.h[hr].n += 1; if (s.r > 0) S.h[hr].w += 1; S.h[hr].r += s.r;
  broadcast(header + "\nتوصية #" + s.id + " (" + s.side + ")\nالنتيجة: " + s.r + "R\n\n" +
            statsLine(S) + "\n\n" + DISCLAIMER);
}

function checkOpen(rows, st) {
  const now = Date.now() / 1000, lastPrice = rows[rows.length - 1][4];
  st.sigs.forEach(function (s) {
    if (s.res) return;
    const sign = s.side === "BUY" ? 1 : -1;
    const risk = Math.abs(s.entry - s.sl), beLevel = s.entry + sign * risk * BE_R;
    let res = null, newlyBe = false;
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i][0], h = rows[i][2], l = rows[i][3];
      if (t <= s.t) continue;
      const slNow = s.be ? s.entry : s.sl;
      let hitSl, hitTp, reachBe;
      if (sign === 1) { hitSl = l <= slNow; hitTp = h >= s.tp; reachBe = h >= beLevel; }
      else { hitSl = h >= slNow; hitTp = l <= s.tp; reachBe = l <= beLevel; }
      if (hitSl) { res = s.be ? "BE" : "LOSS"; break; }
      if (!s.be && reachBe) { s.be = 1; newlyBe = true; }
      if (hitTp) { res = "WIN"; break; }
    }
    if (!res && (now - s.t) > EXPIRE_HOURS * 3600) {
      res = "EXPIRED";
      s.r = Math.round(sign * (lastPrice - s.entry) / risk * 100) / 100;
    } else if (res === "WIN") { s.r = RR; }
    else if (res === "LOSS") { s.r = -1; }
    else if (res === "BE") { s.r = 0; }

    if (res) {
      const head = { WIN: "✅ الهدف اتحقق، اقفل الصفقة", LOSS: "❌ الستوب اتضرب",
                     BE: "🔒 اتقفلت على نقطة الدخول (من غير خسارة)",
                     EXPIRED: "⏱ اتقفلت بالوقت، اقفل الصفقة" }[res];
      finish(st, s, res, head);
    } else if (newlyBe) {
      broadcast("🔒 توصية #" + s.id + ": الربح وصل +" + dist(risk * BE_R) + "\n" +
                "حرّك الستوب دلوقتي لنقطة الدخول: " + f2(s.entry) + "\n(كده الصفقة مش هتخسر)");
    }
  });
}

function closeReversed(op, rows, st) {
  const live = rows[rows.length - 1][4];
  const sign = op.side === "BUY" ? 1 : -1;
  const risk = Math.abs(op.entry - op.sl);
  op.r = Math.round(sign * (live - op.entry) / risk * 100) / 100;
  const pnl = sign * (live - op.entry);
  finish(st, op, "REVERSED",
    "⚠️ اقفل الصفقة #" + op.id + " (" + op.side + ") دلوقتي!\n" +
    "الاتجاه اتعكس والمؤشرات بقت ضدك.\nالسعر الحالي: " + f2(live) + "\n" +
    (pnl >= 0 ? "ربح " : "خسارة ") + dist(Math.abs(pnl)));
}

function createSignal(a, st, source) {
  const live = a.live, risk = a.A * SL_ATR, tol = a.A * ENTRY_TOL_ATR;
  const sign = a.side === "BUY" ? 1 : -1;
  st.seq += 1;
  const sig = { id: st.seq, t: Date.now() / 1000, side: a.side,
    entry: Math.round(live * 100) / 100,
    sl: Math.round((live - sign * risk) * 100) / 100,
    tp: Math.round((live + sign * risk * RR) * 100) / 100,
    tol: Math.round(tol * 100) / 100, be: 0, res: null, r: null };
  st.sigs.push(sig);
  broadcast(planText(a.side, live, risk, tol, "🥇 إشارة ذهب #" + sig.id + " (Demo)", true) +
    "\n\nالأسباب (الـ 4 اتفقوا): " + a.reasons.join(" | ") + "\nالمصدر: " + source +
    "\n\n🎯 عشان المستويات تبقى بالظبط على اكسنس: ابعتلي سعر اكسنس الحالي كرقم (مثلا 3520.40).\n\n" +
    DISCLAIMER);
  return sig;
}

function adjustedText(op, p) {
  return planText(op.side, p, Math.abs(op.entry - op.sl), op.tol || 0,
    "🎯 المستويات على سعر اكسنس " + f2(p) + " (إشارة #" + op.id + ")", true);
}

// ---------------------------------------------------------------
// الرد على رسالة مستخدم
// ---------------------------------------------------------------
function parsePrice(t) {
  const v = parseFloat(String(t).trim().replace(",", "."));
  if (!isNaN(v) && /^[0-9]+([.,][0-9]+)?$/.test(String(t).trim()) && v > 500 && v < 20000) return v;
  return null;
}

function onDemand(chatId, exPrice) {
  const fr = freshRows();
  if (fr.err) { send(chatId, "⏸ " + fr.err); return; }
  const rows = fr.rows;
  const st = loadState();
  checkOpen(rows, st);

  if (exPrice) {
    const diff = exPrice - rows[rows.length - 1][4];
    let note = "ℹ️ سعر المصدر: " + f2(rows[rows.length - 1][4]) + " | سعر اكسنس: " + f2(exPrice) +
               "\nالفرق: " + f2(diff) + "$";
    if (Math.abs(diff) > 15) note += "\n⚠️ الفرق كبير! اعتمد على المستويات المحسوبة على سعر اكسنس بس.";
    send(chatId, note);
  }

  let op = openSig(st);
  if (op) {
    if (exPrice) { send(chatId, adjustedText(op, exPrice)); saveState(st); return; }
    const sign = op.side === "BUY" ? 1 : -1, live = rows[rows.length - 1][4];
    const pnl = sign * (live - op.entry), slNow = op.be ? op.entry : op.sl;
    send(chatId, "📌 صفقة مفتوحة #" + op.id + " (" + op.side + ")\n" +
      "الدخول: " + f2(op.entry) + "\nالستوب الحالي: " + f2(slNow) + (op.be ? " (اتحرك لنقطة الدخول)" : "") + "\n" +
      "الهدف: " + f2(op.tp) + "\nالسعر الحالي: " + f2(live) + "\n\n" +
      (pnl >= 0 ? "📈 ربح " : "📉 خسارة ") + dist(Math.abs(pnl)) + "\n" +
      "باقي للهدف: " + dist(Math.abs(op.tp - live)) + "\nباقي للستوب: " + dist(Math.abs(live - slNow)) +
      "\n\nابعت سعر اكسنس كرقم وأحسبلك المستويات عليه.\n\n" + DISCLAIMER);
    saveState(st);
    return;
  }
  const a = analyze(rows);
  if (!a) { send(chatId, "⏸ بيانات غير كافية للتحليل حاليا."); saveState(st); return; }
  if (a.side) {
    const sig = createSignal(a, st, fr.source);
    if (exPrice) send(chatId, adjustedText(sig, exPrice));
  } else {
    send(chatId, noSignalText(a, fr.source, exPrice));
  }
  saveState(st);
}

function handleMessage(chatId, text) {
  const t = String(text).trim();
  if (t === "/stop") { unsubscribe(chatId); send(chatId, "تم إيقاف التنبيهات التلقائية. ابعت أي رسالة لو عايز ترجّعها."); return; }
  subscribe(chatId);
  if (t === "/start" || t === "/help") { send(chatId, HELP); return; }
  if (t === "2" || t === "/stats") { send(chatId, statsReport()); return; }
  onDemand(chatId, parsePrice(t));
}

// ---------------------------------------------------------------
// نقطة استقبال تليجرام (Webhook)
// ---------------------------------------------------------------
function doGet() { return ContentService.createTextOutput("ok"); }

function doPost(e) {
  try {
    if (!e || !e.parameter || e.parameter.key !== SECRET) return ContentService.createTextOutput("no");
    const u = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    const dk = "u" + u.update_id;
    if (cache.get(dk)) return ContentService.createTextOutput("dup");
    cache.put(dk, "1", 21600);
    const m = u.message;
    if (m && m.text !== undefined && m.chat && m.chat.type === "private") {
      const lock = LockService.getScriptLock();
      if (lock.tryLock(25000)) {
        try { handleMessage(m.chat.id, m.text); } finally { lock.releaseLock(); }
      } else {
        send(m.chat.id, "⏳ مشغول دلوقتي، ابعت تاني بعد ثواني.");
      }
    }
  } catch (err) { console.log("doPost error", err); }
  return ContentService.createTextOutput("ok");
}

// ---------------------------------------------------------------
// الفحص التلقائي (بيشتغل لوحده كل 5 دقايق)
// ---------------------------------------------------------------
function autoCheck() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    const fr = freshRows();
    if (fr.err) { console.log(fr.err); return; }
    const rows = fr.rows;
    const st = loadState();
    checkOpen(rows, st);
    const ts = String(rows[rows.length - 2][0]);
    if (ts !== st.lastCandle) {
      st.lastCandle = ts;
      const a = analyze(rows);
      if (a) {
        const op = openSig(st);
        if (op) { if (a.side && a.side !== op.side) closeReversed(op, rows, st); }
        else if (a.side) createSignal(a, st, fr.source);
      }
    }
    saveState(st);
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------
// إعداد لمرة واحدة (شغّلهم من المحرر مرة واحدة بس)
// ---------------------------------------------------------------
function setupWebhook() {
  const r = tg("setWebhook", { url: WEB_APP_URL + "?key=" + SECRET, drop_pending_updates: true });
  console.log(r ? r.getContentText() : "فشل");
}

function createTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("autoCheck").timeBased().everyMinutes(5).create();
  console.log("تم إنشاء الفحص التلقائي كل 5 دقايق");
}

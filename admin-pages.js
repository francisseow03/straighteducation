// The part of the admin that fills in a camp's own page. The same rules as build.py decide which camps may have one.
window.SEPages = (() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CITY = { "清迈": "Chiang Mai", "曼谷": "Bangkok", "普吉岛": "Phuket", "吉隆坡": "Kuala Lumpur", "槟城": "Penang", "新山": "Johor Bahru", "马来西亚": "Malaysia", "新加坡": "Singapore", "巴厘岛": "Bali", "香港": "Hong Kong", "伦敦": "London", "线上": "Online" };
  const TYPE = { winter: "冬令营", summer: "夏令营", stay: "短期插班", lang: "语言课程" }, CJK = /[\u4e00-\u9fff]/, SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  // key, label, rows (1 = one line), example Chinese, example English, hint
  const TEXT = [
    ["name", "名称", 1, "清迈森林营地冬令营", "Chiang Mai Forest Camp", "不用写年份和城市"],
    ["price", "价格", 1, "19,790 泰铢起 / 周", "From THB 19,790 per week", "写平时的价格，不写早鸟价"],
    ["lead", "一句话介绍", 1, "四天学英语，第五天出门玩。", "Four days of English, then a day out.", ""],
    ["hours", "时间", 1, "日营，9:00–15:00", "Day camp, 9:00–15:00", ""],
    ["suits", "适合谁", 4, "喜欢动物的孩子\n第一次离开家的孩子", "Children who love animals\nA first time away", "一行一条"],
    ["schedule", "每日安排", 8, "# 一天怎么过\n时间 | 活动\n9:00 | 英语课\n12:00 | 午餐", "# The day\nTime | Activity\n9:00 | English\n12:00 | Lunch", "表格标题前面加 #，格子之间用 | 隔开，第一行是表头"],
    ["fees", "费用明细", 3, "一周 | 19,790 泰铢\n两周 | 35,000 泰铢", "One week | THB 19,790\nTwo weeks | THB 35,000", "项目 | 金额。留空就只显示上面的价格"],
    ["inc", "费用包含", 4, "午餐和点心\n保险", "Lunch and snacks\nInsurance", "一行一条"],
    ["exc", "费用不包含", 4, "机票\n住宿", "Flights\nAccommodation", "一行一条"],
    ["refund", "退款规则", 3, "开营前 30 天取消，退一半。", "50% back if you cancel 30 days ahead.", "一行一条，照营地的书面规定写"],
    ["area", "地址（区域）", 1, "清迈，湄林", "Mae Rim, Chiang Mai", ""],
    ["faq", "家长常问", 7, "要自己带午餐吗？\n不用，营费里包含午餐。\n\n有校车吗？\n有，要另外付费。", "Do we bring lunch?\nNo, it is included.\n\nIs there a bus?\nYes, for an extra fee.", "第一行问题，下一行回答，中间空一行"],
  ];
  let web = null, cur = null, all = [], P = null, up, say, auto = false, local = null;
  const text = (c, l, k) => ((c.page || {})[l] || {})[k] || "";
  const slugOf = (s) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/\b20\d\d\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/, "");
  const nm = (c, l) => (text(c, l, "name") || (l === "zh" ? c.title : (c.en || {}).title) || "").split(/\s*·\s*/)[0].trim();
  const pr = (c, l) => (text(c, l, "price") || (l === "zh" ? c.price : (c.en || {}).price) || "").trim();
  const isOld = (c, s) => all.some((o) => o.id !== c.id && (o.page || {}).slug === s);

  function missing(c, camps = all) {
    const p = c.page || {}, m = [];
    if (!nm(c, "zh")) m.push("中文名称"); if (!nm(c, "en") || CJK.test(nm(c, "en"))) m.push("英文名称");
    if (!SLUG.test(p.slug || "") || /20\d\d/.test(p.slug)) m.push("网页地址"); else if (camps.some((o) => o.id !== c.id && (o.page || {}).slug === p.slug)) m.push("网页地址（和别的营重复）");
    if (!p.city || !(CITY[p.city] || p.city_en)) m.push("城市");
    return m;
  }
  // not needed for a page: the page says "contact us" there
  function asks(c) {
    const p = c.page || {}, m = [], no = p.age_min === undefined || p.age_min === null || p.age_min === "", a = [text(c, "zh", "age") || c.ages || "", text(c, "en", "age") || (c.en || {}).ages || ""];
    if (!c.start_date && p.type !== "stay") m.push("日期");
    if (no && (a[0].includes("请问") || !(a[0] && a[1]))) m.push("年龄");
    if (!/\d/.test(pr(c, "zh")) || !/\d/.test(pr(c, "en")) || CJK.test(pr(c, "en"))) m.push("价格");
    return m;
  }
  const askText = (m) => m.length ? `${m.join("、")}还没填，网页上会写「联系我们了解更多」` : "";

  // ---------- what is on the website now ----------
  async function site() {
    web = null;
    for (const b of window.SE_SITE_BASES || ["", "/new"]) {
      try { const r = await fetch(`${b}/a/status.json?${Date.now()}`, { cache: "no-store" }); if (r.ok) { web = await r.json(); break; } } catch {}
    }
  }
  const time = (s) => new Date(s).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const later = (a, b) => a && (!b || new Date(a) > new Date(b));
  function asked(t) { local = t; try { localStorage.setItem("se_asked", t); } catch {} }
  function bar(camps) {
    all = camps; try { local = local || localStorage.getItem("se_asked"); } catch {}
    const last = later(local, web && web.asked) ? local : web && web.asked, wait = later(local, web && web.asked), n = camps.filter((c) => later(c.updated_at, last)).length;
    const ready = camps.filter((c) => c.published && !missing(c, camps).length).length, no = camps.filter((c) => c.published).length - ready;
    $("#pubHead").textContent = wait ? "网站正在更新" : n ? `有 ${n} 个营期改过，还没发布` : web ? "网站是最新的" : "还没有发布过";
    $("#pubText").textContent = wait ? `${time(local)} 送出，通常 30 分钟内完成。` : `${ready} 个营期可以有自己的网页` + (no ? `，${no} 个还缺资料，先不会有网页。` : "。") + (web && web.asked ? ` 上次发布 ${time(web.asked)}。` : "");
    $("#pubBtn").disabled = !n && !!last;
  }
  function line(c, camps) {
    const m = missing(c, camps), url = web && web.pages[c.id];
    const k = askText(asks(c)), t = k ? `<div class="pg">${esc(k)}</div>` : "";
    return m.length ? `<div class="pg no">没有网页，还缺：${esc(m.join("、"))}</div>` : url ? `<div class="pg"><a href="${esc(web.base + url)}" target="_blank">看网页</a>　<a href="${esc(web.base + "/en" + url)}" target="_blank">看英文网页</a></div>${t}` : `<div class="pg">发布后就有网页</div>${t}`;
  }

  // ---------- the form ----------
  const pic = (k) => (/^https:/.test(k) ? k : `${web ? web.base : ""}/a/img/${k}-640.webp`);
  const box = (id, label, extra = "", hint = "") => `<div class="field"><label for="${id}">${label}</label>${extra}${hint ? `<span class="hint">${esc(hint)}</span>` : ""}</div>`;
  function open(camp, camps, upload, toast) {
    all = camps; cur = camp; up = upload; say = toast; P = structuredClone(camp.page || {}); P.zh ||= {}; P.en ||= {}; P.photos ||= []; auto = !P.slug;
    if (!camp.id) { P.checked = new Date().toISOString().slice(0, 7); P.type = "winter"; }
    const known = !P.city || CITY[P.city], opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${k}"${k === v ? " selected" : ""}>${n}</option>`).join("");
    const pair = ([k, l, rows, a, b, h]) => ["zh", "en"].map((g) => { const id = `p-${g}-${k}`, ph = esc(g === "zh" ? a : b), v = esc(P[g][k] || (k === "name" ? nm(camp, g) : k === "price" ? pr(camp, g) : "")); return box(id, g === "zh" ? l : `${l}（英文）`, rows === 1 ? `<input class="input" id="${id}" data-g="${g}" data-k="${k}" value="${v}" placeholder="${ph}">` : `<textarea class="textarea" id="${id}" rows="${rows}" data-g="${g}" data-k="${k}" placeholder="${ph}">${v}</textarea>`, g === "zh" ? h : ""); }).join("");
    $("#pf").innerHTML = TEXT.slice(0, 2).map(pair).join("") +
      box("pType", "类型", `<select class="select" id="pType">${opt(TYPE, P.type || "winter")}</select>`) +
      box("pCity", "城市", `<select class="select" id="pCity"><option value="">请选择</option>${opt(Object.fromEntries(Object.keys(CITY).map((k) => [k, k])), P.city)}<option value="+"${known ? "" : " selected"}>其他城市</option></select>`) +
      `<div class="full two" id="pOther"${known ? " hidden" : ""}>${box("pCityZh", "城市（中文）", `<input class="input" id="pCityZh" value="${known ? "" : esc(P.city)}">`)}${box("pCityEn", "城市（英文）", `<input class="input" id="pCityEn" value="${esc(P.city_en || "")}">`)}</div>` +
      box("pMin", "最小年龄", `<input class="input" id="pMin" type="number" min="0" max="99" step="0.5" value="${P.age_min ?? ""}">`) + box("pMax", "最大年龄", `<input class="input" id="pMax" type="number" min="0" max="99" step="0.5" value="${P.age_max ?? ""}">`, "没有上限就留空") +
      `<div class="field full"><label for="pSlug">网页地址</label><input class="input" id="pSlug" value="${esc(P.slug || "")}" placeholder="chiang-mai-forest-camp"><span class="hint">straighteducation.com/camps/<b id="pSlugV">${esc(P.slug || "")}</b>/　只用小写英文、数字和横线，不写年份。改了以后，旧地址会自动转到新地址。</span></div>
      <h3>照片</h3><div class="full two"><div><div class="crop" id="pCrop"></div><span class="hint">点照片上最重要的地方，手机上会以那里为中心。横的照片、宽 2000 像素以上最好看。</span><span class="hint" id="pSz" role="status"></span></div><div style="display:grid;gap:8px;align-content:start;justify-items:start"><label class="sm file-btn" style="display:inline-flex;align-items:center">上传主照片<input type="file" accept="image/*" id="pUp"></label><button type="button" class="sm danger" id="pUpX">移除</button></div></div>
      <div class="full"><div id="pPh"></div><label class="sm file-btn" id="pAdd" style="display:inline-flex;align-items:center;width:max-content">加内页照片，最多 4 张<input type="file" accept="image/*" id="pUp3" multiple></label></div>
      <h3>内容，没有的可以留空</h3>` + TEXT.slice(2).map(pair).join("") +
      box("pAddr", "学校完整地址（英文）", `<input class="input" id="pAddr" value="${esc(P.address || "")}">`) + box("pChk", "资料核对月份", `<input class="input" id="pChk" type="month" value="${esc(P.checked || "")}">`) + `<h3>日期和显示</h3>`;
    cover(); photos(); live();
  }
  function cover() { $("#pCrop").innerHTML = P.photo ? `<img src="${esc(pic(P.photo))}" alt="" style="object-position:${esc(P.focus || "50% 50%")}">` : ""; $("#pUpX").hidden = !P.photo; size(); }
  function size() { // tells the editor what will happen to a small photo (upscale.py does it when the pages are made)
    const o = $("#pSz"), i = $("#pCrop img"); if (!o) return; o.textContent = "";
    if (!i || !/^https:/.test(P.photo)) return;
    const show = () => { const w = i.naturalWidth, h = i.naturalHeight; if (!w || (w >= 1740 && h >= 1300)) return; o.textContent = w < 600 || h < 280 ? `这张照片只有 ${w}×${h}，太小了，放大也不会清楚，最好换一张。` : `这张照片是 ${w}×${h}，有点小，发布时会自动变清晰，人脸保持原样。`; };
    i.complete ? show() : (i.onload = show);
  }
  function photos() {
    $("#pPh").innerHTML = P.photos.map((q, i) => `<div class="ph3"><img src="${esc(pic(q.src))}" alt="">${box(`pc${i}z`, "说明", `<input class="input" id="pc${i}z" data-i="${i}" data-l="zh" value="${esc(q.zh)}">`)}${box(`pc${i}e`, "说明（英文）", `<input class="input" id="pc${i}e" data-i="${i}" data-l="en" value="${esc(q.en)}">`)}<button type="button" class="sm danger" data-px="${i}">移除</button></div>`).join("");
    $("#pAdd").hidden = P.photos.length > 3;
  }
  function read() {
    $$("#pf [data-k]").forEach((e) => { const v = e.value.trim(); v ? (P[e.dataset.g][e.dataset.k] = v) : delete P[e.dataset.g][e.dataset.k]; });
    $$("#pf [data-i]").forEach((e) => (P.photos[+e.dataset.i][e.dataset.l] = e.value.trim()));
    const c = $("#pCity").value; P.city = c === "+" ? $("#pCityZh").value.trim() : c; if (c === "+") P.city_en = $("#pCityEn").value.trim(); else delete P.city_en;
    P.type = $("#pType").value; for (const [k, i] of [["age_min", "#pMin"], ["age_max", "#pMax"]]) P[k] = $(i).value === "" ? null : +$(i).value;
    P.slug = $("#pSlug").value.trim(); P.address = $("#pAddr").value.trim(); P.checked = $("#pChk").value; return P;
  }
  function live() {
    if (auto) { let s = slugOf($("#p-en-name").value); if (s && isOld(cur, s)) { const c = $("#pCity").value, e = slugOf(CITY[c] || $("#pCityEn").value || ""); if (e && !s.includes(e)) s = `${s}-${e}`; } $("#pSlug").value = s; }
    read(); $("#pSlugV").textContent = P.slug;
    const m = missing({ ...cur, title: "", price: "", en: {}, page: P, start_date: $("#fStart").value }), w = [], n = $("#need");
    const k = askText(asks({ ...cur, title: "", price: "", ages: "", en: {}, page: P, start_date: $("#fStart").value })); if (k) w.push(k);
    if (!P.photo) w.push("没有照片，会用纯色封面");
    if (P.age_max !== null && P.age_min !== null && P.age_max < P.age_min) m.push("最大年龄比最小年龄小");
    const gap = TEXT.filter(([k]) => !P.zh[k] !== !P.en[k]).map((q) => q[1]); if (gap.length) w.push(`只填了一种语言：${gap.join("、")}`);
    if (P.type !== "stay" && !$("#fEnd").value) w.push("没有结束日期，营期结束后不会自动变成「已结束」");
    n.classList.toggle("no", !!m.length); n.innerHTML = `<b>${m.length ? `还缺：${esc(m.join("、"))}` : "可以有自己的网页"}</b>${w.length ? `<div>${w.map(esc).join("<br>")}</div>` : ""}`;
  }
  function save(camp) {
    read(); const was = (cur.page || {}).slug, o = { zh: P.zh, en: P.en };
    if (was && was !== P.slug) P.old_slugs = [...new Set([...(P.old_slugs || []), was])]; P.old_slugs = (P.old_slugs || []).filter((s) => s !== P.slug); if (!P.old_slugs.length) delete P.old_slugs;
    camp.page = P; const age = (z) => (P.age_min === null ? "" : P.age_max === null ? (z ? `${P.age_min} 岁以上` : `Ages ${P.age_min} and up`) : z ? `${P.age_min}–${P.age_max} 岁` : `Ages ${P.age_min}–${P.age_max}`), city = CITY[P.city] || P.city_en || "";
    const fill = (t, k, v) => { if (!(t[k] || "").trim() && v) t[k] = v; }, one = (s) => (s || "").split("\n").join("、");
    fill(camp, "title", o.zh.name && `${o.zh.name}${P.city ? ` · ${P.city}` : ""}`); fill(camp, "title_en", o.en.name); fill(camp, "location", P.city); fill(camp, "ages", age(1)); fill(camp, "price", o.zh.price); fill(camp, "includes", one(o.zh.inc)); fill(camp, "excludes", one(o.zh.exc)); fill(camp, "summary", o.zh.lead); fill(camp, "format", o.zh.hours);
    fill(camp.en, "title", o.en.name && `${o.en.name}${city ? ` · ${city}` : ""}`); fill(camp.en, "location", city); fill(camp.en, "ages", age(0)); fill(camp.en, "price", o.en.price); fill(camp.en, "includes", (o.en.inc || "").split("\n").join(", ")); fill(camp.en, "excludes", (o.en.exc || "").split("\n").join(", ")); fill(camp.en, "summary", o.en.lead); fill(camp.en, "format", o.en.hours);
    if (!camp.image_url && /^https:/.test(P.photo || "")) camp.image_url = P.photo;
  }
  const f = $("#campForm");
  f.addEventListener("input", (e) => { if (e.target.id === "pSlug") auto = !e.target.value; if (P) live(); });
  f.addEventListener("change", async (e) => {
    const t = e.target; if (!P) return;
    if (t.id === "pCity") $("#pOther").hidden = t.value !== "+";
    if (t.id === "pSlug") t.value = slugOf(t.value);
    if (t.id === "pUp" && t.files[0]) { say("上传中…"); try { P.photo = await up(t.files[0], 2400); P.focus = "50% 50%"; cover(); } catch (x) { say(x.message); } t.value = ""; }
    if (t.id === "pUp3") { read(); for (const q of [...t.files].slice(0, 4 - P.photos.length)) { say("上传中…"); try { P.photos.push({ src: await up(q, 2000), zh: "", en: "" }); } catch (x) { say(x.message); } } t.value = ""; photos(); }
    live();
  });
  f.addEventListener("click", (e) => {
    const b = e.target.closest("[data-px]"), c = e.target.closest("#pCrop");
    if (b) { read(); P.photos.splice(+b.dataset.px, 1); photos(); live(); }
    if (e.target.id === "pUpX") { delete P.photo; cover(); live(); }
    if (c && P.photo) { const r = c.getBoundingClientRect(), n = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100); P.focus = `${n((e.clientX - r.left) / r.width)}% ${n((e.clientY - r.top) / r.height)}%`; cover(); }
  });
  const thumb = (c) => ((c.page || {}).photo ? pic(c.page.photo) : c.image_url);
  return { thumb, site, bar, line, open, save, asked, missing };
})();

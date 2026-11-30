(() => {
  const API = window.SE_API;
  const I = window.SE_I18N || { en: {}, ui: { zh: {}, en: {} } };
  const $ = (s, r = document) => r.querySelector(s);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) document.documentElement.classList.add("no-motion");
  $("#yr").textContent = new Date().getFullYear();

  // ---------- language: Chinese for Chinese browsers, English for everyone else; the button overrides ----------
  let lang = window.__lang === "en" ? "en" : "zh";
  const isEn = () => lang === "en";
  const U = () => I.ui[lang];
  // text of a camp in the current language (falls back to Chinese if no English was entered)
  const cl = (c, k) => (isEn() && c.en && c.en[k] ? c.en[k] : c[k]);
  const clHl = (c) => (isEn() && c.en && Array.isArray(c.en.highlights) && c.en.highlights.length ? c.en.highlights : c.highlights || []);

  const clGal = (c) => (isEn() && c.en && Array.isArray(c.en.gallery) && c.en.gallery.length ? c.en.gallery : c.gallery || []);

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  const TONE = { open: "gold", soon: "jade", full: "clay", past: "ink" };

  const fmtDate = (d) => (d ? d.replaceAll("-", ".") : "");
  function fmtRange(a, b) {
    if (!a && !b) return "";
    if (!b || a === b) return fmtDate(a || b);
    const [ay, am] = a.split("-"), [by, bm] = b.split("-");
    return ay === by ? `${fmtDate(a)} — ${am === bm ? b.slice(8) : b.slice(5).replace("-", ".")}` : `${fmtDate(a)} — ${fmtDate(b)}`;
  }
  function isPast(c) {
    if (c.status === "past") return true;
    const end = c.end_date || c.start_date;
    return end ? new Date(end + "T23:59:59") < new Date() : false;
  }
  const statusOf = (c) => {
    const k = isPast(c) ? "past" : TONE[c.status] ? c.status : "open";
    return [U().status[k], TONE[k]];
  };

  // "Name · place" titles: the part after the last " · " is shown in gold on its own line
  function splitTitle(t) {
    const i = String(t).lastIndexOf(" · ");
    return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [t, ""];
  }
  // trailing "信息来源… / Source…" paragraph becomes a small source note
  function splitSummary(s) {
    const parts = String(s || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const src = parts.length && /^(信息来源|来源|source)/i.test(parts[parts.length - 1]) ? parts.pop() : "";
    return [parts.join("\n"), src];
  }
  // ---------- camp detail (dialog): fixed header and action bar, one scrolling column ----------
  function detail(c) {
    const T = U();
    const [label, tone] = statusOf(c);
    const [summary, src] = splitSummary(cl(c, "summary"));
    const [name, loc] = splitTitle(cl(c, "title"));
    const longAges = String(cl(c, "ages") || "").length > (isEn() ? 22 : 14) || !cl(c, "ages") ? "wide" : "";
    const facts = [[T.date, whenText(c), longAges], [T.ages, cl(c, "ages"), longAges], [T.place, cl(c, "location"), "wide"], [T.fee, cl(c, "price"), "wide fee"], [T.format, cl(c, "format"), "wide"]].filter((r) => r[1]);
    const kv = [[T.included, cl(c, "includes")], [T.excluded, cl(c, "excludes")], [T.service, cl(c, "service_fee")]].filter((r) => r[1]);
    const hl = clHl(c).filter(Boolean);
    // the poster set, as on Instagram; the English page uses the English posters when there are any
    const pics = clGal(c).filter(safeUrl);
    return `
      <header class="dlg-head">
        <p class="dlg-status"><span class="chip ${tone}">${label}</span></p>
        <h2 id="dlgTitle">${esc(name)}</h2>
        ${loc ? `<p class="dlg-loc">${esc(loc)}</p>` : ""}
        <button class="dlg-close" type="button" data-dlg-close aria-label="${T.close}">×</button>
      </header>
      <div class="dlg-scroll" tabindex="-1" autofocus>
        <dl class="facts">${facts.map(([k, v, cls]) => `<div${cls ? ` class="${cls}"` : ""}><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        ${summary ? `<p class="summary">${esc(summary).replace(/\n/g, "<br>")}</p>` : ""}
        ${hl.length ? `<section><h3>${T.details}</h3><ul class="points">${hl.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></section>` : ""}
        ${kv.length ? `<dl class="kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
        ${pics.length ? `<section><h3>${T.posters} <small>${pics.length}</small></h3><div class="gallery">${pics.map((u, k) => `<button type="button" data-pic="${k}"><img src="${esc(u)}" alt="${esc(name)} ${k + 1}" loading="lazy"></button>`).join("")}</div></section>` : ""}
        ${src ? `<p class="src">${esc(src)}</p>` : ""}
      </div>
      ${isPast(c) ? "" : `<footer class="dlg-foot"><button class="btn" type="button" data-copy-wechat${wechat ? "" : " hidden"}>${T.copyAsk}</button></footer>`}
      <div class="viewer" id="viewer" hidden>
        <button type="button" class="v-close" data-v-close aria-label="${T.close}">×</button>
        <img id="vImg" alt="">
        <div class="v-bar"><button type="button" data-v="-1" aria-label="${T.prevPic}">←</button><span id="vCount"></span><button type="button" data-v="1" aria-label="${T.nextPic}">→</button></div>
      </div>`;
  }

  // city = first known place name found in the (Chinese) location text
  const CITIES = ["清迈", "普吉岛", "曼谷", "吉隆坡", "新山", "槟城", "怡保", "新加坡", "香港", "巴厘岛", "巴淡岛"];
  const cityOf = (c) => CITIES.find((k) => (c.location || "").includes(k) || (c.title || "").includes(k)) || "";
  const cityLabel = (k) => (k && U().cities[k]) || k;
  // dates as shown in the list and the dialog
  function whenText(c) {
    const T = U();
    if (!c.start_date && !c.end_date) return T.flex;
    const r = fmtRange(c.start_date, c.end_date);
    return c.start_date && !c.end_date ? T.from(r) : r;
  }
  // one short line for the list; the full fee text is in the dialog
  const shortPrice = (p) => {
    const full = String(p || "").split(/[（(]/)[0].trim();
    const first = full.split(/[；;]| · /)[0].trim();
    return /泰铢|THB|RM|USD|HK\$|S\$|¥/.test(first) ? first : full;
  };
  const shortAges = (a) => String(a || "").split(/[（(；;]| · /)[0].trim();
  function row(c) {
    const [label, tone] = statusOf(c);
    const [name] = splitTitle(cl(c, "title"));
    const sub = [cityLabel(cityOf(c)) || cl(c, "location"), shortAges(cl(c, "ages"))].filter(Boolean).join(" · ");
    return `<button class="crow${isPast(c) ? " past" : ""}" data-id="${esc(c.id)}" data-city="${esc(cityOf(c))}">
      <span class="t">${esc(name)}<small>${esc(sub)}</small></span>
      <span class="when">${esc(whenText(c))}</span>
      <span class="pr">${esc(shortPrice(cl(c, "price")))}</span>
      <span class="chip ${tone}">${label}</span>
      <span class="go" aria-hidden="true">→</span></button>`;
  }

  let camps = [], city = "", page = 0, settings = null, loaded = false;
  const PER_PAGE = 7;
  function drawList() {
    const list = $("#campList");
    if (!list) return;
    const ordered = [...camps.filter((c) => !isPast(c)), ...camps.filter(isPast)];
    const shown = ordered.filter((c) => !city || cityOf(c) === city);
    const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    const T = U();
    list.innerHTML = shown.length ? shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map(row).join("") : `<p class="muted" style="padding:24px 0">${T.none}</p>`;
    const pager = $("#campPager");
    if (!pager) return;
    pager.hidden = pages < 2;
    pager.innerHTML = pages < 2 ? "" : `<button class="pg-btn" data-page="${page - 1}" aria-label="${T.prev}"${page === 0 ? " disabled" : ""}>←</button>`
      + Array.from({ length: pages }, (_, i) => `<button class="pg-num${i === page ? " on" : ""}" data-page="${i}"${i === page ? ' aria-current="page"' : ""}>${i + 1}</button>`).join("")
      + `<span class="pg-count">${page + 1} / ${pages}</span>`
      + `<button class="pg-btn" data-page="${page + 1}" aria-label="${T.next}"${page === pages - 1 ? " disabled" : ""}>→</button>`;
  }
  function renderCamps() {
    const T = U();
    const upcoming = camps.filter((c) => !isPast(c));
    const root = $("#campRoot");
    if (!loaded) {
      if (!root.querySelector("[data-static]")) root.innerHTML = `<p class="muted">${T.loading}</p>`;
    } else if (!camps.length) {
      root.innerHTML = `<div class="reveal"><h3 class="h2" style="margin-bottom:12px">${T.emptyH}</h3><p class="lede" style="margin-bottom:28px">${T.emptyP}</p><button class="btn" data-copy-wechat>${T.copyWx}</button></div>`;
    } else {
      const cities = CITIES.filter((k) => camps.some((c) => cityOf(c) === k));
      root.innerHTML = `
        ${cities.length > 1 ? `<div class="filters" role="group" aria-label="${T.filterAria}"><button class="chip${city ? "" : " on"}" data-city="">${T.all} ${camps.length}</button>${cities.map((k) => `<button class="chip${city === k ? " on" : ""}" data-city="${k}">${cityLabel(k)}</button>`).join("")}</div>` : ""}
        <div class="clist" id="campList"></div>
        <nav class="pager" id="campPager" aria-label="${T.pageAria}" hidden></nav>
        <p class="clist-note">${T.note}</p>`;
      drawList();
    }
    observe(root);

    // hero bar + book page = summary of what is open
    const c = upcoming[0];
    if (loaded && c) {
      const cs = CITIES.filter((k) => upcoming.some((x) => cityOf(x) === k)).map(cityLabel);
      for (const id of ["#hStatus", "#hStatus2"]) { $(id).textContent = statusOf(c)[0]; $(id).className = "chip " + statusOf(c)[1]; }
      const since = c.start_date ? T.since(fmtDate(c.start_date)) : "";
      $("#hNextTitle").textContent = T.barTitle(upcoming.length);
      $("#hNextMeta").textContent = [T.cs(cs), since].filter(Boolean).join(" · ");
      $("#bkTitle").textContent = T.bkTitle;
      $("#bkMeta").textContent = T.bkMeta(upcoming.length, T.csBook(cs), since);
    } else if (loaded) {
      $("#hStatus").textContent = $("#hStatus2").textContent = T.preparing;
      $("#hNextTitle").textContent = $("#bkTitle").textContent = T.prepTitle;
      $("#hNextMeta").textContent = $("#bkMeta").textContent = T.prepMeta;
    }
  }

  // ---------- contact ----------
  let wechat = ($("#wxId").textContent || "").trim(); // static fallback until data arrives
  const WA = { show: "+60 11-4390 4896", num: "601143904896" }; // WhatsApp Business
  const ICON = { whatsapp: "i-wa", rednote: "i-rednote", instagram: "i-ig", facebook: "i-fb", email: "i-mail" };
  function handleOf(kind, v) {
    if (!/^https?:\/\//i.test(v)) return v;
    try {
      const u = new URL(v);
      if (kind === "facebook" && u.searchParams.get("id")) return "Straight Education";
      const seg = u.pathname.split("/").filter(Boolean);
      return seg.length ? (kind === "instagram" ? "@" : "") + decodeURIComponent(seg[seg.length - 1]) : u.hostname;
    } catch { return v; }
  }
  function renderContact(s) {
    const T = U();
    settings = s;
    wechat = s.wechat || "";
    $("#wxId").textContent = wechat || "—";
    const qr = $("#wxQr");
    if (safeUrl(s.wechat_qr)) { qr.src = s.wechat_qr; qr.hidden = false; } else qr.hidden = true;
    document.querySelectorAll("[data-copy-wechat]").forEach((b) => (b.hidden = !wechat));

    const rnUrl = safeUrl(s.rednote_url) || (s.rednote_id ? "https://www.xiaohongshu.com/search_result?keyword=" + encodeURIComponent(s.rednote_id) : "");
    const items = [
      ["rednote", T.rednote, s.rednote_id, rnUrl, T.follow],
      ["whatsapp", "WhatsApp", WA.show, "https://wa.me/" + WA.num, T.chat],
      ["email", T.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email || "") ? s.email : "", "mailto:" + (s.email || ""), T.sendMail],
      ["instagram", "Instagram", s.instagram, safeUrl(s.instagram) || "https://www.instagram.com/" + encodeURIComponent(String(s.instagram || "").replace(/^@/, "")) + "/", T.open],
      ["facebook", "Facebook", s.facebook, safeUrl(s.facebook) || "https://www.facebook.com/" + encodeURIComponent(String(s.facebook || "").replace(/^@/, "")), T.open],
    ].filter((x) => x[2]);
    $("#others").innerHTML = items.map(([k, name, v, url, go]) =>
      `<a href="${esc(url)}"${k === "email" ? "" : ' target="_blank" rel="noopener"'}><svg aria-hidden="true"><use href="#${ICON[k]}"/></svg><span class="p">${name}</span><span class="h">${esc(k === "rednote" ? v : handleOf(k, v))}</span><span class="go">${go}</span></a>`).join("");

    if (s.rednote_id) $("#footRn").textContent = T.footRn + s.rednote_id;
    const dockRn = $("#dockRn");
    dockRn.href = rnUrl || "#contact";
    dockRn.hidden = !rnUrl;
  }

  // ---------- applying the language to the static page ----------
  const metaDesc = document.querySelector('meta[name="description"]');
  function applyStatic() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      if (el.dataset.zh === undefined) el.dataset.zh = el.innerHTML; // remember the Chinese original
      const k = el.dataset.i18n;
      el.innerHTML = isEn() && k in I.en ? I.en[k] : el.dataset.zh;
    });
    const T = U();
    document.documentElement.lang = isEn() ? "en" : "zh-CN";
    document.title = T.title;
    if (metaDesc) metaDesc.setAttribute("content", T.desc);
    const dark = $(".brand .on-dark"), light = $(".brand .on-light");
    if (dark) dark.src = isEn() ? "/assets/logo-en-dark.png" : "/assets/logo-cn-dark.png";
    if (light) light.src = isEn() ? "/assets/logo-en-light.png" : "/assets/logo-cn-light.png";
    $(".brand").setAttribute("aria-label", T.logoAlt);
    const cover = $(".front img");
    if (cover) cover.alt = T.logoAlt;
    const btn = $("#langBtn");
    btn.textContent = T.switchTo;
    btn.setAttribute("aria-label", T.switchAria);
    document.documentElement.classList.remove("pre-en");
  }
  function setLang(l, remember) {
    lang = l === "en" ? "en" : "zh";
    if (remember) { try { localStorage.setItem("se_lang", lang); } catch {} }
    if ($("#campDlg").open) $("#campDlg").close();
    applyStatic();
    renderCamps();
    if (settings) renderContact(settings);
  }
  // English has its own URL (/en/) so search engines can index both languages
  const onEnPage = window.__static === "en";
  $("#langBtn").addEventListener("click", () => {
    const to = isEn() ? "zh" : "en";
    if (to === "en" && !onEnPage) { try { localStorage.setItem("se_lang", "en"); } catch {} location.href = "/en/"; }
    else if (to === "zh" && onEnPage) { try { localStorage.setItem("se_lang", "zh"); } catch {} location.href = "/?lang=zh"; }
    else setLang(to, true);
  });
  try { const q = new URLSearchParams(location.search).get("lang"); if (q === "en" || q === "zh") { try { localStorage.setItem("se_lang", q); } catch {} } } catch {}
  applyStatic();

  // ---------- data: live API, then built-in snapshot if the API is slow/blocked ----------
  function apply(d) {
    camps = d.camps || [];
    loaded = true;
    renderCamps();
    renderContact(d.settings || {});
  }
  renderCamps();
  // No browser-side copy of old data: paint the shipped snapshot right away (same site, fast),
  // then replace it with live data as soon as the API answers. Never show a stale remembered list.
  try { localStorage.removeItem("se_cache"); } catch {}
  let live = false, painted = false;
  const withTimeout = (url, ms) => {
    const ctl = "AbortController" in window ? new AbortController() : null;
    const t = setTimeout(() => ctl && ctl.abort(), ms);
    return fetch(url, ctl ? { signal: ctl.signal, cache: "no-store" } : { cache: "no-store" }).then((r) => { clearTimeout(t); if (!r.ok) throw new Error(r.status); return r.json(); });
  };
  withTimeout("/data.json?t=" + Math.floor(Date.now() / 60000), 8000)
    .then((d) => { if (!live) { apply(d); painted = true; } })
    .catch(() => {});
  withTimeout(API, 10000)
    .then((d) => { if (d.error) throw d.error; live = true; painted = true; apply(d); })
    .catch(() => setTimeout(() => { if (!painted) apply({ camps: [], settings: {} }); }, 1500));

  // ---------- copy WeChat ID (works in WeChat/RedNote in-app browsers too) ----------
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    return legacyCopy(text);
  }
  function legacyCopy(text) {
    return new Promise((res, rej) => {
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:-100px;opacity:0";
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand && document.execCommand("copy");
      ta.remove(); ok ? res() : rej();
    });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy-wechat]");
    if (b) {
      if (!wechat) return;
      const html = b.innerHTML;
      copyText(wechat).then(() => {
        b.classList.add("copied");
        b.innerHTML = `${U().copied}${esc(wechat)}`;
        setTimeout(() => { b.classList.remove("copied"); b.innerHTML = html; }, 2200);
      }, () => prompt(U().prompt, wechat));
      return;
    }
    const f = e.target.closest(".filters [data-city]");
    if (f) {
      city = f.dataset.city;
      page = 0;
      document.querySelectorAll(".filters .chip").forEach((x) => x.classList.toggle("on", x === f));
      drawList();
      return;
    }
    const pg = e.target.closest("#campPager [data-page]");
    if (pg && !pg.disabled) {
      page = +pg.dataset.page;
      drawList();
      const top = $("#campList").getBoundingClientRect().top + scrollY - 120;
      if (top < scrollY) scrollTo({ top, behavior: "smooth" });
      return;
    }
    const r = e.target.closest(".crow");
    if (r) {
      const c = camps.find((x) => String(x.id) === r.dataset.id);
      if (c) openCamp(c);
    }
  });

  // ---------- camp dialog + poster viewer ----------
  const dlg = $("#campDlg");
  let pics = [], pic = 0, depth = 0; // depth = history entries we added (dialog, viewer) so the phone's Back button closes them
  function openCamp(c) {
    pics = clGal(c).filter(safeUrl);
    $("#dlgBody").innerHTML = detail(c);
    document.documentElement.classList.add("dlg-open");
    dlg.showModal();
    $(".dlg-scroll", dlg).scrollTop = 0;
    history.pushState({ se: "camp" }, "");
    depth = 1;
  }
  const viewerOpen = () => { const v = $("#viewer"); return !!v && !v.hidden; };
  function showPic(i) {
    pic = (i + pics.length) % pics.length;
    $("#vImg").src = pics[pic];
    $("#vImg").alt = `${$("#dlgTitle").textContent} ${pic + 1}`;
    $("#vCount").textContent = `${pic + 1} / ${pics.length}`;
  }
  function openViewer(i) {
    showPic(i);
    $("#viewer").hidden = false;
    $("#viewer .v-close").focus();
    history.pushState({ se: "viewer" }, "");
    depth = 2;
  }
  // close one layer: go back in history, and popstate does the closing
  const back = () => { if (depth) history.back(); else if (dlg.open) dlg.close(); };
  addEventListener("popstate", () => {
    if (viewerOpen()) { $("#viewer").hidden = true; depth = 1; const b = dlg.querySelector(`[data-pic="${pic}"]`); if (b) { b.scrollIntoView({ block: "nearest" }); b.focus({ preventScroll: true }); } return; }
    depth = 0;
    if (dlg.open) dlg.close();
  });
  dlg.addEventListener("close", () => {
    document.documentElement.classList.remove("dlg-open");
    if (depth) { const n = depth; depth = 0; history.go(-n); } // closed some other way (e.g. Esc twice)
  });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); back(); });
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-dlg-close]")) return back();
    const p = e.target.closest("[data-pic]");
    if (p) return openViewer(+p.dataset.pic);
    if (e.target.closest("[data-v-close]") || e.target.id === "viewer") return back();
    const v = e.target.closest("[data-v]");
    if (v) showPic(pic + +v.dataset.v);
  });
  dlg.addEventListener("keydown", (e) => {
    if (!viewerOpen()) return;
    if (e.key === "ArrowLeft") showPic(pic - 1);
    if (e.key === "ArrowRight") showPic(pic + 1);
  });
  let touchX = null;
  dlg.addEventListener("touchstart", (e) => { touchX = viewerOpen() && e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  dlg.addEventListener("touchend", (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 50) showPic(pic + (dx < 0 ? 1 : -1));
  }, { passive: true });

  // ---------- nav ----------
  const nav = $("#nav"), menuBtn = $("#menuBtn");
  const setMenu = (open) => { nav.classList.toggle("open", open); menuBtn.setAttribute("aria-expanded", open); };
  menuBtn.onclick = () => setMenu(!nav.classList.contains("open"));
  $("#navLinks").addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

  // ---------- scroll reveal (information only; nothing loops) ----------
  const io = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
  }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }) : null;
  function observe(root = document) {
    root.querySelectorAll(".reveal, .split").forEach((el) => {
      if (el.id === "hTitle") return;
      if (reduce || !io) el.classList.add("in"); else io.observe(el);
    });
  }
  observe();

  const hero = $("#hero"), bar = $("#progress"), dock = $("#dock"), contact = $("#contact");
  const bookScroll = $("#bookScroll"), stage = $("#stage");
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  let bookP = 0;
  // scroll position -> how far the cover has opened (0 closed, 1 open)
  function updateBook() {
    const r = bookScroll.getBoundingClientRect();
    const total = r.height - innerHeight;
    const p = reduce || total <= 0 ? 1 : clamp01(-r.top / total);
    bookP = p;
    const open = smooth((p - 0.08) / 0.5);
    const st = stage.style;
    st.setProperty("--o0", open.toFixed(4));
    st.setProperty("--g", smooth((p - 0.05) / 0.55).toFixed(3));
    st.setProperty("--hint", (1 - smooth(p / 0.12)).toFixed(3));
    stage.classList.toggle("idle", p < 0.02 && !reduce);
    stage.classList.toggle("lit", open > 0.35 && !reduce);
    stage.classList.toggle("flipped", open > 0.5);
  }
  const steps = $("#steps"), stepLine = steps.querySelector(".steps-line i"), stepEls = [...steps.querySelectorAll(".step")];
  const sections = ["camp", "about", "process", "contact"].map((id) => document.getElementById(id));
  const links = [...document.querySelectorAll(".nav-links a")];
  let lastY = scrollY, ticking = false;
  function onScroll() {
    const y = scrollY, vh = innerHeight, max = document.documentElement.scrollHeight - vh;
    nav.classList.toggle("solid", y > hero.offsetHeight - 72);
    nav.classList.toggle("scrolled", y > 8);
    if (!nav.classList.contains("open")) nav.classList.toggle("hide", y > lastY + 4 && y > vh * 0.9);
    if (y < lastY - 2) nav.classList.remove("hide");
    lastY = y;
    bar.style.setProperty("--p", max > 0 ? y / max : 0);
    updateBook();
    dock.classList.toggle("show", bookP > 0.85 && y > 60 && contact.getBoundingClientRect().top > vh * 0.6);

    const sr = steps.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (vh * 0.75 - sr.top) / (sr.height + vh * 0.2)));
    stepLine.style.setProperty("--p", reduce ? 1 : p);
    stepEls.forEach((el, i) => el.classList.toggle("lit", reduce || p >= (i + 0.2) / stepEls.length));

    let cur = -1;
    sections.forEach((s, i) => { if (s.getBoundingClientRect().top < vh * 0.4) cur = i; });
    links.forEach((a, i) => { a.classList.toggle("active", i === cur); if (i === cur) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    ticking = false;
  }
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();

  requestAnimationFrame(() => setTimeout(() => hero.classList.add("ready"), 60));
})();

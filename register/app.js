// Parent registration page: choose camp → fill form → submit.
(function () {
  const C = window.SE_REG;
  const { esc } = window.SEForm;
  const $ = (s) => document.querySelector(s);
  let camps = [];
  let current = null; // { camp, form, ctl }

  function show(id) {
    for (const s of ["pick", "fill", "done"]) $("#" + s).hidden = s !== id;
    window.scrollTo(0, 0);
  }

  async function fetchJSON(url, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  async function loadCamps() {
    let data;
    try { data = await fetchJSON(C.campsApi, 7000); }
    catch { data = await fetchJSON(C.campsFallback + "?v=" + (Date.now() >> 22), 15000); }
    const today = window.SEForm.todayStr();
    const ended = (c) => (c.end_date || c.start_date || "9999") < today;
    const list = (data.camps || []).filter((c) => c.published !== false && c.status !== "closed" && c.status !== "full" && !ended(c));
    list.sort((a, b) => (a.start_date || "9999").localeCompare(b.start_date || "9999") || (a.sort || 0) - (b.sort || 0));
    return list;
  }

  function fmtDate(d) {
    if (!d) return "";
    const [y, m, day] = d.split("-");
    return `${y}.${Number(m)}.${Number(day)}`;
  }
  function campMeta(c) {
    const when = c.start_date ? fmtDate(c.start_date) + (c.end_date ? "–" + fmtDate(c.end_date) : "") : "日期待定 Dates TBC";
    return [c.location, when, c.ages].filter(Boolean).join(" · ");
  }

  function renderCamps() {
    const q = $("#q").value.trim().toLowerCase();
    const list = camps.filter((c) => !q || [c.title, c.title_en, c.location].join(" ").toLowerCase().includes(q));
    $("#camps").innerHTML = list.length ? list.map((c) => `
      <li><a class="camp" href="?camp=${encodeURIComponent(c.id)}" data-id="${esc(c.id)}">
        <span class="camp-t">${esc(c.title)}</span>
        ${c.title_en ? `<span class="camp-en">${esc(c.title_en)}</span>` : ""}
        <span class="camp-m">${esc(campMeta(c))}</span>
        <span class="go" aria-hidden="true">填写 ›</span></a></li>`).join("")
      : `<li class="muted">没有找到营地 No camps found</li>`;
  }

  const draftKey = (campId) => "se_reg_draft_" + campId;
  let saveTimer = null;
  function saveDraft() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!current) return;
      const vals = current.ctl.getValues();
      const payload = { at: Date.now(), values: vals, agree: $("#agree").checked };
      try { localStorage.setItem(draftKey(current.camp.id), JSON.stringify(payload)); }
      catch {
        // storage full: keep text, drop photos
        for (const f of current.form.fields) if (f.type === "image") payload.values[f.key] = "";
        try { localStorage.setItem(draftKey(current.camp.id), JSON.stringify(payload)); } catch { /* ignore */ }
      }
      const t = new Date();
      $("#saved").textContent = `已自动保存 Saved ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    }, 700);
  }
  function readDraft(campId) {
    try { return JSON.parse(localStorage.getItem(draftKey(campId)) || "null"); } catch { return null; }
  }

  async function openCamp(id, push) {
    const camp = camps.find((c) => c.id === id);
    if (!camp) { show("pick"); return; }
    if (push) history.pushState({ camp: id }, "", "?camp=" + encodeURIComponent(id));
    $("#campTitle").textContent = camp.title;
    $("#campMeta").textContent = campMeta(camp);
    $("#form").innerHTML = `<p class="muted">正在加载表格… Loading form…</p>`;
    $("#submitErr").textContent = "";
    show("fill");
    const formId = C.campForms[id] || C.defaultForm;
    let form;
    try { form = await window.SEForm.loadForm(formId); }
    catch { $("#form").innerHTML = `<p class="err">表格加载失败，请刷新 / Form failed to load, please refresh</p>`; return; }

    const draft = readDraft(id);
    const values = {};
    for (const f of form.fields) {
      if (f.default) values[f.key] = f.default;
      if (f.prefill === "camp_title") values[f.key] = camp.title;
      if (f.prefill === "camp_start" && camp.start_date) values[f.key] = camp.start_date;
      if (f.prefill === "today") values[f.key] = window.SEForm.todayStr();
    }
    if (draft && draft.values) {
      for (const [k, v] of Object.entries(draft.values)) if (v) values[k] = v;
      $("#agree").checked = !!draft.agree;
      $("#saved").textContent = "已恢复上次填写的内容 Restored your saved answers";
    } else {
      $("#agree").checked = false;
      $("#saved").textContent = "";
    }
    // the signing date is always today
    for (const f of form.fields) if (f.prefill === "today") values[f.key] = window.SEForm.todayStr();

    const ctl = window.SEForm.render($("#form"), form, values, { onChange: saveDraft });
    current = { camp, form, ctl };
  }

  function post(body, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", C.api);
      x.setRequestHeader("Content-Type", "application/json");
      x.timeout = 180000;
      x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => {
        let j = null;
        try { j = JSON.parse(x.responseText); } catch { /* ignore */ }
        if (x.status >= 200 && x.status < 300 && j && j.ok) resolve(j);
        else reject(new Error((j && j.error && j.error.message) || "HTTP " + x.status));
      };
      x.onerror = () => reject(new Error("network"));
      x.ontimeout = () => reject(new Error("timeout"));
      x.send(JSON.stringify(body));
    });
  }

  async function submit() {
    if (!current) return;
    const btn = $("#submit");
    $("#submitErr").textContent = "";
    const { ok, first, values } = current.ctl.validate();
    const agree = $("#agree").checked;
    $("#agreeErr").textContent = agree ? "" : "请勾选确认 / Please tick to confirm";
    if (!ok) {
      first.scrollIntoView({ behavior: "smooth", block: "center" });
      $("#submitErr").textContent = "还有未填写或不正确的项目（红色标出）/ Some answers are missing or wrong (marked in red)";
      return;
    }
    if (!agree) { $("#agree").closest(".card").scrollIntoView({ behavior: "smooth", block: "center" }); return; }

    const data = {}, files = {};
    for (const f of current.form.fields) {
      const v = values[f.key];
      if (f.type === "image" || f.type === "signature") {
        if (v) {
          const m = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(v);
          if (m) files[f.key] = { type: m[1], data: m[2] };
        }
      } else data[f.key] = v;
    }
    btn.disabled = true;
    btn.textContent = "正在提交… Submitting…";
    const bar = $("#progress");
    bar.hidden = false;
    bar.firstElementChild.style.width = "3%";
    try {
      const res = await post({
        op: "submit", form_id: current.form.id, camp_id: current.camp.id, camp_title: current.camp.title, data, files,
      }, (p) => { bar.firstElementChild.style.width = Math.max(3, Math.round(p * 95)) + "%"; });
      bar.firstElementChild.style.width = "100%";
      try { localStorage.removeItem(draftKey(current.camp.id)); } catch { /* ignore */ }
      $("#ref").textContent = res.ref;
      show("done");
    } catch (e) {
      const m = String(e.message || "");
      $("#submitErr").textContent = (m === "network" || m === "timeout")
        ? "网络不稳定，提交没有成功。您填写的内容已保存，请稍后再点“提交”。/ The network failed. Your answers are saved — please tap Submit again."
        : "提交没有成功：" + m + " / Submit failed. Please try again or contact your adviser.";
    } finally {
      btn.disabled = false;
      btn.textContent = "提交报名 Submit";
      setTimeout(() => { bar.hidden = true; }, 600);
    }
  }

  function route() {
    const id = new URLSearchParams(location.search).get("camp");
    if (id && camps.some((c) => c.id === id)) openCamp(id, false);
    else { current = null; show("pick"); }
  }

  async function init() {
    $("#q").addEventListener("input", renderCamps);
    $("#camps").addEventListener("click", (e) => {
      const a = e.target.closest("a.camp");
      if (!a) return;
      e.preventDefault();
      openCamp(a.dataset.id, true);
    });
    $("#changeCamp").addEventListener("click", () => { history.pushState({}, "", location.pathname); current = null; show("pick"); });
    $("#another").addEventListener("click", () => { history.pushState({}, "", location.pathname); current = null; show("pick"); });
    $("#submit").addEventListener("click", submit);
    $("#agree").addEventListener("change", () => { $("#agreeErr").textContent = ""; saveDraft(); });
    window.addEventListener("popstate", route);
    show("pick");
    try { camps = await loadCamps(); }
    catch { $("#camps").innerHTML = `<li class="err">营地列表加载失败，请刷新页面 / Couldn't load camps, please refresh</li>`; return; }
    renderCamps();
    route();
  }
  init();
})();

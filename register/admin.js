// Staff page: review registrations, approve, export Word / PDF, QR codes.
(function () {
  const C = window.SE_REG;
  const { esc, showValue } = window.SEForm;
  const $ = (s) => document.querySelector(s);
  const PIN_KEY = "se_reg_pin";
  let pin = sessionStorage.getItem(PIN_KEY) || "";
  let rows = [];
  let filter = "pending";
  let cur = null; // { row, urls, form }
  const forms = {};
  const STATUS = { pending: "待审核 Pending", approved: "已通过 Approved", rejected: "未通过 Rejected" };

  async function api(op, body = {}) {
    const r = await fetch(C.api, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-pin": pin },
      body: JSON.stringify({ op, ...body }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const e = new Error((j.error && j.error.message) || "HTTP " + r.status);
      e.code = j.error && j.error.code;
      throw e;
    }
    return j;
  }
  async function getForm(id) {
    if (!forms[id]) forms[id] = await window.SEForm.loadForm(id);
    return forms[id];
  }

  function view(id) {
    for (const s of ["login", "list", "detail", "qr"]) $("#" + s).hidden = s !== id;
    $("#tabs").hidden = id === "login";
    for (const b of document.querySelectorAll("#tabs [data-tab]")) b.classList.toggle("on", b.dataset.tab === (id === "detail" ? "list" : id));
    window.scrollTo(0, 0);
  }
  function fmtTime(iso) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function authFail(e) {
    if (e.code === "bad_pin" || e.code === "no_pin") {
      sessionStorage.removeItem(PIN_KEY); pin = ""; view("login");
      $("#loginErr").textContent = e.message;
      return true;
    }
    return false;
  }

  // ---------- list ----------
  async function loadList() {
    $("#rows").innerHTML = `<tr><td colspan="5" class="muted">正在加载… Loading…</td></tr>`;
    try { rows = (await api("list")).rows; }
    catch (e) { if (!authFail(e)) $("#rows").innerHTML = `<tr><td colspan="5" class="err">${esc(e.message)}</td></tr>`; return; }
    renderList();
  }
  function renderList() {
    const q = $("#aq").value.trim().toLowerCase();
    for (const s of ["pending", "approved", "rejected"]) $("#n" + s[0].toUpperCase() + s.slice(1)).textContent = rows.filter((r) => r.status === s).length;
    const list = rows.filter((r) => (filter === "all" || r.status === filter) &&
      (!q || [r.ref, r.name_zh, r.name_en, r.camp_title, r.phone].join(" ").toLowerCase().includes(q)));
    $("#rows").innerHTML = list.length ? list.map((r) => `
      <tr data-id="${esc(r.id)}">
        <td>${esc(fmtTime(r.created_at))}</td>
        <td><strong>${esc(r.name_zh || "—")}</strong><span class="sub">${esc(r.name_en)}</span></td>
        <td>${esc(r.camp_title)}</td>
        <td class="mono">${esc(r.ref)}</td>
        <td><span class="chip ${esc(r.status)}">${STATUS[r.status] || esc(r.status)}</span></td>
      </tr>`).join("") : `<tr><td colspan="5" class="muted">暂无 Nothing here</td></tr>`;
  }

  // ---------- detail ----------
  async function openDetail(id) {
    view("detail");
    $("#answers").innerHTML = `<p class="muted">正在加载… Loading…</p>`;
    $("#editWrap").hidden = true;
    $("#actMsg").textContent = "";
    try {
      const { row, urls } = await api("get", { id });
      const form = await getForm(row.form_id);
      cur = { row, urls, form };
      renderDetail();
    } catch (e) { if (!authFail(e)) $("#answers").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  function renderDetail() {
    const { row, urls, form } = cur;
    const d = row.data || {};
    $("#dRef").textContent = `${row.ref} · ${fmtTime(row.created_at)}`;
    $("#dName").textContent = [d.name_zh, d.name_en].filter(Boolean).join(" · ") || "—";
    $("#dCamp").textContent = row.camp_title;
    $("#dStatus").className = "chip " + row.status;
    $("#dStatus").textContent = STATUS[row.status];
    $("#note").value = row.staff_note || "";
    let n = 0;
    $("#answers").innerHTML = form.sections.map((s) => `
      <section class="card ans"><h2>${esc(s.zh)} <small>${esc(s.en)}</small></h2><dl>
      ${s.fields.map((f) => {
        if (!f.sameNo) n++;
        let v;
        if (f.type === "image" || f.type === "signature") {
          v = urls[f.key] ? `<a href="${esc(urls[f.key])}" target="_blank" rel="noopener"><img class="${f.type === "signature" ? "sig" : ""}" src="${esc(urls[f.key])}" alt="${esc(f.zh)}"></a>` : "—";
        } else v = esc(showValue(f, d[f.key]));
        return `<dt>${n}. ${esc(f.zh)}<br><small>${esc(f.en)}</small></dt><dd>${v}</dd>`;
      }).join("")}</dl></section>`).join("");
  }

  async function setStatus(status) {
    try {
      const { row } = await api("update", { id: cur.row.id, status });
      cur.row = { ...cur.row, ...row };
      const r = rows.find((x) => x.id === row.id); if (r) r.status = row.status;
      renderDetail();
      $("#actMsg").textContent = "已更新 Updated: " + STATUS[status];
    } catch (e) { if (!authFail(e)) $("#actMsg").textContent = e.message; }
  }

  function fileBase() {
    const d = cur.row.data || {};
    const name = (d.name_zh || d.name_en || "学生").replace(/[\\/:*?"<>|\s]+/g, "");
    return `${cur.form.file_name || "报名表格"}_${name}_${cur.row.ref}`;
  }
  async function buildDocx() {
    const res = await fetch(cur.form.template + "?v=" + (Date.now() >> 20));
    if (!res.ok) throw new Error("模板未找到 Template not found: " + cur.form.template);
    const images = {};
    for (const f of cur.form.fields) if ((f.type === "image" || f.type === "signature") && cur.urls[f.key]) images[f.key] = cur.urls[f.key];
    return window.SEFill.fillDocx(await res.arrayBuffer(), cur.form, cur.row.data || {}, images);
  }
  function saveBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function downloadWord() {
    $("#actMsg").textContent = "正在生成… Building…";
    try {
      const { blob, missing } = await buildDocx();
      saveBlob(blob, fileBase() + ".docx");
      $("#actMsg").textContent = missing.length ? "已下载，但模板中这些项没有答案 Downloaded; no answer for: " + missing.join(", ") : "已下载 Downloaded";
    } catch (e) { $("#actMsg").textContent = "生成失败 Failed: " + e.message; }
  }
  async function printPdf() {
    $("#actMsg").textContent = "正在生成… Building…";
    try {
      const { blob } = await buildDocx();
      const box = $("#print");
      box.innerHTML = "";
      await window.docx.renderAsync(blob, box, null, { inWrapper: true, ignoreWidth: false, ignoreHeight: false, breakPages: true, experimental: true });
      await Promise.all([...box.querySelectorAll("img")].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
      const oldTitle = document.title;
      document.title = fileBase();
      document.body.classList.add("printing");
      $("#actMsg").textContent = "在打印窗口选择“另存为 PDF” Choose “Save as PDF” in the print window";
      setTimeout(() => {
        window.print();
        document.body.classList.remove("printing");
        document.title = oldTitle;
      }, 300);
    } catch (e) { $("#actMsg").textContent = "生成失败 Failed: " + e.message; }
  }

  let editCtl = null;
  function startEdit() {
    const f2 = { ...cur.form, sections: cur.form.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => f.type !== "image" && f.type !== "signature") })).filter((s) => s.fields.length) };
    f2.fields = f2.sections.flatMap((s) => s.fields);
    editCtl = window.SEForm.render($("#editForm"), f2, cur.row.data || {});
    $("#answers").hidden = true;
    $("#editWrap").hidden = false;
  }
  async function saveEdit() {
    const { ok, first, values } = editCtl.validate();
    if (!ok) { first.scrollIntoView({ block: "center" }); return; }
    try {
      const { row } = await api("update", { id: cur.row.id, data: { ...cur.row.data, ...values } });
      cur.row = { ...cur.row, ...row };
      const r = rows.find((x) => x.id === row.id);
      if (r) { r.name_zh = row.data.name_zh; r.name_en = row.data.name_en; }
      cancelEdit();
      renderDetail();
      $("#actMsg").textContent = "已保存修改 Changes saved";
    } catch (e) { if (!authFail(e)) alert(e.message); }
  }
  function cancelEdit() { $("#editWrap").hidden = true; $("#answers").hidden = false; }

  // ---------- QR ----------
  let qrCamps = [];
  async function loadQrCamps() {
    if (qrCamps.length) return;
    let data;
    try { data = await (await fetch(C.campsApi)).json(); }
    catch { data = await (await fetch(C.campsFallback)).json(); }
    qrCamps = (data.camps || []).filter((c) => c.status !== "closed");
    $("#qrCamp").innerHTML = `<option value="">全部营地 All camps</option>` + qrCamps.map((c) => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join("");
  }
  function qrUrl() {
    const id = $("#qrCamp").value;
    return C.publicUrl + (id ? "?camp=" + encodeURIComponent(id) : "");
  }
  function drawQr() {
    const url = qrUrl();
    const camp = qrCamps.find((c) => c.id === $("#qrCamp").value);
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const cv = $("#qrCanvas"), x = cv.getContext("2d");
    const W = cv.width, n = qr.getModuleCount();
    const quiet = 4, cell = Math.floor((W - 120) / (n + quiet * 2));
    const size = cell * (n + quiet * 2), ox = Math.round((W - size) / 2), oy = 40;
    x.fillStyle = "#FAF1E4"; x.fillRect(0, 0, W, cv.height);
    x.fillStyle = "#fff"; x.fillRect(ox, oy, size, size);
    x.fillStyle = "#2F2B28";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) x.fillRect(ox + (c + quiet) * cell, oy + (r + quiet) * cell, cell, cell);
    x.textAlign = "center";
    x.fillStyle = "#2F2B28";
    x.font = "600 46px 'PingFang SC','Microsoft YaHei',sans-serif";
    x.fillText("微信扫码报名", W / 2, oy + size + 70);
    x.font = "30px 'PingFang SC','Microsoft YaHei',sans-serif";
    x.fillStyle = "#A9741F";
    const title = camp ? camp.title : "达成教育 Straight Education";
    x.fillText(title.length > 26 ? title.slice(0, 25) + "…" : title, W / 2, oy + size + 120);
    $("#qrLink").href = url;
    $("#qrLink").textContent = url;
  }

  // ---------- wiring ----------
  async function init() {
    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      pin = $("#pin").value;
      $("#loginErr").textContent = "";
      try { await api("login"); sessionStorage.setItem(PIN_KEY, pin); view("list"); loadList(); }
      catch (err) { $("#loginErr").textContent = err.message; }
    });
    $("#logout").addEventListener("click", () => { sessionStorage.removeItem(PIN_KEY); pin = ""; view("login"); });
    for (const b of document.querySelectorAll("#tabs [data-tab]")) b.addEventListener("click", async () => {
      if (b.dataset.tab === "qr") { view("qr"); await loadQrCamps(); drawQr(); }
      else { view("list"); renderList(); }
    });
    for (const b of document.querySelectorAll(".filters button")) b.addEventListener("click", () => {
      filter = b.dataset.status;
      for (const x of document.querySelectorAll(".filters button")) x.classList.toggle("on", x === b);
      renderList();
    });
    $("#aq").addEventListener("input", renderList);
    $("#refresh").addEventListener("click", loadList);
    $("#rows").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) openDetail(tr.dataset.id); });
    $("#back").addEventListener("click", () => { view("list"); renderList(); });
    for (const b of document.querySelectorAll("[data-set]")) b.addEventListener("click", () => setStatus(b.dataset.set));
    $("#dlWord").addEventListener("click", downloadWord);
    $("#dlPdf").addEventListener("click", printPdf);
    $("#editBtn").addEventListener("click", startEdit);
    $("#saveEdit").addEventListener("click", saveEdit);
    $("#cancelEdit").addEventListener("click", cancelEdit);
    $("#saveNote").addEventListener("click", async () => {
      try { await api("update", { id: cur.row.id, staff_note: $("#note").value }); cur.row.staff_note = $("#note").value; $("#actMsg").textContent = "备注已保存 Note saved"; }
      catch (e) { if (!authFail(e)) $("#actMsg").textContent = e.message; }
    });
    $("#delBtn").addEventListener("click", async () => {
      const d = cur.row.data || {};
      if (!confirm(`永久删除 ${d.name_zh || ""} (${cur.row.ref}) 的报名和照片？无法恢复。\nPermanently delete this registration and its photos? This cannot be undone.`)) return;
      try {
        await api("delete", { id: cur.row.id });
        rows = rows.filter((r) => r.id !== cur.row.id);
        view("list"); renderList();
      } catch (e) { if (!authFail(e)) alert(e.message); }
    });
    $("#qrCamp").addEventListener("change", drawQr);
    $("#qrDownload").addEventListener("click", () => {
      $("#qrCanvas").toBlob((b) => {
        const camp = qrCamps.find((c) => c.id === $("#qrCamp").value);
        saveBlob(b, `报名二维码_${camp ? camp.title.replace(/[\\/:*?"<>|\s·]+/g, "") : "全部营地"}.png`);
      }, "image/png");
    });
    $("#qrCopy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(qrUrl()); $("#qrCopy").textContent = "已复制 Copied"; }
      catch { prompt("复制链接 Copy link", qrUrl()); }
      setTimeout(() => { $("#qrCopy").textContent = "复制链接 Copy link"; }, 1500);
    });

    if (pin) { view("list"); loadList(); } else view("login");
  }
  init();
})();

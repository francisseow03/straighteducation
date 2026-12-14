// Shared form engine: loads a form definition and renders / validates it.
(function () {
  const YESNO = [
    { value: "yes", zh: "是", en: "Yes", doc: "是" },
    { value: "no", zh: "否", en: "No", doc: "否" },
  ];

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function loadForm(id, base = "") {
    if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error("bad form id");
    const res = await fetch(`${base}forms/${id}.json?v=${Date.now() >> 20}`);
    if (!res.ok) throw new Error("form not found");
    const form = await res.json();
    for (const s of form.sections) for (const f of s.fields) if (f.options === "yesno") f.options = YESNO;
    form.fields = form.sections.flatMap((s) => s.fields);
    return form;
  }

  // Text that goes into the Word document for one field.
  function docValue(field, value) {
    const v = value == null ? "" : String(value).trim();
    if (!v) return "";
    if (field.options) {
      const o = field.options.find((x) => x.value === v);
      return o ? (o.doc ?? o.zh) : v;
    }
    if (field.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v.replace(/-/g, "/");
    return v;
  }

  // Short display text for screens.
  function showValue(field, value) {
    const v = value == null ? "" : String(value).trim();
    if (!v) return "—";
    if (field.options) {
      const o = field.options.find((x) => x.value === v);
      return o ? `${o.zh} ${o.en}` : v;
    }
    if (field.unit) return `${v} ${field.unit}`;
    return v;
  }

  function fieldHTML(f, n, showOpt) {
    const id = `f_${f.key}`;
    const req = f.required ? `<span class="req" aria-hidden="true">*</span>` : showOpt ? `<span class="opt">选填 Optional</span>` : "";
    const label = `<span class="lab-zh">${n}. ${esc(f.zh)}</span>${req}<span class="lab-en">${esc(f.en)}</span>`;
    const hint = f.hint ? `<p class="hint">${esc(f.hint)}</p>` : "";
    const err = `<p class="err" id="${id}_err" role="alert"></p>`;
    let control = "";
    switch (f.type) {
      case "textarea":
        control = `<textarea id="${id}" name="${f.key}" rows="3" maxlength="${f.max || 1000}"></textarea>`;
        break;
      case "radio":
        control = `<div class="choices" role="radiogroup" id="${id}">${f.options.map((o) =>
          `<label class="choice"><input type="radio" name="${f.key}" value="${esc(o.value)}"><span>${esc(o.zh)} <small>${esc(o.en)}</small></span></label>`).join("")}</div>`;
        break;
      case "select":
        control = `<select id="${id}" name="${f.key}"><option value="">请选择 Please choose</option>${f.options.map((o) =>
          `<option value="${esc(o.value)}">${esc(o.zh)} ${esc(o.en)}</option>`).join("")}</select>`;
        break;
      case "number":
        control = `<div class="unit-wrap"><input id="${id}" name="${f.key}" type="number" inputmode="decimal" step="0.1" min="${f.minNum ?? ""}" max="${f.maxNum ?? ""}"><span class="unit">${esc(f.unit || "")}</span></div>`;
        break;
      case "date":
        control = `<input id="${id}" name="${f.key}" type="date" min="${f.min || ""}" ${f.maxDate === "today" ? `max="${todayStr()}"` : ""}>`;
        break;
      case "image":
        control = `<div class="photo" id="${id}" data-key="${f.key}">
          <label class="photo-pick"><input type="file" accept="image/*" data-photo="${f.key}">
          <span class="photo-empty">＋ 上传照片 <small>Upload photo</small></span>
          <img alt="" hidden></label>
          <button type="button" class="link photo-clear" hidden>重新上传 Replace</button></div>`;
        break;
      case "signature":
        control = `<div class="sig" id="${id}" data-key="${f.key}">
          <canvas aria-label="签名区 Signature pad"></canvas>
          <span class="sig-ph">在此签名 Sign here</span>
          <button type="button" class="link sig-clear">清除 Clear</button></div>`;
        break;
      default: {
        const t = f.type === "tel" ? "tel" : f.type === "email" ? "email" : "text";
        const extra = f.type === "tel" ? `inputmode="tel" autocomplete="tel"` : f.type === "email" ? `inputmode="email" autocomplete="email"` : "";
        control = `<input id="${id}" name="${f.key}" type="${t}" maxlength="${f.max || 200}" ${extra} ${f.upper ? `autocapitalize="characters"` : ""}>`;
      }
    }
    const tag = f.type === "radio" ? "fieldset" : "div";
    const head = f.type === "radio" ? `<legend class="lab">${label}</legend>` : `<label class="lab" for="${id}">${label}</label>`;
    return `<${tag} class="field${f.half ? " half" : ""}" data-field="${f.key}">${head}${hint}${control}${err}</${tag}>`;
  }

  // Signature pad on a canvas. Returns {get, set, clear}.
  function signaturePad(box, onChange) {
    const canvas = box.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    let drawing = false, dirty = false, last = null;
    function size() {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const keep = dirty ? canvas.toDataURL() : null;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111";
      if (keep) draw(keep);
    }
    function draw(url) {
      const img = new Image();
      img.onload = () => {
        const r = canvas.getBoundingClientRect();
        ctx.drawImage(img, 0, 0, r.width, r.height);
      };
      img.src = url;
    }
    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault(); drawing = true; last = pos(e);
      canvas.setPointerCapture?.(e.pointerId);
      ctx.beginPath(); ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2); ctx.fillStyle = "#111"; ctx.fill();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      e.preventDefault();
      const p = pos(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p;
      if (!dirty) { dirty = true; box.classList.add("signed"); }
    });
    const end = () => { if (drawing) { drawing = false; onChange && onChange(); } };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("pointerleave", end);
    canvas.style.touchAction = "none";
    box.querySelector(".sig-clear").addEventListener("click", () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height); dirty = false; box.classList.remove("signed"); onChange && onChange();
    });
    requestAnimationFrame(size);
    window.addEventListener("resize", () => size());
    return {
      // Trimmed PNG of the ink, max 900px wide.
      get() {
        if (!dirty) return "";
        const w = canvas.width, h = canvas.height;
        const px = ctx.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (px[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (x1 < 0) return "";
        const pad = 8;
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
        const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
        const scale = Math.min(1, 900 / cw);
        const out = document.createElement("canvas");
        out.width = Math.round(cw * scale); out.height = Math.round(ch * scale);
        out.getContext("2d").drawImage(canvas, x0, y0, cw, ch, 0, 0, out.width, out.height);
        return out.toDataURL("image/png");
      },
      set(url) {
        if (!url) return;
        dirty = true; box.classList.add("signed");
        // draw centred, keeping aspect
        const img = new Image();
        img.onload = () => {
          const r = canvas.getBoundingClientRect();
          const s = Math.min(r.width / img.width, r.height / img.height, 1);
          ctx.drawImage(img, (r.width - img.width * s) / 2, (r.height - img.height * s) / 2, img.width * s, img.height * s);
        };
        img.src = url;
      },
      isEmpty: () => !dirty,
    };
  }

  // Shrink a phone photo to max 1800px JPEG so it uploads fast from China.
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const max = 1800;
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        const x = c.getContext("2d");
        x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
      img.src = url;
    });
  }

  // Render the form into `root`. Returns a controller.
  function render(root, form, values = {}, opts = {}) {
    let n = 0;
    const showOpt = form.fields.some((f) => f.required);
    root.innerHTML = form.sections.map((s, i) => `
      <section class="card sec">
        <h2>${"一二三四五六七八九十"[i] || i + 1}、${esc(s.zh)} <small>${esc(s.en)}</small></h2>
        <div class="grid">${s.fields.map((f) => fieldHTML(f, f.sameNo ? n : ++n, showOpt)).join("")}</div>
      </section>`).join("");

    const changed = () => opts.onChange && opts.onChange();
    const pads = {};
    const photos = {};

    for (const f of form.fields) {
      const wrap = root.querySelector(`[data-field="${f.key}"]`);
      const v = values[f.key];
      if (f.type === "radio") {
        if (v) { const r = wrap.querySelector(`input[value="${CSS.escape(v)}"]`); if (r) r.checked = true; }
      } else if (f.type === "image") {
        const box = wrap.querySelector(".photo");
        const img = box.querySelector("img");
        const setPhoto = (url) => {
          photos[f.key] = url || "";
          img.hidden = !url; if (url) img.src = url; else img.removeAttribute("src");
          box.classList.toggle("has", !!url);
          box.querySelector(".photo-clear").hidden = !url;
        };
        if (v) setPhoto(v);
        box.querySelector("input[type=file]").addEventListener("change", async (e) => {
          const file = e.target.files && e.target.files[0];
          e.target.value = "";
          if (!file) return;
          box.classList.add("busy");
          try { setPhoto(await compressImage(file)); clearErr(f.key); changed(); }
          catch { setErr(f.key, "这张照片无法读取，请换一张 JPG/PNG / This photo can't be read, try another JPG or PNG"); }
          box.classList.remove("busy");
        });
        box.querySelector(".photo-clear").addEventListener("click", () => {
          setPhoto(""); box.querySelector("input[type=file]").click(); changed();
        });
      } else if (f.type === "signature") {
        pads[f.key] = signaturePad(wrap.querySelector(".sig"), () => { clearErr(f.key); changed(); });
        if (v) setTimeout(() => pads[f.key].set(v), 60);
      } else {
        const el = wrap.querySelector("input,textarea,select");
        el.value = v ?? "";
        if (f.upper) el.addEventListener("blur", () => { el.value = el.value.toUpperCase(); });
      }
    }
    root.addEventListener("input", (e) => { const fw = e.target.closest("[data-field]"); if (fw) clearErr(fw.dataset.field); changed(); });
    root.addEventListener("change", (e) => { const fw = e.target.closest("[data-field]"); if (fw) clearErr(fw.dataset.field); changed(); });

    function setErr(key, msg) {
      const w = root.querySelector(`[data-field="${key}"]`);
      w.classList.add("bad");
      w.querySelector(".err").textContent = msg;
    }
    function clearErr(key) {
      const w = root.querySelector(`[data-field="${key}"]`);
      if (!w) return;
      w.classList.remove("bad");
      w.querySelector(".err").textContent = "";
    }

    function getValues() {
      const out = {};
      for (const f of form.fields) {
        const wrap = root.querySelector(`[data-field="${f.key}"]`);
        if (f.type === "radio") out[f.key] = wrap.querySelector("input:checked")?.value || "";
        else if (f.type === "image") out[f.key] = photos[f.key] || "";
        else if (f.type === "signature") out[f.key] = pads[f.key].get();
        else {
          let x = wrap.querySelector("input,textarea,select").value.trim();
          if (f.upper) x = x.toUpperCase();
          out[f.key] = x;
        }
      }
      return out;
    }

    function validate() {
      const vals = getValues();
      let first = null;
      for (const f of form.fields) {
        const v = vals[f.key];
        let msg = "";
        if (f.required && !v) {
          msg = f.type === "image" ? "请上传照片 / Please upload a photo"
            : f.type === "signature" ? "请签名 / Please sign"
            : (f.type === "radio" || f.type === "select") ? "请选择 / Please choose"
            : "请填写 / Required";
        } else if (v && f.pattern && !new RegExp(f.pattern).test(v)) {
          msg = f.patternMsg || "格式不正确 / Wrong format";
        } else if (v && f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) {
          msg = "邮箱格式不正确 / Enter a valid email";
        } else if (v && f.type === "number") {
          const num = Number(v);
          if (!isFinite(num) || (f.minNum != null && num < f.minNum) || (f.maxNum != null && num > f.maxNum)) {
            msg = `请填写 ${f.minNum}–${f.maxNum} ${f.unit || ""} 之间的数字 / Enter a number from ${f.minNum} to ${f.maxNum}`;
          }
        } else if (v && f.type === "date") {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) msg = "日期格式不正确 / Wrong date";
          else if (f.maxDate === "today" && v > todayStr()) msg = "日期不能晚于今天 / Can't be in the future";
          else if (f.min && v < f.min) msg = "日期太早 / Date too early";
        }
        if (msg) { setErr(f.key, msg); if (!first) first = root.querySelector(`[data-field="${f.key}"]`); }
        else clearErr(f.key);
      }
      return { ok: !first, first, values: vals };
    }

    return { getValues, validate };
  }

  window.SEForm = { loadForm, render, docValue, showValue, esc, todayStr, YESNO };
})();

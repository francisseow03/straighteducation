// Parent registration page: fill form (parent types the camp name) → submit.
(function () {
  const C = window.SE_REG;
  const $ = (s) => document.querySelector(s);
  const DRAFT = "se_reg_draft";
  let current = null; // { form, ctl }

  function show(id) {
    for (const s of ["fill", "done"]) $("#" + s).hidden = s !== id;
    window.scrollTo(0, 0);
  }

  let saveTimer = null;
  function saveDraft() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!current) return;
      const vals = current.ctl.getValues();
      const payload = { at: Date.now(), values: vals, agree: $("#agree").checked };
      try { localStorage.setItem(DRAFT, JSON.stringify(payload)); }
      catch {
        // storage full: keep text, drop photos
        for (const f of current.form.fields) if (f.type === "image") payload.values[f.key] = "";
        try { localStorage.setItem(DRAFT, JSON.stringify(payload)); } catch { /* ignore */ }
      }
      const t = new Date();
      $("#saved").textContent = `已自动保存 Saved ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    }, 700);
  }
  function readDraft() {
    try { return JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch { return null; }
  }

  async function openForm() {
    current = null;
    $("#form").innerHTML = `<p class="muted">正在加载表格… Loading form…</p>`;
    $("#submitErr").textContent = "";
    $("#agreeErr").textContent = "";
    show("fill");
    let form;
    try { form = await window.SEForm.loadForm(C.defaultForm); }
    catch { $("#form").innerHTML = `<p class="err">表格加载失败，请刷新 / Form failed to load, please refresh</p>`; return; }

    const draft = readDraft();
    const values = {};
    for (const f of form.fields) if (f.default) values[f.key] = f.default;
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
    current = { form, ctl };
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
        op: "submit", form_id: current.form.id, camp_title: data.course_name, data, files,
      }, (p) => { bar.firstElementChild.style.width = Math.max(3, Math.round(p * 95)) + "%"; });
      bar.firstElementChild.style.width = "100%";
      try { localStorage.removeItem(DRAFT); } catch { /* ignore */ }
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

  function init() {
    $("#another").addEventListener("click", openForm);
    $("#submit").addEventListener("click", submit);
    $("#agree").addEventListener("change", () => { $("#agreeErr").textContent = ""; saveDraft(); });
    openForm();
  }
  init();
})();

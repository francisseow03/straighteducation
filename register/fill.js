// Fill a .docx template that contains {{placeholders}} (needs JSZip).
//   {{key}}               text answer ("/" when empty)
//   {{cb:key=value}}      ☑ when answer === value, else ☐
//   {{img:key:width_cm}}  embedded image (photo / signature)
// Placeholders typed by hand in Word may be split over several runs; they are
// re-joined first, so staff can make new templates in Word directly.
(function () {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const PH = /\{\{\s*([^{}]+?)\s*\}\}/g;
  const EMU_PER_CM = 360000;

  // Join placeholders that Word split across several <w:t> nodes.
  function mergeSplitPlaceholders(p) {
    for (let guard = 0; guard < 50; guard++) {
      const ts = [...p.getElementsByTagNameNS(W, "t")];
      if (!ts.length) return;
      const texts = ts.map((t) => t.textContent);
      const full = texts.join("");
      if (!full.includes("{{")) return;
      const starts = []; let acc = 0;
      for (const s of texts) { starts.push(acc); acc += s.length; }
      const nodeAt = (pos) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= pos) i++; return i; };
      let fixed = false;
      PH.lastIndex = 0;
      let m;
      while ((m = PH.exec(full))) {
        const a = m.index, b = m.index + m[0].length - 1;
        const ia = nodeAt(a), ib = nodeAt(b);
        if (ia === ib) continue;
        const head = texts[ia].slice(0, a - starts[ia]);
        const tail = texts[ib].slice(b - starts[ib] + 1);
        ts[ia].textContent = head + m[0];
        ts[ia].setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
        for (let k = ia + 1; k < ib; k++) ts[k].textContent = "";
        ts[ib].textContent = tail;
        ts[ib].setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
        fixed = true;
        break; // recompute positions
      }
      if (!fixed) return;
    }
  }

  async function imageInfo(src) {
    const res = await fetch(src);
    if (!res.ok) throw new Error("image fetch failed");
    const buf = await res.arrayBuffer();
    const type = res.headers.get("content-type") || (src.startsWith("data:image/png") ? "image/png" : "image/jpeg");
    const blob = new Blob([buf], { type });
    const url = URL.createObjectURL(blob);
    const dims = await new Promise((ok, bad) => {
      const i = new Image();
      i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight });
      i.onerror = () => bad(new Error("image decode failed"));
      i.src = url;
    });
    URL.revokeObjectURL(url);
    return { buf, ext: /png/.test(type) ? "png" : "jpeg", ...dims };
  }

  function drawingXML(rid, id, cx, cy, name) {
    return `<w:drawing xmlns:w="${W}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${name}"/>
<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>
<pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
  }

  /**
   * @param {ArrayBuffer} templateBuf
   * @param {object} form    form definition (SEForm.loadForm)
   * @param {object} data    answers {key: value}
   * @param {object} images  {key: url or dataURL}
   * @returns {Promise<{blob: Blob, missing: string[]}>}
   */
  async function fillDocx(templateBuf, form, data, images) {
    const zip = await JSZip.loadAsync(templateBuf);
    const docPath = "word/document.xml";
    const xml = await zip.file(docPath).async("string");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("template XML error");
    const fieldByKey = Object.fromEntries((form.fields || []).map((f) => [f.key, f]));

    // relationships + content types for images
    const relsPath = "word/_rels/document.xml.rels";
    const rels = new DOMParser().parseFromString(await zip.file(relsPath).async("string"), "application/xml");
    const ctPath = "[Content_Types].xml";
    const ct = new DOMParser().parseFromString(await zip.file(ctPath).async("string"), "application/xml");
    const usedIds = new Set([...rels.documentElement.children].map((r) => r.getAttribute("Id")));
    let ridN = 1, picId = 9000;
    const newRid = () => { while (usedIds.has("rIdReg" + ridN)) ridN++; const id = "rIdReg" + ridN; usedIds.add(id); return id; };
    const ensureDefault = (ext, type) => {
      const has = [...ct.documentElement.children].some((e) => e.localName === "Default" && (e.getAttribute("Extension") || "").toLowerCase() === ext);
      if (!has) {
        const d = ct.createElementNS(ct.documentElement.namespaceURI, "Default");
        d.setAttribute("Extension", ext); d.setAttribute("ContentType", type);
        ct.documentElement.insertBefore(d, ct.documentElement.firstChild);
      }
    };

    const imgCache = {};
    const missing = [];
    async function imageRun(key, widthCm) {
      const src = images[key];
      if (!src) { if (!fieldByKey[key] || fieldByKey[key].required) missing.push(key); return null; }
      if (!imgCache[key]) {
        const info = await imageInfo(src);
        const rid = newRid();
        const target = `media/reg_${key}_${rid}.${info.ext === "png" ? "png" : "jpg"}`;
        zip.file("word/" + target, info.buf);
        ensureDefault(info.ext === "png" ? "png" : "jpg", info.ext === "png" ? "image/png" : "image/jpeg");
        const rel = rels.createElementNS(rels.documentElement.namespaceURI, "Relationship");
        rel.setAttribute("Id", rid);
        rel.setAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image");
        rel.setAttribute("Target", target);
        rels.documentElement.appendChild(rel);
        imgCache[key] = { rid, ...info };
      }
      const c = imgCache[key];
      // width as given, but never taller than 12 cm (portrait photos)
      let cx = Math.round(widthCm * EMU_PER_CM);
      let cy = Math.round(cx * c.h / c.w);
      const maxH = Math.max(12, widthCm * 0.6) * EMU_PER_CM;
      if (cy > maxH) { cx = Math.round(cx * maxH / cy); cy = Math.round(maxH); }
      picId++;
      return new DOMParser().parseFromString(drawingXML(c.rid, picId, cx, cy, `reg_${key}`), "application/xml").documentElement;
    }

    function textFor(spec) {
      if (spec.startsWith("mark:")) {
        // answer word written after the chosen option, e.g. "□ 否（No）否"
        const [k, v] = spec.slice(5).split("=");
        if (!(k in fieldByKey)) missing.push(k);
        return String(data[k] ?? "") === v ? window.SEForm.docValue(fieldByKey[k] || {}, v) : "";
      }
      if (spec.startsWith("cb:")) {
        const [k, v] = spec.slice(3).split("=");
        if (!(k in fieldByKey)) missing.push(k);
        return String(data[k] ?? "") === v ? "☑" : "☐";
      }
      if (!(spec in fieldByKey)) missing.push(spec);
      const f = fieldByKey[spec];
      return f ? window.SEForm.docValue(f, data[spec]) : String(data[spec] ?? "");
    }

    const paras = [...doc.getElementsByTagNameNS(W, "p")];
    for (const p of paras) mergeSplitPlaceholders(p);

    for (const t of [...doc.getElementsByTagNameNS(W, "t")]) {
      const text = t.textContent;
      if (!text.includes("{{")) continue;
      const run = t.parentNode; // <w:r>
      // Build segments: strings, {br}, {img}
      const segs = [];
      let last = 0, m;
      PH.lastIndex = 0;
      while ((m = PH.exec(text))) {
        if (m.index > last) segs.push(text.slice(last, m.index));
        const spec = m[1];
        if (spec.startsWith("img:")) {
          const [, key, w] = spec.split(":");
          segs.push({ img: key, w: parseFloat(w) || 5 });
        } else {
          const lines = textFor(spec).split(/\r?\n/);
          lines.forEach((ln, i) => { if (i) segs.push({ br: true }); segs.push(ln); });
        }
        last = m.index + m[0].length;
      }
      if (last < text.length) segs.push(text.slice(last));

      const rPr = [...run.childNodes].find((n) => n.localName === "rPr");
      const parent = run.parentNode;
      for (const s of segs) {
        const r = doc.createElementNS(W, "w:r");
        if (rPr) r.appendChild(rPr.cloneNode(true));
        if (typeof s === "string") {
          const nt = doc.createElementNS(W, "w:t");
          nt.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
          nt.textContent = s;
          r.appendChild(nt);
        } else if (s.br) {
          r.appendChild(doc.createElementNS(W, "w:br"));
        } else {
          const drawing = await imageRun(s.img, s.w);
          if (drawing) {
            if (r.firstChild && r.firstChild.localName === "rPr") {
              // drop underline under images
              for (const u of [...r.firstChild.childNodes]) if (u.localName === "u") r.firstChild.removeChild(u);
            }
            r.appendChild(doc.importNode(drawing, true));
          } else if (!fieldByKey[s.img] || fieldByKey[s.img].required) {
            const nt = doc.createElementNS(W, "w:t");
            nt.textContent = "（未提供 not provided）";
            r.appendChild(nt);
          } else continue; // optional photo left out: no run at all
        }
        parent.insertBefore(r, run);
      }
      parent.removeChild(run);
    }

    const ser = new XMLSerializer();
    zip.file(docPath, ser.serializeToString(doc));
    zip.file(relsPath, ser.serializeToString(rels));
    zip.file(ctPath, ser.serializeToString(ct));
    const blob = await zip.generateAsync({
      type: "blob",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      compression: "DEFLATE",
    });
    return { blob, missing: [...new Set(missing)] };
  }

  window.SEFill = { fillDocx };
})();

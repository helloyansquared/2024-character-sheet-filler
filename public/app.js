/* Page logic for 2024 Character Sheet Filler. Everything happens in this tab; see core.js. */
(function () {
  "use strict";
  const BLANK_URL = "https://media.dndbeyond.com/compendium-images/free-rules/ph/character-sheet.pdf";
  const ROWS = 30;
  const $ = id => document.getElementById(id);
  const step = (name, detail) => { try { window.Found && Found.step(name, detail); } catch (e) { /* counting never blocks the tool */ } };
  const state = { blank: null, c: null, picked: new Set(), fileName: "" };
  const MAX_BYTES = 30 * 1024 * 1024;   // a D&D Beyond export is a few MB; anything this big is not one

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch])); }
  function setMsg(el, html, kind) { el.innerHTML = html; el.className = "msg" + (kind ? " " + kind : ""); }
  const readFile = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = () => rej(r.error); r.readAsArrayBuffer(f); });

  // ------------------------------------------------------------- files: either drop zone takes either PDF
  // D&D Beyond's file server only allows its own site to fetch the blank sheet, so the visitor downloads
  // it (link in step 1) and adds it here. Each added PDF is sorted by what's inside it.
  async function isBlank(bytes) {
    try {
      const doc = await PDFLib.PDFDocument.load(bytes);
      const have = new Set(doc.getForm().getFields().map(f => f.getName()));
      return Sheet.REQUIRED.every(n => have.has(n)) ? "yes" : "no";
    } catch (e) { return "no"; }
  }
  function blankReady() {
    $("step1").classList.add("done");
    $("blankStatus").innerHTML = "Got the blank 2024 sheet. ✓";
    $("blankFallback").hidden = true;
    step("blank", "ok");
    refresh();
  }
  async function takeFiles(files) {
    files = [...(files || [])].filter(Boolean);
    if (!files.length) return;
    const items = [];
    for (const f of files) {
      if (f.size > MAX_BYTES) { setMsg($("charMsg"), "“" + esc(f.name) + "” is larger than 30 MB, so it was not read. A D&D Beyond character export is usually a few MB.", "bad"); continue; }
      try { items.push({ f, b: await readFile(f) }); } catch (e) { setMsg($("charMsg"), "Couldn't open " + esc(f.name) + ".", "bad"); }
    }
    for (const it of items) it.kind = await isBlank(it.b);
    const blanks = items.filter(it => it.kind === "yes"), chars = items.filter(it => it.kind === "no");
    if (blanks.length) { state.blank = blanks[0].b; blankReady(); }
    if (chars.length) { state.fileName = chars[0].f.name; await takeCharacter(chars[0].b, "ok"); }
    // Two characters or two blanks cannot both be filled; say which one was used instead of silently ignoring the rest.
    if (chars.length > 1 || blanks.length > 1) {
      const m = $("charMsg");
      if (m) m.innerHTML += " Only the first " + (chars.length > 1 ? "character PDF" : "blank sheet") + " was used; drop one file at a time to do another.";
    }
  }

  // ------------------------------------------------------------- step 2: character PDF
  const ERR = {
    "not-pdf": "That file isn't a PDF. Export your character from D&amp;D Beyond with <b>Export to PDF</b>.",
    "encrypted": "This PDF is password-protected, so its fields can't be read. Export it again from D&amp;D Beyond.",
    "no-fields": "This PDF has no form fields. If it's your character, it's probably a printed or “Save as PDF” copy: download it again straight from D&amp;D Beyond's <b>Export to PDF</b>. If it's the blank sheet, it's the older non-fillable one: use the <a href=\"" + BLANK_URL + "\" target=\"_blank\" rel=\"noopener\">fillable sheet from the Free Rules</a>.",
    "not-ddb": "This doesn't look like a character PDF exported from D&amp;D Beyond. Other sheets aren't supported yet.",
    "empty": "The character fields in this PDF are empty. D&amp;D Beyond sometimes exports a blank sheet; try exporting it again.",
    "unreadable": "Couldn't read this PDF's structure. If it came from D&amp;D Beyond's Export to PDF, please <a href=\"mailto:hello@yansquared.com?subject=2024%20sheet%20filler\">send it to us</a> so we can fix it.",
  };
  const WARN = {
    "multiclass": "Multiclass: the Class box shows all your classes and the total level; check the spellcasting boxes on page 2.",
    "pact": "Warlock pact slots haven't been checked against a real export yet. Please check the spell slots.",
    "high-level": "Level 10+ hasn't been checked against a real export yet. Please look over page 2.",
  };
  function dropCharacter() {
    state.c = null; state.picked = new Set();
    $("spellBox").hidden = true; $("spellBox").innerHTML = "";
    $("step2").classList.remove("done"); $("step3").classList.remove("done");
    refresh();
  }
  async function takeCharacter(bytes, label) {
    const msg = $("charMsg");
    dropCharacter();
    let rows;
    try { rows = Sheet.read(bytes); } catch (e) {
      const code = ERR[e.message] ? e.message : "unreadable";
      setMsg(msg, ERR[code], "bad"); step("upload", "fail-" + code); return;
    }
    const code = Sheet.check(rows);
    if (code) { setMsg(msg, ERR[code], "bad"); step("upload", "fail-" + code); return; }
    let c;
    try { c = Sheet.convert(rows); } catch (e) { setMsg(msg, ERR.unreadable, "bad"); step("upload", "fail-convert"); return; }
    state.c = c;
    const sub = c.subclass ? " (" + esc(c.subclass) + ")" : "";
    const warns = c.warnings.map(w => "<li>" + WARN[w] + "</li>").join("");
    setMsg(msg, "<div class=\"card\"><b>" + esc(c.name) + "</b> · " + esc(c.class) + " " + esc(c.level) + sub + " · " + esc(c.species) + " · " + esc(c.background)
      + "<br><span class=\"small\">AC " + esc(c.ac) + " · HP " + esc(c.hpMax) + " · " + c.spells.length + " spells · " + c.weapons.length + " attacks · " + c.equipment.length + " items</span></div>"
      + (warns ? "<ul class=\"warn\">" + warns + "</ul>" : ""), "ok");
    $("step2").classList.add("done");
    step("upload", label);
    buildSpells();
    refresh();
  }

  // ------------------------------------------------------------- step 3: spells
  function buildSpells() {
    const c = state.c, box = $("spellBox");
    state.picked = new Set();
    if (!c.spells.length) {
      box.hidden = true; $("spellHint").textContent = "No spells on this character. Nothing to choose.";
      $("step3").classList.add("done"); return;
    }
    const allFit = c.spells.length <= ROWS;
    c.spells.forEach((s, i) => { if (allFit || s.level === 0 || s.alwaysPrepared) state.picked.add(i); });
    $("spellHint").innerHTML = allFit
      ? "All " + c.spells.length + " spells fit on the sheet, so they're all ticked. Untick any you don't want printed."
      : "Your export lists <b>" + c.spells.length + "</b> spells, probably your whole class list, because D&amp;D Beyond's PDF doesn't say which ones you prepared. Cantrips and always-prepared spells are ticked; <b>tick the spells you have prepared</b>.";
    if (!allFit) step("spells", "pick");
    const groups = {};
    c.spells.forEach((s, i) => (groups[s.level] = groups[s.level] || []).push(i));
    let html = "<div class=\"count\" id=\"spellCount\"></div><div class=\"bar\"><button type=\"button\" class=\"link\" data-all>Tick all</button> · <button type=\"button\" class=\"link\" data-none>Untick all but cantrips &amp; always prepared</button></div>";
    for (const lv of Object.keys(groups).sort((a, b) => a - b)) {
      html += "<fieldset><legend>" + (lv === "0" ? "Cantrips" : "Level " + lv) + (c.slots[lv] ? " <span class=\"small\">(" + c.slots[lv] + " slots)</span>" : "") + "</legend>";
      for (const i of groups[lv]) {
        const s = c.spells[i];
        const tags = [s.C ? "C" : "", s.R ? "R" : "", s.M ? "M" : ""].filter(Boolean).join(" ");
        html += "<label><input type=\"checkbox\" data-i=\"" + i + "\"" + (state.picked.has(i) ? " checked" : "") + "> " + esc(s.name)
          + (tags ? " <span class=\"tag\">" + tags + "</span>" : "") + (s.alwaysPrepared ? " <span class=\"tag gold\">always</span>" : "")
          + " <span class=\"src\">" + esc(s.source.replace(/\s*\(Always Prepared\)/, "")) + "</span></label>";
      }
      html += "</fieldset>";
    }
    box.innerHTML = html; box.hidden = false;
    count();
  }
  function count() {
    const n = state.picked.size, el = $("spellCount");
    if (!el) return;
    el.innerHTML = "<b>" + n + "</b> ticked · " + Math.min(n, ROWS) + " of " + ROWS + " rows on the sheet" + (n > ROWS ? " · <b>" + (n - ROWS) + "</b> on the extra page" : "");
    $("step3").classList.toggle("done", n > 0);
  }
  $("spellBox").addEventListener("change", e => {
    const i = e.target.getAttribute && e.target.getAttribute("data-i"); if (i == null) return;
    if (e.target.checked) state.picked.add(+i); else state.picked.delete(+i);
    count();
  });
  $("spellBox").addEventListener("click", e => {
    if (!e.target.hasAttribute) return;
    const all = e.target.hasAttribute("data-all"), none = e.target.hasAttribute("data-none");
    if (!all && !none) return;
    state.c.spells.forEach((s, i) => { if (all || s.level === 0 || s.alwaysPrepared) state.picked.add(i); else state.picked.delete(i); });
    $("spellBox").querySelectorAll("input[data-i]").forEach(cb => { cb.checked = state.picked.has(+cb.getAttribute("data-i")); });
    count();
  });

  // ------------------------------------------------------------- step 4: make + download
  function refresh() {
    $("goBtn").disabled = !(state.blank && state.c);
    const need = !state.c && !state.blank ? "Add your character PDF (step 1) and the blank 2024 sheet (step 2) first."
      : !state.c ? "Now add your character PDF (step 1)." : !state.blank ? "Almost there: add the blank 2024 sheet (step 2)." : "";
    $("goBtn").title = need; $("goHint").textContent = need; $("goHint").hidden = !need;
  }
  $("goBtn").addEventListener("click", async () => {
    const btn = $("goBtn"), msg = $("doneMsg");
    btn.disabled = true; btn.textContent = "Filling the sheet…";
    try {
      const chosen = state.c.spells.filter((s, i) => state.picked.has(i));
      const out = await Sheet.fill(PDFLib, state.blank, state.c, { spells: chosen });
      const name = (state.c.name || "character").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "character";
      const url = URL.createObjectURL(new Blob([out.bytes], { type: "application/pdf" }));
      const a = document.createElement("a"); a.href = url; a.download = name + "-2024-sheet.pdf";
      document.body.appendChild(a); a.click(); a.remove();
      if (state.url) URL.revokeObjectURL(state.url);
      state.url = url;
      let note = "Done: <b>" + esc(a.download) + "</b> (" + out.pages + " pages). ";
      if (out.pages > 2) note += "Page 3 has what didn't fit: " + esc(out.overflow.join(", ")) + ". ";
      if (out.replaced.length) note += "Some characters (" + esc(out.replaced.join(" ")) + ") aren't in the sheet's font and show as “?”; you can retype them in a PDF app. ";
      note += "<a href=\"" + url + "\" download=\"" + esc(a.download) + "\">Download again</a>";
      setMsg(msg, note, "ok");
      $("step4").classList.add("done");
      step("download", out.pages > 2 ? "extra" : "ok");
      try { window.Found && Found.ask(); } catch (e) { /* optional */ }
    } catch (e) {
      setMsg(msg, "Something went wrong while filling the sheet" + (e && e.message === "bad-blank" ? " (the blank sheet isn't the fillable 2024 version)" : "")
        + ". Please <a href=\"mailto:hello@yansquared.com?subject=2024%20sheet%20filler\">tell us</a>.", "bad");
      step("download", "fail");
    } finally { btn.textContent = "Make my 2024 sheet"; refresh(); }
  });

  // ------------------------------------------------------------- inputs: choose + drag and drop
  function wireDrop(label, input) {
    input.addEventListener("change", () => { takeFiles(input.files); input.value = ""; });
    ["dragenter", "dragover"].forEach(ev => label.addEventListener(ev, e => { e.preventDefault(); label.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => label.addEventListener(ev, e => { e.preventDefault(); label.classList.remove("over"); }));
    label.addEventListener("drop", e => { e.stopPropagation(); takeFiles(e.dataTransfer && e.dataTransfer.files); });
  }
  wireDrop($("blankDrop"), $("blankInput"));
  wireDrop($("charDrop"), $("charInput"));
  // dropping PDFs anywhere on the page works too (and never makes the browser navigate away)
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => { e.preventDefault(); takeFiles(e.dataTransfer && e.dataTransfer.files); });
  $("sampleBtn").addEventListener("click", async () => {
    try {
      const r = await fetch("/sample/rowan-hale-ddb-format.pdf");
      if (!r.ok) throw new Error("sample " + r.status);
      await takeCharacter(new Uint8Array(await r.arrayBuffer()), "sample");
      $("charMsg").insertAdjacentHTML("afterbegin", "<p class=\"small\">Sample: a made-up character, not a real export.</p>");
    } catch (e) { setMsg($("charMsg"), "Couldn't load the sample.", "bad"); }
  });

  refresh();
})();

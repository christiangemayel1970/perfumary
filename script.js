"use strict";

/* Scentory — Perfumery Calculator
 * Storage format is unchanged from Phase 1: localStorage key `formula_<name>`
 * holding { batchSize, concentration, dilutionThreshold, dilutionPercentage,
 * ingredients: [{ name, weight, family, price }] }. Formulas saved by the
 * previous version load as-is.
 */

const STORAGE_PREFIX = "formula_";
const DRAFT_KEY = "scentory_draft_v1";
const SCALE_RESOLUTION = 0.001; // g — smallest amount a 3-decimal bench scale can read

const $ = (id) => document.getElementById(id);

function toNum(value) {
  if (typeof value === "string" && value.trim() === "") return NaN;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : NaN;
}

function el(tag, props, children) {
  const node = document.createElement(tag);
  const p = props || {};
  Object.keys(p).forEach((k) => {
    const v = p[k];
    if (v === null || v === undefined) return;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "value") node.value = v;
    else if (typeof v === "function" && k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  });
  [].concat(children || []).forEach((c) => { if (c) node.appendChild(c); });
  return node;
}

function td(child, cls) { return el("td", { class: cls }, typeof child === "string" ? document.createTextNode(child) : child); }

/* ------------------------------------------------------------------ *
 * Ingredient rows
 * ------------------------------------------------------------------ */

function addIngredient(values) {
  const v = values || {};
  const tbody = document.querySelector("#formulaTable tbody");

  const name = el("input", { type: "text", placeholder: "e.g., Hedione HC", "aria-label": "Ingredient name", "data-field": "name" });
  const weight = el("input", { type: "number", step: "0.001", min: "0", inputmode: "decimal", "aria-label": "Weight in grams", "data-field": "weight" });
  const family = el("input", { type: "text", placeholder: "e.g., Floral", "aria-label": "Scent family", "data-field": "family" });
  const price = el("input", { type: "number", step: "0.01", min: "0", inputmode: "decimal", placeholder: "optional", "aria-label": "Price per gram", "data-field": "price" });

  name.value = v.name != null ? v.name : "";
  weight.value = v.weight != null ? v.weight : "";
  family.value = v.family != null ? v.family : "";
  price.value = v.price != null ? v.price : "";

  const remove = el("button", { type: "button", class: "row-remove", text: "Remove", onclick: function () { removeRow(this); } });

  const row = el("tr", null, [td(name), td(weight), td(family), td(price), td(remove)]);
  [name, weight, family, price].forEach((i) => i.addEventListener("input", saveDraft));
  tbody.appendChild(row);
  saveDraft();
  return row;
}

function removeRow(button) {
  const row = button.closest("tr");
  if (row) row.remove();
  saveDraft();
}

function readRows() {
  const rows = document.querySelectorAll("#formulaTable tbody tr");
  return Array.prototype.map.call(rows, (row, index) => {
    const get = (field) => {
      const input = row.querySelector('[data-field="' + field + '"]');
      return input ? input.value.trim() : "";
    };
    return { index: index + 1, name: get("name"), weightRaw: get("weight"), familyRaw: get("family"), priceRaw: get("price") };
  });
}

function setRows(ingredients) {
  const tbody = document.querySelector("#formulaTable tbody");
  tbody.innerHTML = "";
  (ingredients || []).forEach((ing) => addIngredient(ing));
  if (!tbody.children.length) addIngredient();
}

function tableIsEmpty() {
  return readRows().every((r) => !r.name && !r.weightRaw && !r.familyRaw && !r.priceRaw);
}

/* ------------------------------------------------------------------ *
 * Messages
 * ------------------------------------------------------------------ */

function renderMessages(errors, warnings) {
  const box = $("messages");
  box.innerHTML = "";
  const block = (kind, title, items) => {
    if (!items.length) return;
    const list = el("ul", null, items.map((t) => el("li", { text: t })));
    box.appendChild(el("div", { class: "msg " + kind }, [el("strong", { text: title }), list]));
  };
  block("error", "Cannot calculate yet:", errors);
  block("warn", "Check these:", warnings);
}

/* ------------------------------------------------------------------ *
 * Calculation
 * ------------------------------------------------------------------ */

function calculateFormula() {
  const errors = [];
  const warnings = [];

  const batchSize = toNum($("batchSize").value);
  const concentration = toNum($("concentration").value);
  const dilutionThreshold = toNum($("dilutionThreshold").value);
  const dilutionPercentage = toNum($("dilutionPercentage").value);

  if (!Number.isFinite(batchSize) || batchSize <= 0) errors.push("Batch size must be a number greater than 0.");
  if (!Number.isFinite(concentration) || concentration <= 0 || concentration > 100) errors.push("Concentration must be greater than 0 and no more than 100%.");
  if (!Number.isFinite(dilutionThreshold) || dilutionThreshold < 0) errors.push("Dilution threshold must be 0 or more.");
  if (!Number.isFinite(dilutionPercentage) || dilutionPercentage <= 0 || dilutionPercentage > 100) errors.push("Dilution percentage must be greater than 0 and no more than 100%.");

  const formula = [];
  const seen = Object.create(null);

  readRows().forEach((r) => {
    const blank = !r.name && !r.weightRaw && !r.familyRaw && !r.priceRaw;
    if (blank) return;

    const label = "Row " + r.index + (r.name ? ' ("' + r.name + '")' : "");
    if (!r.name) { warnings.push(label + ": has a weight but no ingredient name — skipped."); return; }

    const weight = toNum(r.weightRaw);
    if (!Number.isFinite(weight)) { warnings.push(label + ": weight is missing or not a number — skipped."); return; }
    if (weight < 0) { warnings.push(label + ": weight is negative — skipped."); return; }
    if (weight === 0) { warnings.push(label + ": weight is 0 — skipped."); return; }

    let price = 0;
    if (r.priceRaw !== "") {
      const p = toNum(r.priceRaw);
      if (!Number.isFinite(p) || p < 0) warnings.push(label + ": price is not a valid number — counted as 0.");
      else price = p;
    }

    const key = r.name.toLowerCase();
    if (seen[key]) warnings.push(label + ': "' + r.name + '" appears more than once — both lines are counted separately.');
    seen[key] = true;

    formula.push({ name: r.name, weight: weight, family: r.familyRaw, price: price });
  });

  if (!formula.length) errors.push("Add at least one ingredient with a name and a weight greater than 0.");

  if (errors.length) {
    renderMessages(errors, warnings);
    $("summary").innerHTML = "";
    $("resultsTableWrap").innerHTML = "";
    $("results").textContent = "";
    return;
  }

  const total = formula.reduce((sum, i) => sum + i.weight, 0);
  const targetWeight = batchSize * (concentration / 100);
  const scaleFactor = targetWeight / total;

  let concentrateWeight = 0;
  let costTotal = 0;
  let dilutedCount = 0;

  const lines = formula.map((ing) => {
    const scaled = ing.weight * scaleFactor;
    const isDiluted = dilutionThreshold > 0 && scaled < dilutionThreshold;
    const dose = isDiluted ? scaled / (dilutionPercentage / 100) : scaled;
    const solvent = dose - scaled;

    concentrateWeight += dose;
    costTotal += ing.price * scaled;
    if (isDiluted) dilutedCount++;

    if (dose < SCALE_RESOLUTION) {
      warnings.push('"' + ing.name + '" needs ' + dose.toFixed(4) + " g — below what a 0.001 g scale can read. Use a weaker dilution or scale the batch up.");
    }

    return {
      name: ing.name,
      family: ing.family,
      parts: ing.weight,
      percent: (ing.weight / total) * 100,
      pure: scaled,
      dose: dose,
      solvent: solvent,
      isDiluted: isDiluted,
      cost: ing.price * scaled,
      hasPrice: ing.price > 0
    };
  });

  const dilutionSolvent = concentrateWeight - targetWeight;
  const carrier = batchSize - concentrateWeight;

  if (dilutionPercentage === 100 && dilutedCount > 0) {
    warnings.push("Dilution percentage is 100%, so dilutions are identical to neat material — no help for trace doses.");
  }
  if (carrier < 0) {
    warnings.push("The solvent carried in by your dilutions (" + dilutionSolvent.toFixed(3) + " g) already exceeds the batch size. Increase the batch, raise the concentration, or use stronger dilutions.");
  }

  renderMessages([], warnings);
  renderSummary({ batchSize, concentration, targetWeight, scaleFactor, total, concentrateWeight, dilutionSolvent, carrier, costTotal, dilutedCount });
  renderResultsTable(lines, costTotal, concentrateWeight, targetWeight);
  $("results").textContent = buildPlainText(lines, {
    batchSize, concentration, targetWeight, scaleFactor, total,
    concentrateWeight, dilutionSolvent, carrier, costTotal, dilutionPercentage
  });
}

function renderSummary(s) {
  const box = $("summary");
  box.innerHTML = "";
  const stat = (k, v, note, cls) =>
    el("div", { class: "stat" + (cls ? " " + cls : "") }, [
      el("div", { class: "k", text: k }),
      el("div", { class: "v", text: v }),
      note ? el("div", { class: "n", text: note }) : null
    ]);

  const stats = [
    stat("Batch", s.batchSize.toFixed(2) + " g", s.concentration + "% concentration"),
    stat("Fragrance concentrate", s.targetWeight.toFixed(3) + " g", "from " + s.total.toFixed(3) + " g of parts"),
    stat("Scale factor", "× " + s.scaleFactor.toFixed(4), null)
  ];

  if (s.dilutionSolvent > 0.0005) {
    stats.push(stat("Weighed out in total", s.concentrateWeight.toFixed(3) + " g", "includes " + s.dilutionSolvent.toFixed(3) + " g dilution solvent"));
  }
  stats.push(stat("Carrier / alcohol to add", (s.carrier >= 0 ? s.carrier.toFixed(3) : "—") + " g", "brings the batch to " + s.batchSize.toFixed(2) + " g", "highlight"));

  if (s.costTotal > 0) {
    stats.push(stat("Material cost", "$" + s.costTotal.toFixed(2), "$" + (s.costTotal / s.batchSize).toFixed(3) + " per g of finished juice"));
  }

  box.appendChild(el("div", { class: "stats" }, stats));
}

function renderResultsTable(lines, costTotal, concentrateWeight, targetWeight) {
  const wrap = $("resultsTableWrap");
  wrap.innerHTML = "";

  const showCost = lines.some((l) => l.hasPrice);

  const head = el("tr", null, [
    el("th", { scope: "col", text: "Ingredient" }),
    el("th", { scope: "col", text: "Family" }),
    el("th", { scope: "col", class: "num", text: "% of formula" }),
    el("th", { scope: "col", class: "num", text: "Weigh out (g)" }),
    el("th", { scope: "col", text: "Form" }),
    showCost ? el("th", { scope: "col", class: "num", text: "Cost" }) : null
  ]);

  const body = lines.map((l) => el("tr", null, [
    td(l.name),
    td(l.family || "—"),
    td(l.percent.toFixed(2) + "%", "num"),
    td(l.dose.toFixed(3), "num"),
    td(el("span", { class: "tag" + (l.isDiluted ? " dil" : ""), text: l.isDiluted ? "dilution" : "neat" })),
    showCost ? td(l.hasPrice ? "$" + l.cost.toFixed(2) : "—", "num") : null
  ]));

  const totals = el("tr", { class: "total-row" }, [
    td("Total"),
    td(""),
    td("100.00%", "num"),
    td(concentrateWeight.toFixed(3), "num"),
    td(concentrateWeight - targetWeight > 0.0005 ? "incl. solvent" : ""),
    showCost ? td("$" + costTotal.toFixed(2), "num") : null
  ]);

  wrap.appendChild(el("table", null, [
    el("thead", null, head),
    el("tbody", null, body.concat([totals]))
  ]));
}

function buildPlainText(lines, s) {
  const out = [];
  out.push("PERFUMERY CALCULATOR — BATCH SHEET");
  out.push("");
  out.push("Batch size:            " + s.batchSize.toFixed(2) + " g");
  out.push("Concentration:         " + s.concentration + "%");
  out.push("Fragrance concentrate: " + s.targetWeight.toFixed(3) + " g");
  out.push("Scale factor:          x" + s.scaleFactor.toFixed(4) + " (from " + s.total.toFixed(3) + " g of parts)");
  out.push("");
  out.push("WEIGH OUT");
  lines.forEach((l) => {
    const fam = l.family ? " (" + l.family + ")" : "";
    if (l.isDiluted) {
      out.push("  " + l.name + fam + ": " + l.dose.toFixed(3) + " g of " + s.dilutionPercentage + "% dilution"
        + "  [= " + l.pure.toFixed(4) + " g neat]");
    } else {
      out.push("  " + l.name + fam + ": " + l.dose.toFixed(3) + " g");
    }
  });
  out.push("");
  out.push("  Total weighed:       " + s.concentrateWeight.toFixed(3) + " g");
  if (s.dilutionSolvent > 0.0005) {
    out.push("  (includes " + s.dilutionSolvent.toFixed(3) + " g of solvent carried in by dilutions)");
  }
  out.push("  Carrier/alcohol:     " + (s.carrier >= 0 ? s.carrier.toFixed(3) + " g" : "n/a — dilutions exceed batch size"));
  out.push("  Finished batch:      " + s.batchSize.toFixed(2) + " g at " + s.concentration + "% fragrance");
  if (s.costTotal > 0) {
    out.push("");
    out.push("  Material cost:       $" + s.costTotal.toFixed(2)
      + "  ($" + (s.costTotal / s.batchSize).toFixed(3) + "/g finished)");
  }
  return out.join("\n");
}

/* ------------------------------------------------------------------ *
 * Saving / loading
 * ------------------------------------------------------------------ */

function currentFormulaObject() {
  const data = {
    batchSize: $("batchSize").value,
    concentration: $("concentration").value,
    dilutionThreshold: $("dilutionThreshold").value,
    dilutionPercentage: $("dilutionPercentage").value,
    ingredients: []
  };
  readRows().forEach((r) => {
    if (!r.name && !r.weightRaw && !r.familyRaw && !r.priceRaw) return;
    data.ingredients.push({ name: r.name, weight: r.weightRaw, family: r.familyRaw, price: r.priceRaw });
  });
  return data;
}

function applyFormulaObject(formula) {
  if (formula.batchSize != null) $("batchSize").value = formula.batchSize;
  if (formula.concentration != null) $("concentration").value = formula.concentration;
  if (formula.dilutionThreshold != null) $("dilutionThreshold").value = formula.dilutionThreshold;
  if (formula.dilutionPercentage != null) $("dilutionPercentage").value = formula.dilutionPercentage;
  setRows(formula.ingredients);
  saveDraft();
}

function savedFormulaNames() {
  return Object.keys(localStorage)
    .filter((k) => k.indexOf(STORAGE_PREFIX) === 0)
    .map((k) => k.slice(STORAGE_PREFIX.length))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function saveFormula() {
  const suggested = $("savedFormulasDropdown").value || "";
  const name = (window.prompt("Enter a name for this formula:", suggested) || "").trim();
  if (!name) return;

  const data = currentFormulaObject();
  if (!data.ingredients.length && !window.confirm("This formula has no ingredients. Save it anyway?")) return;

  const key = STORAGE_PREFIX + name;
  if (localStorage.getItem(key) !== null && !window.confirm('"' + name + '" already exists. Overwrite it?')) return;

  data.savedAt = new Date().toISOString();
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    window.alert("Could not save: browser storage is full or unavailable.\n\n" + e.message);
    return;
  }
  updateFormulaDropdown();
  $("savedFormulasDropdown").value = name;
}

function loadFormula() {
  const dropdown = $("savedFormulasDropdown");
  const name = dropdown.value;
  if (!name) return;

  if (!tableIsEmpty() && !window.confirm('Load "' + name + '"? This replaces what is currently in the table.')) {
    dropdown.value = "";
    return;
  }

  const raw = localStorage.getItem(STORAGE_PREFIX + name);
  if (raw === null) {
    window.alert('"' + name + '" could not be found. It may have been deleted in another tab.');
    updateFormulaDropdown();
    return;
  }

  let formula;
  try {
    formula = JSON.parse(raw);
  } catch (e) {
    window.alert('"' + name + '" is corrupted and cannot be read.');
    return;
  }
  if (!formula || typeof formula !== "object") {
    window.alert('"' + name + '" is not a valid formula.');
    return;
  }

  applyFormulaObject(formula);
}

function deleteFormula() {
  const dropdown = $("savedFormulasDropdown");
  const name = dropdown.value;
  if (!name) { window.alert("Pick a saved formula in the dropdown first."); return; }
  if (!window.confirm('Delete "' + name + '" permanently? This cannot be undone.')) return;
  localStorage.removeItem(STORAGE_PREFIX + name);
  updateFormulaDropdown();
}

function updateFormulaDropdown() {
  const dropdown = $("savedFormulasDropdown");
  const previous = dropdown.value;
  dropdown.innerHTML = "";
  dropdown.appendChild(el("option", { value: "", text: "-- Load Saved Formula --" }));
  const names = savedFormulaNames();
  names.forEach((name) => dropdown.appendChild(el("option", { value: name, text: name })));
  if (names.indexOf(previous) !== -1) dropdown.value = previous;
}

/* ------------------------------------------------------------------ *
 * Draft autosave — survives an accidental refresh
 * ------------------------------------------------------------------ */

let draftTimer = null;
function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(currentFormulaObject())); } catch (e) { /* storage full — not fatal */ }
  }, 300);
}

function restoreDraft() {
  let raw;
  try { raw = localStorage.getItem(DRAFT_KEY); } catch (e) { return false; }
  if (!raw) return false;
  try {
    const draft = JSON.parse(raw);
    if (!draft || !draft.ingredients || !draft.ingredients.length) return false;
    applyFormulaObject(draft);
    return true;
  } catch (e) { return false; }
}

/* ------------------------------------------------------------------ *
 * Export
 * ------------------------------------------------------------------ */

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = el("a", { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportFilename(ext) {
  const name = $("savedFormulasDropdown").value || "perfume_formula";
  const slug = name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") || "perfume_formula";
  const stamp = new Date().toISOString().slice(0, 10);
  return slug + "_" + stamp + "." + ext;
}

function exportFormula() {
  downloadBlob(JSON.stringify(currentFormulaObject(), null, 2), exportFilename("json"), "application/json");
}

function csvCell(value) {
  const s = String(value == null ? "" : value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function exportFormulaCsv() {
  const data = currentFormulaObject();
  const rows = [
    ["# Batch Size (g)", data.batchSize],
    ["# Concentration (%)", data.concentration],
    ["# Dilution Threshold (g)", data.dilutionThreshold],
    ["# Dilution Percentage (%)", data.dilutionPercentage],
    [],
    ["Ingredient", "Weight", "Family", "Price"]
  ];
  data.ingredients.forEach((i) => rows.push([i.name, i.weight, i.family, i.price]));
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  downloadBlob("﻿" + csv, exportFilename("csv"), "text/csv;charset=utf-8");
}

/* ------------------------------------------------------------------ *
 * Import
 * ------------------------------------------------------------------ */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field); field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function formulaFromCsv(text) {
  const rows = parseCsv(text.replace(/^﻿/, ""));
  const data = { ingredients: [] };
  const settings = {
    "batch size": "batchSize",
    "concentration": "concentration",
    "dilution threshold": "dilutionThreshold",
    "dilution percentage": "dilutionPercentage"
  };

  let map = null;
  rows.forEach((cells) => {
    if (!cells.length || cells.every((c) => c.trim() === "")) return;
    const first = cells[0].trim();

    if (first.charAt(0) === "#") {
      const label = first.replace(/^#\s*/, "").replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
      if (settings[label] && cells[1] != null) data[settings[label]] = cells[1].trim();
      return;
    }

    const lower = cells.map((c) => c.trim().toLowerCase());
    if (!map && lower.some((c) => c === "ingredient" || c === "name" || c === "material")) {
      map = {
        name: lower.findIndex((c) => c === "ingredient" || c === "name" || c === "material"),
        weight: lower.findIndex((c) => c === "weight" || c === "weight (g)" || c === "grams" || c === "g" || c === "parts" || c === "amount"),
        family: lower.findIndex((c) => c === "family" || c === "scent family" || c === "note"),
        price: lower.findIndex((c) => c.indexOf("price") === 0 || c === "cost" || c === "cost per g")
      };
      return;
    }

    const at = (idx) => (idx >= 0 && cells[idx] != null ? cells[idx].trim() : "");
    const m = map || { name: 0, weight: 1, family: 2, price: 3 };
    const name = at(m.name);
    const weight = at(m.weight);
    if (!name && !weight) return;
    data.ingredients.push({ name: name, weight: weight, family: at(m.family), price: at(m.price) });
  });

  return data;
}

function handleImport(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;

  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "xlsx" || ext === "xls" || ext === "pdf") {
    window.alert(
      "Excel and PDF files can't be read directly yet.\n\n" +
      "In Excel: File → Save As → CSV, then import that file.\n" +
      "Expected columns: Ingredient, Weight, Family, Price."
    );
    input.value = "";
    return;
  }

  const reader = new FileReader();
  reader.onerror = function () {
    window.alert("Could not read that file.");
    input.value = "";
  };
  reader.onload = function () {
    const text = String(reader.result || "");
    let data;
    try {
      data = ext === "json" || text.trim().charAt(0) === "{" ? JSON.parse(text) : formulaFromCsv(text);
    } catch (e) {
      window.alert("That file could not be parsed as JSON or CSV.\n\n" + e.message);
      input.value = "";
      return;
    }

    if (!data || !Array.isArray(data.ingredients) || !data.ingredients.length) {
      window.alert("No ingredients found in that file.\n\nExpected columns: Ingredient, Weight, Family, Price.");
      input.value = "";
      return;
    }

    if (!tableIsEmpty() && !window.confirm("Import " + data.ingredients.length + " ingredient(s)? This replaces what is currently in the table.")) {
      input.value = "";
      return;
    }

    applyFormulaObject(data);
    input.value = "";
    calculateFormula();
  };
  reader.readAsText(file);
}

/* ------------------------------------------------------------------ *
 * Wiring
 * ------------------------------------------------------------------ */

function clearTable() {
  if (!tableIsEmpty() && !window.confirm("Clear all ingredients from the table?")) return;
  setRows([]);
  $("messages").innerHTML = "";
  $("summary").innerHTML = "";
  $("resultsTableWrap").innerHTML = "";
  $("results").textContent = "";
  saveDraft();
}

function init() {
  $("addIngredientBtn").addEventListener("click", () => addIngredient());
  $("calculateBtn").addEventListener("click", calculateFormula);
  $("clearBtn").addEventListener("click", clearTable);
  $("saveBtn").addEventListener("click", saveFormula);
  $("deleteBtn").addEventListener("click", deleteFormula);
  $("exportBtn").addEventListener("click", exportFormula);
  $("exportCsvBtn").addEventListener("click", exportFormulaCsv);
  $("printBtn").addEventListener("click", () => window.print());
  $("savedFormulasDropdown").addEventListener("change", loadFormula);
  $("importFile").addEventListener("change", handleImport);

  ["batchSize", "concentration", "dilutionThreshold", "dilutionPercentage"].forEach((id) =>
    $(id).addEventListener("input", saveDraft)
  );

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); calculateFormula(); }
  });

  updateFormulaDropdown();
  if (!restoreDraft()) setRows([]);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();

/* Keep the Phase 1 global API available. */
window.addIngredient = addIngredient;
window.removeRow = removeRow;
window.calculateFormula = calculateFormula;
window.saveFormula = saveFormula;
window.loadFormula = loadFormula;
window.updateFormulaDropdown = updateFormulaDropdown;
window.exportFormula = exportFormula;

"use strict";

/* Scentory — calculator.
 *
 * The scaling maths is unchanged and lives in computePlan(), which is pure so
 * that batches can reuse it to build a weigh sheet.
 *
 * Legacy safety: saving still dual-writes the old `formula_<name>` key, and
 * every element id from the previous version is preserved.
 */

var Calc = (function () {
  var el = UI.el, td = UI.td;

  var DRAFT_KEY = "scentory_draft_v1";
  var LEGACY_PREFIX = "formula_";
  var SCALE_RESOLUTION = 0.001; // g — the smallest a 3-decimal bench scale reads

  var context = { formulaId: null, versionId: null, name: "" };

  function $(id) { return document.getElementById(id); }

  function toNum(value) {
    if (typeof value === "string" && value.trim() === "") return NaN;
    var n = parseFloat(value);
    return Number.isFinite(n) ? n : NaN;
  }

  /* ------------------------------------------------------------------ *
   * The maths — pure, no DOM
   * ------------------------------------------------------------------ */

  function computePlan(settings, ingredients) {
    var errors = [];
    var warnings = [];

    var batchSize = toNum(settings.batchSize);
    var concentration = toNum(settings.concentration);
    var dilutionThreshold = toNum(settings.dilutionThreshold);
    var dilutionPercentage = toNum(settings.dilutionPercentage);

    if (!Number.isFinite(batchSize) || batchSize <= 0) errors.push("Batch size must be a number greater than 0.");
    if (!Number.isFinite(concentration) || concentration <= 0 || concentration > 100) errors.push("Concentration must be greater than 0 and no more than 100%.");
    if (!Number.isFinite(dilutionThreshold) || dilutionThreshold < 0) errors.push("Dilution threshold must be 0 or more.");
    if (!Number.isFinite(dilutionPercentage) || dilutionPercentage <= 0 || dilutionPercentage > 100) errors.push("Dilution percentage must be greater than 0 and no more than 100%.");

    var formula = [];
    var seen = Object.create(null);

    ingredients.forEach(function (r, i) {
      var name = String(r.name || "").trim();
      var weightRaw = String(r.weight == null ? "" : r.weight).trim();
      var familyRaw = String(r.family || "").trim();
      var priceRaw = String(r.price == null ? "" : r.price).trim();

      if (!name && !weightRaw && !familyRaw && !priceRaw) return;

      var label = "Row " + (i + 1) + (name ? ' ("' + name + '")' : "");
      if (!name) { warnings.push(label + ": has a weight but no ingredient name — skipped."); return; }

      var weight = toNum(weightRaw);
      if (!Number.isFinite(weight)) { warnings.push(label + ": weight is missing or not a number — skipped."); return; }
      if (weight < 0) { warnings.push(label + ": weight is negative — skipped."); return; }
      if (weight === 0) { warnings.push(label + ": weight is 0 — skipped."); return; }

      var price = 0;
      if (priceRaw !== "") {
        var p = toNum(priceRaw);
        if (!Number.isFinite(p) || p < 0) warnings.push(label + ": price is not a valid number — counted as 0.");
        else price = p;
      }

      var key = name.toLowerCase();
      if (seen[key]) warnings.push(label + ': "' + name + '" appears more than once — both lines are counted separately.');
      seen[key] = true;

      formula.push({ name: name, weight: weight, family: familyRaw, price: price });
    });

    if (!formula.length) errors.push("Add at least one ingredient with a name and a weight greater than 0.");

    if (errors.length) return { ok: false, errors: errors, warnings: warnings, lines: [] };

    var total = formula.reduce(function (sum, i) { return sum + i.weight; }, 0);
    var targetWeight = batchSize * (concentration / 100);
    var scaleFactor = targetWeight / total;

    var concentrateWeight = 0;
    var costTotal = 0;
    var dilutedCount = 0;

    var lines = formula.map(function (ing) {
      var scaled = ing.weight * scaleFactor;
      var isDiluted = dilutionThreshold > 0 && scaled < dilutionThreshold;
      var dose = isDiluted ? scaled / (dilutionPercentage / 100) : scaled;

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
        solvent: dose - scaled,
        isDiluted: isDiluted,
        cost: ing.price * scaled,
        hasPrice: ing.price > 0
      };
    });

    var dilutionSolvent = concentrateWeight - targetWeight;
    var carrier = batchSize - concentrateWeight;

    if (dilutionPercentage === 100 && dilutedCount > 0) {
      warnings.push("Dilution percentage is 100%, so dilutions are identical to neat material — no help for trace doses.");
    }
    if (carrier < 0) {
      warnings.push("The solvent carried in by your dilutions (" + dilutionSolvent.toFixed(3) + " g) already exceeds the batch size. Increase the batch, raise the concentration, or use stronger dilutions.");
    }

    return {
      ok: true, errors: [], warnings: warnings, lines: lines,
      batchSize: batchSize, concentration: concentration, dilutionPercentage: dilutionPercentage,
      total: total, targetWeight: targetWeight, scaleFactor: scaleFactor,
      concentrateWeight: concentrateWeight, dilutionSolvent: dilutionSolvent,
      carrier: carrier, costTotal: costTotal
    };
  }

  /* ------------------------------------------------------------------ *
   * Ingredient rows
   * ------------------------------------------------------------------ */

  function addIngredient(values) {
    var v = values || {};
    var tbody = document.querySelector("#formulaTable tbody");

    var name = el("input", { type: "text", placeholder: "e.g., Hedione HC", "aria-label": "Ingredient name", "data-field": "name", list: "ingredientList", autocomplete: "off" });
    var weight = el("input", { type: "number", step: "0.001", min: "0", inputmode: "decimal", "aria-label": "Parts", "data-field": "weight" });
    var family = el("input", { type: "text", placeholder: "e.g., Floral", "aria-label": "Scent family", "data-field": "family" });
    var price = el("input", { type: "number", step: "0.01", min: "0", inputmode: "decimal", placeholder: "optional", "aria-label": "Price per gram", "data-field": "price" });

    name.value = v.name != null ? v.name : "";
    weight.value = v.weight != null ? v.weight : "";
    family.value = v.family != null ? v.family : "";
    price.value = v.price != null ? v.price : "";

    var remove = el("button", { type: "button", class: "row-remove", text: "Remove", onclick: function () { removeRow(this); } });
    var row = el("tr", null, [td(name), td(weight), td(family), td(price), td(remove)]);

    [name, weight, family, price].forEach(function (i) { i.addEventListener("input", saveDraft); });
    name.addEventListener("change", function () { Library.autofillRow(row); saveDraft(); });

    tbody.appendChild(row);
    saveDraft();
    return row;
  }

  function removeRow(button) {
    var row = button.closest("tr");
    if (row) row.remove();
    saveDraft();
  }

  function readRows() {
    var rows = document.querySelectorAll("#formulaTable tbody tr");
    return Array.prototype.map.call(rows, function (row, index) {
      function get(field) {
        var input = row.querySelector('[data-field="' + field + '"]');
        return input ? input.value.trim() : "";
      }
      return { index: index + 1, name: get("name"), weight: get("weight"), family: get("family"), price: get("price") };
    });
  }

  function setRows(ingredients) {
    var tbody = document.querySelector("#formulaTable tbody");
    tbody.innerHTML = "";
    (ingredients || []).forEach(function (ing) { addIngredient(ing); });
    if (!tbody.children.length) addIngredient();
  }

  function tableIsEmpty() {
    return readRows().every(function (r) { return !r.name && !r.weight && !r.family && !r.price; });
  }

  /* ------------------------------------------------------------------ *
   * Calculate & render
   * ------------------------------------------------------------------ */

  function currentSettings() {
    return {
      batchSize: $("batchSize").value,
      concentration: $("concentration").value,
      dilutionThreshold: $("dilutionThreshold").value,
      dilutionPercentage: $("dilutionPercentage").value
    };
  }

  function renderMessages(errors, warnings) {
    var box = $("messages");
    box.innerHTML = "";
    function block(kind, title, items) {
      if (!items.length) return;
      box.appendChild(el("div", { class: "msg " + kind }, [
        el("strong", { text: title }),
        el("ul", null, items.map(function (t) { return el("li", { text: t }); }))
      ]));
    }
    block("error", "Cannot calculate yet:", errors);
    block("warn", "Check these:", warnings);
  }

  function calculateFormula() {
    var plan = computePlan(currentSettings(), readRows());

    if (!plan.ok) {
      renderMessages(plan.errors, plan.warnings);
      $("summary").innerHTML = "";
      $("resultsTableWrap").innerHTML = "";
      $("results").textContent = "";
      return plan;
    }

    renderMessages([], plan.warnings);
    renderSummary(plan);
    renderResultsTable(plan);
    $("results").textContent = buildPlainText(plan);
    return plan;
  }

  function stat(k, v, note, cls) {
    return el("div", { class: "stat" + (cls ? " " + cls : "") }, [
      el("div", { class: "k", text: k }),
      el("div", { class: "v", text: v }),
      note ? el("div", { class: "n", text: note }) : null
    ]);
  }

  function renderSummary(s) {
    var box = $("summary");
    box.innerHTML = "";
    var stats = [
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

  function renderResultsTable(s) {
    var wrap = $("resultsTableWrap");
    wrap.innerHTML = "";
    var showCost = s.lines.some(function (l) { return l.hasPrice; });

    var head = el("tr", null, [
      UI.th("Ingredient"), UI.th("Family"), UI.th("% of formula", "num"),
      UI.th("Weigh out (g)", "num"), UI.th("Form"), showCost ? UI.th("Cost", "num") : null
    ]);

    var body = s.lines.map(function (l) {
      return el("tr", null, [
        td(l.name),
        td(l.family || "—"),
        td(l.percent.toFixed(2) + "%", "num"),
        td(l.dose.toFixed(3), "num"),
        td(el("span", { class: "tag" + (l.isDiluted ? " dil" : ""), text: l.isDiluted ? "dilution" : "neat" })),
        showCost ? td(l.hasPrice ? "$" + l.cost.toFixed(2) : "—", "num") : null
      ]);
    });

    var totals = el("tr", { class: "total-row" }, [
      td("Total"), td(""), td("100.00%", "num"),
      td(s.concentrateWeight.toFixed(3), "num"),
      td(s.dilutionSolvent > 0.0005 ? "incl. solvent" : ""),
      showCost ? td("$" + s.costTotal.toFixed(2), "num") : null
    ]);

    wrap.appendChild(el("table", null, [el("thead", null, head), el("tbody", null, body.concat([totals]))]));
  }

  function buildPlainText(s) {
    var out = [];
    out.push("PERFUMERY CALCULATOR — BATCH SHEET");
    out.push("");
    out.push("Batch size:            " + s.batchSize.toFixed(2) + " g");
    out.push("Concentration:         " + s.concentration + "%");
    out.push("Fragrance concentrate: " + s.targetWeight.toFixed(3) + " g");
    out.push("Scale factor:          x" + s.scaleFactor.toFixed(4) + " (from " + s.total.toFixed(3) + " g of parts)");
    out.push("");
    out.push("WEIGH OUT");
    s.lines.forEach(function (l) {
      var fam = l.family ? " (" + l.family + ")" : "";
      if (l.isDiluted) {
        out.push("  " + l.name + fam + ": " + l.dose.toFixed(3) + " g of " + s.dilutionPercentage + "% dilution  [= " + l.pure.toFixed(4) + " g neat]");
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
      out.push("  Material cost:       $" + s.costTotal.toFixed(2) + "  ($" + (s.costTotal / s.batchSize).toFixed(3) + "/g finished)");
    }
    return out.join("\n");
  }

  /* ------------------------------------------------------------------ *
   * State in / out
   * ------------------------------------------------------------------ */

  function getState() {
    return { settings: currentSettings(), ingredients: readRows().filter(function (r) {
      return r.name || r.weight || r.family || r.price;
    }) };
  }

  function setState(state, meta) {
    var s = state.settings || {};
    if (s.batchSize != null && s.batchSize !== "") $("batchSize").value = s.batchSize;
    if (s.concentration != null && s.concentration !== "") $("concentration").value = s.concentration;
    if (s.dilutionThreshold != null && s.dilutionThreshold !== "") $("dilutionThreshold").value = s.dilutionThreshold;
    if (s.dilutionPercentage != null && s.dilutionPercentage !== "") $("dilutionPercentage").value = s.dilutionPercentage;
    setRows(state.ingredients);
    context = meta ? { formulaId: meta.formulaId || null, versionId: meta.versionId || null, name: meta.name || "" }
                   : { formulaId: null, versionId: null, name: "" };
    renderContext();
    saveDraft();
  }

  function renderContext() {
    var bar = $("contextBar");
    if (!bar) return;
    UI.clear(bar);
    if (!context.formulaId) {
      bar.appendChild(el("span", { class: "muted small", text: "Unsaved working formula" }));
      return;
    }
    var f = Store.getFormula(context.formulaId);
    var v = f && Store.getVersion(context.formulaId, context.versionId);
    bar.appendChild(el("span", { class: "muted small" }, [
      document.createTextNode("Editing "),
      el("strong", { text: (f ? f.name : context.name) + (v ? " · " + v.label : "") })
    ]));
    var advice = Store.lastAdvice(context.formulaId);
    if (advice) {
      bar.appendChild(el("div", { class: "advice slim" }, [
        el("strong", { text: "Next time, try… " }),
        document.createTextNode(advice.text),
        el("span", { class: "muted small", text: "  (" + advice.source + ")" })
      ]));
    }
  }

  /* ------------------------------------------------------------------ *
   * Saving — creates a version, and dual-writes the legacy key
   * ------------------------------------------------------------------ */

  function saveFormula() {
    var state = getState();
    if (!state.ingredients.length && !window.confirm("This formula has no ingredients. Save it anyway?")) return;

    var existing = context.formulaId ? Store.getFormula(context.formulaId) : null;
    var suggested = existing ? existing.name : ($("savedFormulasDropdown").value || "");

    UI.modal("Save as version", [
      { key: "name", label: "Formula name", value: suggested, required: true,
        hint: "Reuse an existing name to add a new mod to that formula." },
      { key: "note", label: "What changed and why", type: "textarea", rows: 3,
        placeholder: "Cut the bergamot, pushed Iso E to 40%…" },
      { key: "nextTime", label: "Next time, try… (optional)", type: "textarea", rows: 2,
        placeholder: "More ambroxan — the base fades too fast." }
    ], function (values) {
      var name = values.name.trim();
      var formula = Store.findFormulaByName(name);

      if (formula) {
        var version = Store.addVersion(formula.id, {
          settings: state.settings, ingredients: state.ingredients,
          note: values.note.trim(), nextTime: values.nextTime.trim()
        });
        context = { formulaId: formula.id, versionId: version.id, name: name };
        UI.toast("Saved as " + version.label + " of " + name);
      } else {
        var created = Store.createFormula(name, {
          settings: state.settings, ingredients: state.ingredients,
          note: values.note.trim(), nextTime: values.nextTime.trim()
        });
        context = { formulaId: created.id, versionId: created.versions[0].id, name: name };
        UI.toast("Created " + name);
      }

      writeLegacy(name, state);
      refreshFormulaDropdown();
      renderContext();
      Library.refreshDatalist();
    }, "Save version");
  }

  /* Kept so that anything reading the Phase 1 storage format still finds it. */
  function writeLegacy(name, state) {
    try {
      localStorage.setItem(LEGACY_PREFIX + name, JSON.stringify({
        batchSize: state.settings.batchSize,
        concentration: state.settings.concentration,
        dilutionThreshold: state.settings.dilutionThreshold,
        dilutionPercentage: state.settings.dilutionPercentage,
        ingredients: state.ingredients.map(function (i) {
          return { name: i.name, weight: i.weight, family: i.family, price: i.price };
        }),
        savedAt: new Date().toISOString()
      }));
    } catch (e) { /* legacy mirror is best-effort */ }
  }

  function loadFormula() {
    var dropdown = $("savedFormulasDropdown");
    var name = dropdown.value;
    if (!name) return;

    if (!tableIsEmpty() && !window.confirm('Load "' + name + '"? This replaces what is currently in the table.')) {
      dropdown.value = "";
      return;
    }

    var formula = Store.findFormulaByName(name);
    if (!formula) {
      window.alert('"' + name + '" could not be found.');
      refreshFormulaDropdown();
      return;
    }
    var version = Store.latestVersion(formula.id);
    setState({ settings: version.settings || {}, ingredients: version.ingredients || [] },
             { formulaId: formula.id, versionId: version.id, name: formula.name });
  }

  function deleteFormula() {
    var name = $("savedFormulasDropdown").value;
    if (!name) { window.alert("Pick a saved formula in the dropdown first."); return; }
    var formula = Store.findFormulaByName(name);
    if (!formula) return;
    if (!window.confirm('Delete "' + name + '" and all ' + formula.versions.length + ' of its versions? This cannot be undone.')) return;
    Store.deleteFormula(formula.id);
    try { localStorage.removeItem(LEGACY_PREFIX + name); } catch (e) { /* ignore */ }
    if (context.formulaId === formula.id) context = { formulaId: null, versionId: null, name: "" };
    refreshFormulaDropdown();
    renderContext();
  }

  function refreshFormulaDropdown() {
    Store.rescanLegacy();
    var dropdown = $("savedFormulasDropdown");
    var previous = dropdown.value;
    dropdown.innerHTML = "";
    dropdown.appendChild(el("option", { value: "", text: "-- Load Saved Formula --" }));
    var names = Store.listFormulas().map(function (f) { return f.name; });
    names.forEach(function (n) { dropdown.appendChild(el("option", { value: n, text: n })); });
    if (names.indexOf(previous) !== -1) dropdown.value = previous;
  }

  function startBatchFromCalculator() {
    if (!context.formulaId) {
      UI.toast("Save this as a version first — a batch has to come from a formula.", "warn");
      return saveFormula();
    }
    var f = Store.getFormula(context.formulaId);
    var v = Store.getVersion(context.formulaId, context.versionId) || Store.latestVersion(context.formulaId);
    Batches.startFrom(f, v);
  }

  /* ------------------------------------------------------------------ *
   * Draft autosave
   * ------------------------------------------------------------------ */

  var draftTimer = null;
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({
          batchSize: $("batchSize").value,
          concentration: $("concentration").value,
          dilutionThreshold: $("dilutionThreshold").value,
          dilutionPercentage: $("dilutionPercentage").value,
          ingredients: readRows().filter(function (r) { return r.name || r.weight || r.family || r.price; }),
          context: context
        }));
      } catch (e) { /* storage full — not fatal */ }
    }, 300);
  }

  function restoreDraft() {
    var raw;
    try { raw = localStorage.getItem(DRAFT_KEY); } catch (e) { return false; }
    if (!raw) return false;
    try {
      var draft = JSON.parse(raw);
      if (!draft || !draft.ingredients || !draft.ingredients.length) return false;
      setState({
        settings: {
          batchSize: draft.batchSize, concentration: draft.concentration,
          dilutionThreshold: draft.dilutionThreshold, dilutionPercentage: draft.dilutionPercentage
        },
        ingredients: draft.ingredients
      }, draft.context);
      return true;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------------------ *
   * Export / import
   * ------------------------------------------------------------------ */

  function legacyShape() {
    var state = getState();
    return {
      batchSize: state.settings.batchSize,
      concentration: state.settings.concentration,
      dilutionThreshold: state.settings.dilutionThreshold,
      dilutionPercentage: state.settings.dilutionPercentage,
      ingredients: state.ingredients.map(function (i) {
        return { name: i.name, weight: i.weight, family: i.family, price: i.price };
      })
    };
  }

  function exportFilename(ext) {
    var name = context.name || $("savedFormulasDropdown").value || "perfume_formula";
    var slug = name.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") || "perfume_formula";
    return slug + "_" + Store.today() + "." + ext;
  }

  function exportFormula() {
    UI.download(JSON.stringify(legacyShape(), null, 2), exportFilename("json"), "application/json");
  }

  function csvCell(value) {
    var s = String(value == null ? "" : value);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportFormulaCsv() {
    var data = legacyShape();
    var rows = [
      ["# Batch Size (g)", data.batchSize],
      ["# Concentration (%)", data.concentration],
      ["# Dilution Threshold (g)", data.dilutionThreshold],
      ["# Dilution Percentage (%)", data.dilutionPercentage],
      [],
      ["Ingredient", "Weight", "Family", "Price"]
    ];
    data.ingredients.forEach(function (i) { rows.push([i.name, i.weight, i.family, i.price]); });
    var csv = rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
    UI.download("﻿" + csv, exportFilename("csv"), "text/csv;charset=utf-8");
  }

  function parseCsv(text) {
    var rows = [], row = [], field = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
        } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function formulaFromCsv(text) {
    var rows = parseCsv(text.replace(/^﻿/, ""));
    var data = { ingredients: [] };
    var settings = {
      "batch size": "batchSize", "concentration": "concentration",
      "dilution threshold": "dilutionThreshold", "dilution percentage": "dilutionPercentage"
    };
    var map = null;

    rows.forEach(function (cells) {
      if (!cells.length || cells.every(function (c) { return c.trim() === ""; })) return;
      var first = cells[0].trim();

      if (first.charAt(0) === "#") {
        var label = first.replace(/^#\s*/, "").replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
        if (settings[label] && cells[1] != null) data[settings[label]] = cells[1].trim();
        return;
      }

      var lower = cells.map(function (c) { return c.trim().toLowerCase(); });
      if (!map && lower.some(function (c) { return c === "ingredient" || c === "name" || c === "material"; })) {
        map = {
          name: lower.findIndex(function (c) { return c === "ingredient" || c === "name" || c === "material"; }),
          weight: lower.findIndex(function (c) { return c === "weight" || c === "weight (g)" || c === "grams" || c === "g" || c === "parts" || c === "amount"; }),
          family: lower.findIndex(function (c) { return c === "family" || c === "scent family" || c === "note"; }),
          price: lower.findIndex(function (c) { return c.indexOf("price") === 0 || c === "cost" || c === "cost per g"; })
        };
        return;
      }

      var m = map || { name: 0, weight: 1, family: 2, price: 3 };
      function at(idx) { return idx >= 0 && cells[idx] != null ? cells[idx].trim() : ""; }
      var name = at(m.name), weight = at(m.weight);
      if (!name && !weight) return;
      data.ingredients.push({ name: name, weight: weight, family: at(m.family), price: at(m.price) });
    });

    return data;
  }

  function handleImport(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    if (!file) return;

    var ext = (file.name.split(".").pop() || "").toLowerCase();
    if (ext === "xlsx" || ext === "xls" || ext === "pdf") {
      window.alert(
        "Excel and PDF files can't be read directly yet.\n\n" +
        "In Excel: File → Save As → CSV, then import that file.\n" +
        "Expected columns: Ingredient, Weight, Family, Price."
      );
      input.value = "";
      return;
    }

    var reader = new FileReader();
    reader.onerror = function () { window.alert("Could not read that file."); input.value = ""; };
    reader.onload = function () {
      var text = String(reader.result || "");
      var data;
      try {
        data = (ext === "json" || text.trim().charAt(0) === "{") ? JSON.parse(text) : formulaFromCsv(text);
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
      setState({
        settings: {
          batchSize: data.batchSize, concentration: data.concentration,
          dilutionThreshold: data.dilutionThreshold, dilutionPercentage: data.dilutionPercentage
        },
        ingredients: data.ingredients
      }, null);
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
    context = { formulaId: null, versionId: null, name: "" };
    renderContext();
    $("messages").innerHTML = "";
    $("summary").innerHTML = "";
    $("resultsTableWrap").innerHTML = "";
    $("results").textContent = "";
    saveDraft();
  }

  function syncBenchSettings() {
    Store.setSetting("dilutionThreshold", $("dilutionThreshold").value);
    Store.setSetting("dilutionPercentage", $("dilutionPercentage").value);
  }

  function init() {
    var settings = Store.getSettings();
    if (settings.dilutionThreshold) $("dilutionThreshold").value = settings.dilutionThreshold;
    if (settings.dilutionPercentage) $("dilutionPercentage").value = settings.dilutionPercentage;

    $("addIngredientBtn").addEventListener("click", function () { addIngredient(); });
    $("calculateBtn").addEventListener("click", calculateFormula);
    $("clearBtn").addEventListener("click", clearTable);
    $("saveBtn").addEventListener("click", saveFormula);
    $("deleteBtn").addEventListener("click", deleteFormula);
    $("exportBtn").addEventListener("click", exportFormula);
    $("exportCsvBtn").addEventListener("click", exportFormulaCsv);
    $("printBtn").addEventListener("click", function () { window.print(); });
    $("savedFormulasDropdown").addEventListener("change", loadFormula);
    $("importFile").addEventListener("change", handleImport);
    var startBtn = $("startBatchBtn");
    if (startBtn) startBtn.addEventListener("click", startBatchFromCalculator);

    ["batchSize", "concentration"].forEach(function (id) { $(id).addEventListener("input", saveDraft); });
    ["dilutionThreshold", "dilutionPercentage"].forEach(function (id) {
      $(id).addEventListener("input", function () { saveDraft(); syncBenchSettings(); });
    });

    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); calculateFormula(); }
    });

    refreshFormulaDropdown();
    if (!restoreDraft()) setRows([]);
    renderContext();
  }

  return {
    init: init,
    computePlan: computePlan,
    calculateFormula: calculateFormula,
    getState: getState,
    setState: setState,
    addIngredient: addIngredient,
    removeRow: removeRow,
    saveFormula: saveFormula,
    loadFormula: loadFormula,
    refreshFormulaDropdown: refreshFormulaDropdown
  };
})();

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

function bootScentory() {
  Store.load();
  Calc.init();
  Formulas.init();
  Batches.init();
  Library.init();
  Backup.init();
  UI.initTabs("calculator");
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootScentory);
else bootScentory();

/* Phase 1 global API, still available. */
window.addIngredient = function (v) { return Calc.addIngredient(v); };
window.removeRow = function (b) { return Calc.removeRow(b); };
window.calculateFormula = function () { return Calc.calculateFormula(); };
window.saveFormula = function () { return Calc.saveFormula(); };
window.loadFormula = function () { return Calc.loadFormula(); };
window.updateFormulaDropdown = function () { return Calc.refreshFormulaDropdown(); };

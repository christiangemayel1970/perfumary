"use strict";

/* Scentory — data store.
 *
 * Model:
 *   formula  = a recipe. Owns an ordered list of versions (mods).
 *   version  = one iteration of a recipe: ingredients + a note about what
 *              changed, plus "next time, try..." for the following batch.
 *   batch    = an event. Made on a date, from one version, at one size.
 *              Carries weigh-log, timed evaluations and notes.
 *   ingredient = library entry, remembered so it never has to be retyped.
 *
 * Legacy safety: formulas saved by earlier versions under `formula_<name>`
 * are imported on first run and the original keys are LEFT IN PLACE as a
 * backup. Saving from the calculator still dual-writes the legacy key.
 */

var Store = (function () {
  var KEY = "scentory_data_v2";
  var LEGACY_PREFIX = "formula_";

  var data = null;
  var listeners = [];

  /* ---------------- helpers ---------------- */

  function uid(prefix) {
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  function nowIso() { return new Date().toISOString(); }

  function today() { return new Date().toISOString().slice(0, 10); }

  function blank() {
    return {
      version: 2,
      formulas: {},
      batches: {},
      ingredients: {},
      settings: { dilutionThreshold: "0.01", dilutionPercentage: "10" },
      legacyImported: false
    };
  }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function emit() { listeners.forEach(function (fn) { try { fn(); } catch (e) { /* a bad view must not break the store */ } }); }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      window.alert("Could not save — browser storage is full.\n\nUse Data → Download backup, then remove some old batches.");
      return false;
    }
  }

  function commit() { var ok = persist(); emit(); return ok; }

  /* ---------------- load & migrate ---------------- */

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { /* storage unavailable */ }

    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          data = parsed;
          data.formulas = data.formulas || {};
          data.batches = data.batches || {};
          data.ingredients = data.ingredients || {};
          data.settings = data.settings || blank().settings;
        }
      } catch (e) {
        data = null;
      }
    }
    if (!data) data = blank();

    if (!data.legacyImported) importLegacy();
    return data;
  }

  /* Pull `formula_<name>` entries written by Phase 1 into the new model.
   * Never deletes them. */
  function importLegacy() {
    var keys;
    try { keys = Object.keys(localStorage); } catch (e) { return; }

    var existingNames = {};
    Object.keys(data.formulas).forEach(function (id) {
      existingNames[data.formulas[id].name.toLowerCase()] = true;
    });

    var imported = 0;
    keys.filter(function (k) { return k.indexOf(LEGACY_PREFIX) === 0; }).forEach(function (k) {
      var name = k.slice(LEGACY_PREFIX.length);
      if (existingNames[name.toLowerCase()]) return;

      var legacy;
      try { legacy = JSON.parse(localStorage.getItem(k)); } catch (e) { return; }
      if (!legacy || typeof legacy !== "object") return;

      createFormula(name, {
        settings: {
          batchSize: legacy.batchSize,
          concentration: legacy.concentration,
          dilutionThreshold: legacy.dilutionThreshold,
          dilutionPercentage: legacy.dilutionPercentage
        },
        ingredients: Array.isArray(legacy.ingredients) ? legacy.ingredients : [],
        note: "Imported from your earlier saved formulas.",
        createdAt: legacy.savedAt || nowIso()
      }, true);
      imported++;
    });

    data.legacyImported = true;
    if (imported) persist();
    return imported;
  }

  /* Re-scan for legacy keys regardless of the one-time flag. */
  function rescanLegacy() {
    var n = importLegacy();
    if (n) emit();
    return n;
  }

  /* ---------------- formulas & versions ---------------- */

  function listFormulas() {
    return Object.keys(data.formulas)
      .map(function (id) { return data.formulas[id]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
  }

  function getFormula(id) { return data.formulas[id] || null; }

  function findFormulaByName(name) {
    var key = String(name).toLowerCase();
    var hit = null;
    Object.keys(data.formulas).forEach(function (id) {
      if (data.formulas[id].name.toLowerCase() === key) hit = data.formulas[id];
    });
    return hit;
  }

  function createFormula(name, firstVersion, quiet) {
    var id = uid("f");
    var formula = {
      id: id,
      name: name,
      createdAt: (firstVersion && firstVersion.createdAt) || nowIso(),
      updatedAt: nowIso(),
      description: "",
      versions: []
    };
    data.formulas[id] = formula;
    addVersion(id, firstVersion || {}, true);
    if (!quiet) commit();
    return formula;
  }

  function addVersion(formulaId, payload, quiet) {
    var formula = data.formulas[formulaId];
    if (!formula) return null;

    var version = {
      id: uid("v"),
      label: payload.label || ("Mod " + (formula.versions.length + 1)),
      createdAt: payload.createdAt || nowIso(),
      note: payload.note || "",
      nextTime: payload.nextTime || "",
      settings: payload.settings || {},
      ingredients: (payload.ingredients || []).map(function (i) {
        return { name: i.name || "", weight: i.weight || "", family: i.family || "", price: i.price || "" };
      })
    };
    formula.versions.push(version);
    formula.updatedAt = nowIso();

    version.ingredients.forEach(function (i) { rememberIngredient(i, true); });

    if (!quiet) commit();
    return version;
  }

  function getVersion(formulaId, versionId) {
    var f = data.formulas[formulaId];
    if (!f) return null;
    for (var i = 0; i < f.versions.length; i++) if (f.versions[i].id === versionId) return f.versions[i];
    return null;
  }

  function latestVersion(formulaId) {
    var f = data.formulas[formulaId];
    return f && f.versions.length ? f.versions[f.versions.length - 1] : null;
  }

  function updateVersion(formulaId, versionId, patch) {
    var v = getVersion(formulaId, versionId);
    if (!v) return null;
    Object.keys(patch).forEach(function (k) { v[k] = patch[k]; });
    data.formulas[formulaId].updatedAt = nowIso();
    commit();
    return v;
  }

  function deleteFormula(id) {
    delete data.formulas[id];
    Object.keys(data.batches).forEach(function (bid) {
      if (data.batches[bid].formulaId === id) data.batches[bid].formulaId = null;
    });
    commit();
  }

  function renameFormula(id, name) {
    if (data.formulas[id]) { data.formulas[id].name = name; data.formulas[id].updatedAt = nowIso(); commit(); }
  }

  /* Compare two versions: what was added, removed, changed. Works in
   * percentage of the formula so different batch sizes stay comparable. */
  function diffVersions(a, b) {
    function pct(list) {
      var total = list.reduce(function (s, i) { return s + (parseFloat(i.weight) || 0); }, 0);
      var out = {};
      list.forEach(function (i) {
        if (!i.name) return;
        var w = parseFloat(i.weight) || 0;
        out[i.name.toLowerCase()] = { name: i.name, weight: w, pct: total > 0 ? (w / total) * 100 : 0 };
      });
      return out;
    }
    var A = pct(a.ingredients || []);
    var B = pct(b.ingredients || []);
    var names = {};
    Object.keys(A).forEach(function (k) { names[k] = true; });
    Object.keys(B).forEach(function (k) { names[k] = true; });

    return Object.keys(names).map(function (k) {
      var from = A[k], to = B[k];
      var status = !from ? "added"
        : !to ? "removed"
        : from.pct.toFixed(2) === to.pct.toFixed(2) ? "same"
        : "changed";
      return {
        name: (to || from).name,
        fromPct: from ? from.pct : null,
        toPct: to ? to.pct : null,
        delta: from && to ? to.pct - from.pct : null,
        status: status
      };
    }).sort(function (x, y) {
      var order = { added: 0, removed: 1, changed: 2, same: 3 };
      if (order[x.status] !== order[y.status]) return order[x.status] - order[y.status];
      return Math.abs(y.delta || 0) - Math.abs(x.delta || 0);
    });
  }

  /* ---------------- batches ---------------- */

  var EVAL_SLOTS = ["10 minutes", "1 hour", "6 hours", "24 hours", "1 week", "After maceration"];

  function listBatches() {
    return Object.keys(data.batches)
      .map(function (id) { return data.batches[id]; })
      .sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""); });
  }

  function getBatch(id) { return data.batches[id] || null; }

  function nextBatchCode(formulaName) {
    var stem = String(formulaName || "BATCH").toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 6) || "BATCH";
    var n = 0;
    Object.keys(data.batches).forEach(function (id) {
      var m = String(data.batches[id].code || "").match(new RegExp("^" + stem + "-(\\d+)$"));
      if (m) n = Math.max(n, parseInt(m[1], 10));
    });
    return stem + "-" + String(n + 1).padStart(3, "0");
  }

  function createBatch(payload) {
    var id = uid("b");
    var batch = {
      id: id,
      formulaId: payload.formulaId || null,
      versionId: payload.versionId || null,
      formulaName: payload.formulaName || "",
      versionLabel: payload.versionLabel || "",
      code: payload.code || nextBatchCode(payload.formulaName),
      date: payload.date || today(),
      batchSize: payload.batchSize || "",
      concentration: payload.concentration || "",
      macerationDays: payload.macerationDays != null ? payload.macerationDays : 28,
      status: "macerating",
      plan: payload.plan || [],
      carrier: payload.carrier != null ? payload.carrier : null,
      concentrateWeight: payload.concentrateWeight != null ? payload.concentrateWeight : null,
      targetWeight: payload.targetWeight != null ? payload.targetWeight : null,
      weighed: {},
      evaluations: [],
      nextTime: "",
      notes: "",
      createdAt: nowIso()
    };
    data.batches[id] = batch;
    commit();
    return batch;
  }

  function updateBatch(id, patch) {
    var b = data.batches[id];
    if (!b) return null;
    Object.keys(patch).forEach(function (k) { b[k] = patch[k]; });
    commit();
    return b;
  }

  function deleteBatch(id) { delete data.batches[id]; commit(); }

  function addEvaluation(batchId, slot, text, rating) {
    var b = data.batches[batchId];
    if (!b) return null;
    var entry = { id: uid("e"), slot: slot, text: text, rating: rating || null, at: nowIso() };
    b.evaluations.push(entry);
    commit();
    return entry;
  }

  function removeEvaluation(batchId, evalId) {
    var b = data.batches[batchId];
    if (!b) return;
    b.evaluations = b.evaluations.filter(function (e) { return e.id !== evalId; });
    commit();
  }

  function readyDate(batch) {
    if (!batch.date) return null;
    var d = new Date(batch.date + "T00:00:00");
    d.setDate(d.getDate() + (parseInt(batch.macerationDays, 10) || 0));
    return d;
  }

  function daysRemaining(batch) {
    var ready = readyDate(batch);
    if (!ready) return null;
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.ceil((ready - now) / 86400000);
  }

  /* The most recent "next time, try..." written for a formula — what should
   * greet you when you start the next batch of it. */
  function lastAdvice(formulaId) {
    if (!formulaId) return null;
    var candidates = listBatches().filter(function (b) {
      return b.formulaId === formulaId && b.nextTime && b.nextTime.trim();
    });
    if (candidates.length) {
      return { text: candidates[0].nextTime, source: "batch " + candidates[0].code, date: candidates[0].date };
    }
    var f = data.formulas[formulaId];
    if (f) {
      for (var i = f.versions.length - 1; i >= 0; i--) {
        if (f.versions[i].nextTime && f.versions[i].nextTime.trim()) {
          return { text: f.versions[i].nextTime, source: f.versions[i].label, date: (f.versions[i].createdAt || "").slice(0, 10) };
        }
      }
    }
    return null;
  }

  /* ---------------- ingredient library ---------------- */

  function ingredientKey(name) { return String(name || "").trim().toLowerCase(); }

  function listIngredients() {
    return Object.keys(data.ingredients)
      .map(function (k) { return data.ingredients[k]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
  }

  function getIngredient(name) { return data.ingredients[ingredientKey(name)] || null; }

  /* Learn from use: fill blanks, never clobber something already recorded. */
  function rememberIngredient(ing, quiet) {
    var key = ingredientKey(ing.name);
    if (!key) return null;
    var existing = data.ingredients[key];
    if (!existing) {
      existing = data.ingredients[key] = {
        name: String(ing.name).trim(),
        family: ing.family || "",
        price: ing.price || "",
        defaultDilution: ing.defaultDilution || "",
        note: ing.note || "",
        usageCount: 0,
        lastUsed: null
      };
    }
    if (!existing.family && ing.family) existing.family = ing.family;
    if (!existing.price && ing.price) existing.price = ing.price;
    existing.usageCount++;
    existing.lastUsed = nowIso();
    if (!quiet) commit();
    return existing;
  }

  function saveIngredient(original, patch) {
    var key = ingredientKey(original);
    var entry = data.ingredients[key];
    if (!entry) return null;
    if (patch.name && ingredientKey(patch.name) !== key) {
      delete data.ingredients[key];
      entry.name = patch.name.trim();
      data.ingredients[ingredientKey(entry.name)] = entry;
    }
    ["family", "price", "defaultDilution", "note"].forEach(function (f) {
      if (patch[f] !== undefined) entry[f] = patch[f];
    });
    commit();
    return entry;
  }

  function deleteIngredient(name) { delete data.ingredients[ingredientKey(name)]; commit(); }

  /* ---------------- settings ---------------- */

  function getSettings() { return data.settings; }
  function setSetting(key, value) { data.settings[key] = value; commit(); }

  /* ---------------- backup ---------------- */

  function exportAll() {
    return JSON.stringify({
      app: "scentory",
      exportedAt: nowIso(),
      data: data
    }, null, 2);
  }

  function importAll(json, mode) {
    var parsed = JSON.parse(json);
    var incoming = parsed && parsed.data ? parsed.data : parsed;
    if (!incoming || typeof incoming !== "object" || !incoming.formulas) {
      throw new Error("This does not look like a Scentory backup.");
    }
    if (mode === "merge") {
      Object.keys(incoming.formulas || {}).forEach(function (k) { data.formulas[k] = incoming.formulas[k]; });
      Object.keys(incoming.batches || {}).forEach(function (k) { data.batches[k] = incoming.batches[k]; });
      Object.keys(incoming.ingredients || {}).forEach(function (k) {
        if (!data.ingredients[k]) data.ingredients[k] = incoming.ingredients[k];
      });
    } else {
      data = incoming;
      data.formulas = data.formulas || {};
      data.batches = data.batches || {};
      data.ingredients = data.ingredients || {};
      data.settings = data.settings || blank().settings;
    }
    commit();
  }

  function stats() {
    var bytes = 0;
    try { bytes = (localStorage.getItem(KEY) || "").length; } catch (e) { /* ignore */ }
    return {
      formulas: Object.keys(data.formulas).length,
      versions: Object.keys(data.formulas).reduce(function (s, k) { return s + data.formulas[k].versions.length; }, 0),
      batches: Object.keys(data.batches).length,
      ingredients: Object.keys(data.ingredients).length,
      bytes: bytes
    };
  }

  /* ---------------- public ---------------- */

  return {
    EVAL_SLOTS: EVAL_SLOTS,
    load: load,
    rescanLegacy: rescanLegacy,
    on: function (fn) { listeners.push(fn); },
    raw: function () { return data; },
    uid: uid,
    today: today,

    listFormulas: listFormulas,
    getFormula: getFormula,
    findFormulaByName: findFormulaByName,
    createFormula: createFormula,
    renameFormula: renameFormula,
    deleteFormula: deleteFormula,
    addVersion: addVersion,
    getVersion: getVersion,
    latestVersion: latestVersion,
    updateVersion: updateVersion,
    diffVersions: diffVersions,

    listBatches: listBatches,
    getBatch: getBatch,
    createBatch: createBatch,
    updateBatch: updateBatch,
    deleteBatch: deleteBatch,
    nextBatchCode: nextBatchCode,
    addEvaluation: addEvaluation,
    removeEvaluation: removeEvaluation,
    readyDate: readyDate,
    daysRemaining: daysRemaining,
    lastAdvice: lastAdvice,

    listIngredients: listIngredients,
    getIngredient: getIngredient,
    rememberIngredient: rememberIngredient,
    saveIngredient: saveIngredient,
    deleteIngredient: deleteIngredient,

    getSettings: getSettings,
    setSetting: setSetting,

    exportAll: exportAll,
    importAll: importAll,
    stats: stats,
    clone: clone
  };
})();

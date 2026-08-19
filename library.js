"use strict";

/* Ingredient library — every material you use is remembered once, then
 * autocompletes with its family and price everywhere after. */

var Library = (function () {
  var el = UI.el, td = UI.td, th = UI.th;
  var filter = "";

  function render() {
    var view = document.getElementById("libraryView");
    if (!view) return;
    UI.clear(view);

    var all = Store.listIngredients();
    var q = filter.trim().toLowerCase();
    var shown = q ? all.filter(function (i) {
      return i.name.toLowerCase().indexOf(q) !== -1 || (i.family || "").toLowerCase().indexOf(q) !== -1;
    }) : all;

    var search = el("input", { type: "search", placeholder: "Search materials…", "aria-label": "Search materials" });
    search.value = filter;
    search.addEventListener("input", function () { filter = search.value; render(); search.focus(); });

    view.appendChild(el("div", { class: "detail-head" }, [
      el("div", null, [
        el("h3", { text: "Ingredient library" }),
        el("p", { class: "muted small", text: all.length + " material" + (all.length === 1 ? "" : "s") + " — filled in automatically as you use them." })
      ]),
      el("button", { type: "button", class: "primary", text: "Add material", onclick: function () { edit(null); } })
    ]));

    if (!all.length) {
      view.appendChild(UI.empty("Nothing here yet. Materials are remembered automatically when you save a formula."));
      return;
    }

    view.appendChild(el("div", { class: "search-row" }, search));

    if (!shown.length) {
      view.appendChild(el("p", { class: "muted", text: "No material matches “" + filter + "”." }));
      return;
    }

    view.appendChild(el("div", { class: "table-wrap" }, el("table", null, [
      el("thead", null, el("tr", null, [
        th("Material"), th("Family"), th("Price / g", "num"), th("Usual dilution", "num"), th("Uses", "num"), th("Note"), th("")
      ])),
      el("tbody", null, shown.map(function (i) {
        return el("tr", null, [
          td(el("strong", { text: i.name })),
          td(i.family || "—"),
          td(i.price ? "$" + i.price : "—", "num"),
          td(i.defaultDilution ? i.defaultDilution + "%" : "—", "num"),
          td(String(i.usageCount || 0), "num"),
          td(el("span", { class: "muted small", text: i.note || "" })),
          td(el("div", { class: "actions tight" }, [
            el("button", { type: "button", class: "small-btn", text: "Edit", onclick: function () { edit(i); } }),
            el("button", { type: "button", class: "small-btn danger", text: "Delete", onclick: function () { remove(i); } })
          ]))
        ]);
      }))
    ])));
  }

  function edit(existing) {
    UI.modal(existing ? "Edit " + existing.name : "Add material", [
      { key: "name", label: "Material name", value: existing ? existing.name : "", required: true },
      { key: "family", label: "Scent family", value: existing ? existing.family : "", placeholder: "Floral, Woody, Citrus…" },
      { key: "price", label: "Price per gram", type: "number", step: "0.01", min: "0", value: existing ? existing.price : "" },
      { key: "defaultDilution", label: "Usual dilution (%)", type: "number", step: "0.1", min: "0", value: existing ? existing.defaultDilution : "",
        hint: "The strength you normally keep this one at on the bench." },
      { key: "note", label: "Your note", type: "textarea", rows: 2, value: existing ? existing.note : "",
        placeholder: "Very strong — easy to overdose. Supplier: …" }
    ], function (values) {
      if (existing) {
        Store.saveIngredient(existing.name, values);
      } else {
        Store.rememberIngredient({ name: values.name.trim(), family: values.family, price: values.price });
        Store.saveIngredient(values.name.trim(), values);
      }
      render();
      refreshDatalist();
      UI.toast("Saved");
    });
  }

  function remove(i) {
    if (!UI.confirmDanger('Remove "' + i.name + '" from the library?\n\nFormulas and batches that use it are not affected.')) return;
    Store.deleteIngredient(i.name);
    render();
    refreshDatalist();
  }

  /* ---------------- autocomplete ---------------- */

  function refreshDatalist() {
    var list = document.getElementById("ingredientList");
    if (!list) return;
    UI.clear(list);
    Store.listIngredients().forEach(function (i) {
      list.appendChild(el("option", { value: i.name, label: i.family || "" }));
    });
  }

  /* When a name is typed that the library knows, fill the blanks around it. */
  function autofillRow(row) {
    if (!row) return;
    var nameInput = row.querySelector('[data-field="name"]');
    if (!nameInput) return;
    var known = Store.getIngredient(nameInput.value);
    if (!known) return;
    var familyInput = row.querySelector('[data-field="family"]');
    var priceInput = row.querySelector('[data-field="price"]');
    if (familyInput && !familyInput.value && known.family) familyInput.value = known.family;
    if (priceInput && !priceInput.value && known.price) priceInput.value = known.price;
  }

  function init() {
    Store.on(function () {
      var panel = document.querySelector('[data-panel="library"]');
      if (panel && !panel.hidden) render();
    });
    UI.onTabShow("library", render);
    refreshDatalist();
  }

  return { init: init, render: render, refreshDatalist: refreshDatalist, autofillRow: autofillRow };
})();


/* Data tab — backup and restore. Everything lives in this browser only, so
 * this panel is the difference between a lab notebook and a lost one. */

var Backup = (function () {
  var el = UI.el;

  function render() {
    var view = document.getElementById("dataView");
    if (!view) return;
    UI.clear(view);

    var s = Store.stats();

    view.appendChild(el("div", { class: "detail-head" }, [el("h3", { text: "Your data" })]));

    view.appendChild(el("div", { class: "stats" }, [
      stat("Formulas", String(s.formulas), s.versions + " versions in total"),
      stat("Batches", String(s.batches), "recorded"),
      stat("Materials", String(s.ingredients), "in the library"),
      stat("Stored", (s.bytes / 1024).toFixed(1) + " KB", "browser limit is about 5 MB")
    ]));

    view.appendChild(el("div", { class: "msg warn" }, [
      el("strong", { text: "This all lives in this browser only." }),
      el("p", { text: "Clearing your browsing data, or switching to another device, loses it. Download a backup regularly — it is a single file you can keep anywhere." })
    ]));

    view.appendChild(el("div", { class: "actions" }, [
      el("button", { type: "button", class: "primary", text: "Download backup", onclick: downloadBackup }),
      el("button", { type: "button", text: "Restore from backup", onclick: function () { document.getElementById("restoreFile").click(); } })
    ]));

    var restore = el("input", { type: "file", id: "restoreFile", accept: ".json", class: "hidden-file" });
    restore.addEventListener("change", handleRestore);
    view.appendChild(restore);
  }

  function stat(k, v, note) {
    return el("div", { class: "stat" }, [
      el("div", { class: "k", text: k }),
      el("div", { class: "v", text: v }),
      note ? el("div", { class: "n", text: note }) : null
    ]);
  }

  function downloadBackup() {
    UI.download(Store.exportAll(), "scentory-backup-" + Store.today() + ".json", "application/json");
    UI.toast("Backup downloaded");
  }

  function handleRestore(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var mode = window.confirm(
        "Merge into what you already have?\n\n" +
        "OK = merge (keeps your current work)\n" +
        "Cancel = replace everything with the backup"
      ) ? "merge" : "replace";
      if (mode === "replace" && !UI.confirmDanger("Replace ALL current data with this backup? This cannot be undone.")) {
        e.target.value = "";
        return;
      }
      try {
        Store.importAll(String(reader.result), mode);
        UI.toast("Backup restored");
        render();
        Library.refreshDatalist();
        if (typeof Calc !== "undefined") Calc.refreshFormulaDropdown();
      } catch (err) {
        window.alert("Could not restore: " + err.message);
      }
      e.target.value = "";
    };
    reader.onerror = function () { window.alert("Could not read that file."); };
    reader.readAsText(file);
  }

  function init() {
    Store.on(function () {
      var panel = document.querySelector('[data-panel="data"]');
      if (panel && !panel.hidden) render();
    });
    UI.onTabShow("data", render);
  }

  return { init: init, render: render };
})();

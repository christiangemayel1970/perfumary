"use strict";

/* Formulas tab — a formula is a recipe that owns a timeline of versions
 * (mods). The calculator edits one version at a time. */

var Formulas = (function () {
  var el = UI.el, td = UI.td, th = UI.th;
  var selectedId = null;
  var compareA = null, compareB = null;

  function render() {
    var view = document.getElementById("formulasView");
    if (!view) return;
    UI.clear(view);

    var formulas = Store.listFormulas();
    if (!formulas.length) {
      view.appendChild(UI.empty(
        "No formulas yet. Build one in the Calculator, then press “Save as version”.",
        "Go to Calculator",
        function () { UI.showTab("calculator"); }
      ));
      return;
    }

    if (!selectedId || !Store.getFormula(selectedId)) selectedId = formulas[0].id;

    view.appendChild(el("div", { class: "split" }, [
      renderList(formulas),
      renderDetail(Store.getFormula(selectedId))
    ]));
  }

  function renderList(formulas) {
    var batches = Store.listBatches();
    return el("aside", { class: "list-pane" }, formulas.map(function (f) {
      var count = batches.filter(function (b) { return b.formulaId === f.id; }).length;
      return el("button", {
        type: "button",
        class: "list-item" + (f.id === selectedId ? " active" : ""),
        onclick: function () { selectedId = f.id; compareA = compareB = null; render(); }
      }, [
        el("span", { class: "list-title", text: f.name }),
        el("span", { class: "list-meta", text: f.versions.length + " mod" + (f.versions.length === 1 ? "" : "s") + " · " + count + " batch" + (count === 1 ? "" : "es") })
      ]);
    }));
  }

  function renderDetail(f) {
    if (!f) return el("div");

    var advice = Store.lastAdvice(f.id);

    var head = el("div", { class: "detail-head" }, [
      el("div", null, [
        el("h3", { text: f.name }),
        el("p", { class: "muted small", text: "Started " + UI.fmtDate(f.createdAt) + " · last touched " + UI.fmtDate(f.updatedAt) })
      ]),
      el("div", { class: "actions tight" }, [
        el("button", { type: "button", text: "Rename", onclick: function () { rename(f); } }),
        el("button", { type: "button", class: "danger", text: "Delete", onclick: function () { remove(f); } })
      ])
    ]);

    var adviceBox = advice ? el("div", { class: "advice" }, [
      el("strong", { text: "Next time, try…" }),
      el("p", { text: advice.text }),
      el("span", { class: "muted small", text: "from " + advice.source + (advice.date ? " · " + UI.fmtDate(advice.date) : "") })
    ]) : null;

    return el("section", { class: "detail-pane" }, [
      head,
      adviceBox,
      renderCompare(f),
      el("h4", { class: "section-label", text: "Version history" }),
      el("div", { class: "timeline" }, f.versions.slice().reverse().map(function (v, i) {
        return renderVersion(f, v, f.versions.length - i);
      }))
    ]);
  }

  function renderVersion(f, v, ordinal) {
    var total = (v.ingredients || []).reduce(function (s, i) { return s + (parseFloat(i.weight) || 0); }, 0);
    var isLatest = f.versions[f.versions.length - 1].id === v.id;

    return el("article", { class: "version" + (isLatest ? " latest" : "") }, [
      el("div", { class: "version-head" }, [
        el("div", null, [
          el("strong", { text: v.label }),
          isLatest ? el("span", { class: "tag dil", text: "current" }) : null,
          el("span", { class: "muted small", text: " · " + UI.fmtDate(v.createdAt) + " · " + (v.ingredients || []).length + " materials · " + total.toFixed(2) + " parts" })
        ]),
        el("div", { class: "actions tight" }, [
          el("button", { type: "button", text: "Open in calculator", onclick: function () { openInCalculator(f, v); } }),
          el("button", { type: "button", class: "primary", text: "Start batch", onclick: function () { Batches.startFrom(f, v); } }),
          el("button", { type: "button", class: "ghost", text: "Compare", onclick: function () { pickCompare(v); } }),
          el("button", { type: "button", class: "ghost", text: "Notes", onclick: function () { editNotes(f, v); } })
        ])
      ]),
      v.note ? el("p", { class: "version-note", text: v.note }) : null,
      v.nextTime ? el("p", { class: "version-next" }, [el("strong", { text: "Next time: " }), document.createTextNode(v.nextTime)]) : null
    ]);
  }

  function pickCompare(v) {
    if (!compareA || (compareA && compareB)) { compareA = v; compareB = null; }
    else if (compareA.id === v.id) { compareA = null; }
    else { compareB = v; }
    render();
  }

  function renderCompare(f) {
    if (!compareA) return null;
    if (!compareB) {
      return el("div", { class: "compare-hint" }, [
        document.createTextNode("Comparing from " + compareA.label + " — now pick a second version. "),
        el("button", { type: "button", class: "ghost", text: "Cancel", onclick: function () { compareA = compareB = null; render(); } })
      ]);
    }

    var pair = [compareA, compareB].sort(function (x, y) {
      return String(x.createdAt).localeCompare(String(y.createdAt));
    });
    var from = pair[0], to = pair[1];
    var rows = Store.diffVersions(from, to);
    var changed = rows.filter(function (r) { return r.status !== "same"; });

    return el("div", { class: "compare" }, [
      el("div", { class: "detail-head" }, [
        el("h4", { class: "section-label", text: from.label + "  →  " + to.label }),
        el("button", { type: "button", class: "ghost", text: "Close", onclick: function () { compareA = compareB = null; render(); } })
      ]),
      changed.length === 0
        ? el("p", { class: "muted", text: "These two versions are identical in proportion." })
        : el("div", { class: "table-wrap" }, el("table", null, [
            el("thead", null, el("tr", null, [
              th("Material"), th(from.label, "num"), th(to.label, "num"), th("Change", "num"), th("")
            ])),
            el("tbody", null, rows.map(function (r) {
              return el("tr", { class: "diff-" + r.status }, [
                td(r.name),
                td(r.fromPct === null ? "—" : r.fromPct.toFixed(2) + "%", "num"),
                td(r.toPct === null ? "—" : r.toPct.toFixed(2) + "%", "num"),
                td(r.status === "same" || r.delta === null ? "—" : (r.delta > 0 ? "+" : "") + r.delta.toFixed(2) + "%", "num"),
                td(el("span", { class: "tag " + (r.status === "same" ? "" : "dil"), text: r.status }))
              ]);
            }))
          ]))
    ]);
  }

  /* ---------------- actions ---------------- */

  function openInCalculator(f, v) {
    Calc.setState({
      settings: v.settings || {},
      ingredients: v.ingredients || []
    }, { formulaId: f.id, versionId: v.id, name: f.name, label: v.label });
    UI.showTab("calculator");
    UI.toast("Loaded " + f.name + " · " + v.label);
  }

  function editNotes(f, v) {
    UI.modal("Notes — " + f.name + " · " + v.label, [
      { key: "label", label: "Version name", value: v.label, required: true },
      { key: "note", label: "What changed and why", type: "textarea", rows: 3, value: v.note,
        placeholder: "Dropped the bergamot, pushed Iso E to 40%…" },
      { key: "nextTime", label: "Next time, try…", type: "textarea", rows: 3, value: v.nextTime,
        hint: "This is what greets you when you start the next batch of this formula.",
        placeholder: "Try 2% more ambroxan and cut the aldehyde in half." }
    ], function (values) {
      Store.updateVersion(f.id, v.id, { label: values.label.trim(), note: values.note.trim(), nextTime: values.nextTime.trim() });
      render();
      UI.toast("Notes saved");
    });
  }

  function rename(f) {
    UI.modal("Rename formula", [
      { key: "name", label: "Formula name", value: f.name, required: true }
    ], function (values) {
      Store.renameFormula(f.id, values.name.trim());
      render();
    });
  }

  function remove(f) {
    if (!UI.confirmDanger('Delete "' + f.name + '" and all ' + f.versions.length + ' of its versions?\n\nBatches already made from it are kept, but lose their link. This cannot be undone.')) return;
    Store.deleteFormula(f.id);
    selectedId = null;
    render();
    UI.toast("Formula deleted", "warn");
  }

  function select(id) { selectedId = id; render(); }

  function init() {
    Store.on(function () {
      var panel = document.querySelector('[data-panel="formulas"]');
      if (panel && !panel.hidden) render();
    });
    UI.onTabShow("formulas", render);
  }

  return { init: init, render: render, select: select };
})();

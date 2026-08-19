"use strict";

/* Batches tab — a batch is an event: made on a date, from one formula
 * version, at one size. It carries the weigh plan, timed evaluations, and
 * the "next time, try..." note that greets you on the following batch. */

var Batches = (function () {
  var el = UI.el, td = UI.td, th = UI.th;
  var openId = null;

  /* ---------------- list ---------------- */

  function render() {
    var view = document.getElementById("batchesView");
    if (!view) return;
    UI.clear(view);

    if (openId && Store.getBatch(openId)) {
      view.appendChild(renderDetail(Store.getBatch(openId)));
      return;
    }
    openId = null;

    var batches = Store.listBatches();
    view.appendChild(el("div", { class: "detail-head" }, [
      el("h3", { text: "Batch log" }),
      el("button", { type: "button", class: "primary", text: "New batch", onclick: newBatch })
    ]));

    if (!batches.length) {
      view.appendChild(UI.empty("No batches yet. A batch records what you actually made, when, and how it turned out."));
      return;
    }

    view.appendChild(el("div", { class: "table-wrap" }, el("table", null, [
      el("thead", null, el("tr", null, [
        th("Batch"), th("Formula"), th("Made"), th("Size", "num"), th("Status"), th("Notes")
      ])),
      el("tbody", null, batches.map(function (b) {
        return el("tr", { class: "row-click", onclick: function () { open(b.id); } }, [
          td(el("strong", { text: b.code })),
          td((b.formulaName || "—") + (b.versionLabel ? " · " + b.versionLabel : "")),
          td(UI.fmtDate(b.date)),
          td((b.batchSize || "—") + " g", "num"),
          td(statusTag(b)),
          td(el("span", { class: "muted small", text: summaryLine(b) }))
        ]);
      }))
    ])));
  }

  function statusTag(b) {
    if (b.status === "archived") return el("span", { class: "tag", text: "archived" });
    var left = Store.daysRemaining(b);
    if (left === null) return el("span", { class: "tag", text: "—" });
    if (left > 0) return el("span", { class: "tag dil", text: "macerating · " + left + "d left" });
    return el("span", { class: "tag ready", text: "ready" });
  }

  function summaryLine(b) {
    var bits = [];
    if (b.evaluations.length) bits.push(b.evaluations.length + " evaluation" + (b.evaluations.length === 1 ? "" : "s"));
    if (b.nextTime) bits.push("has next-time note");
    var weighed = Object.keys(b.weighed || {}).length;
    if (weighed) bits.push(weighed + "/" + (b.plan || []).length + " weighed");
    return bits.join(" · ");
  }

  /* ---------------- create ---------------- */

  function newBatch() {
    var formulas = Store.listFormulas();
    if (!formulas.length) {
      UI.toast("Save a formula first — build it in the Calculator.", "warn");
      return;
    }
    UI.modal("New batch", [
      { key: "formulaId", label: "Formula", type: "select", value: formulas[0].id,
        options: formulas.map(function (f) { return { value: f.id, label: f.name }; }) }
    ], function (values) {
      var f = Store.getFormula(values.formulaId);
      var v = Store.latestVersion(f.id);
      startFrom(f, v);
      return true;
    }, "Continue");
  }

  function startFrom(f, v) {
    if (!v) { UI.toast("That formula has no versions yet.", "warn"); return; }

    var advice = Store.lastAdvice(f.id);
    var settings = v.settings || {};
    var globals = Store.getSettings();

    var fields = [];
    if (advice) {
      fields.push({ key: "_advice", type: "static", label: "Next time, try… (" + advice.source + ")", value: advice.text });
    }
    fields = fields.concat([
      { key: "code", label: "Batch code", value: Store.nextBatchCode(f.name), required: true },
      { key: "date", label: "Made on", type: "date", value: Store.today(), required: true },
      { key: "batchSize", label: "Batch size (g)", type: "number", step: "0.01", min: "0",
        value: settings.batchSize || "50", required: true },
      { key: "concentration", label: "Concentration (%)", type: "number", step: "0.1", min: "0",
        value: settings.concentration || "20", required: true },
      { key: "macerationDays", label: "Maceration (days)", type: "number", min: "0", value: "28",
        hint: "Used to work out when this batch is ready to judge." }
    ]);

    UI.modal("Start a batch — " + f.name + " · " + v.label, fields, function (values) {
      var plan = Calc.computePlan({
        batchSize: values.batchSize,
        concentration: values.concentration,
        dilutionThreshold: settings.dilutionThreshold || globals.dilutionThreshold,
        dilutionPercentage: settings.dilutionPercentage || globals.dilutionPercentage
      }, v.ingredients || []);

      if (!plan.ok) {
        UI.toast(plan.errors[0] || "That formula will not scale — check the numbers.", "warn");
        return false;
      }

      var batch = Store.createBatch({
        formulaId: f.id,
        versionId: v.id,
        formulaName: f.name,
        versionLabel: v.label,
        code: values.code.trim(),
        date: values.date,
        batchSize: values.batchSize,
        concentration: values.concentration,
        macerationDays: parseInt(values.macerationDays, 10) || 0,
        plan: plan.lines.map(function (l) {
          return { name: l.name, family: l.family, dose: l.dose, pure: l.pure, isDiluted: l.isDiluted };
        }),
        carrier: plan.carrier,
        concentrateWeight: plan.concentrateWeight,
        targetWeight: plan.targetWeight
      });

      open(batch.id);
      UI.showTab("batches");
      UI.toast("Batch " + batch.code + " started");
    }, "Start batch");
  }

  /* ---------------- detail ---------------- */

  function open(id) { openId = id; UI.showTab("batches"); render(); }

  function renderDetail(b) {
    var left = Store.daysRemaining(b);
    var ready = Store.readyDate(b);

    return el("div", null, [
      el("div", { class: "detail-head" }, [
        el("div", null, [
          el("button", { type: "button", class: "ghost back", text: "← All batches", onclick: function () { openId = null; render(); } }),
          el("h3", { text: b.code }),
          el("p", { class: "muted small", text: (b.formulaName || "—") + (b.versionLabel ? " · " + b.versionLabel : "") + " · made " + UI.fmtDate(b.date) })
        ]),
        el("div", { class: "actions tight" }, [
          el("button", { type: "button", class: "primary", text: "Bench mode", onclick: function () { Bench.start(b); } }),
          el("button", { type: "button", class: "ghost", text: b.status === "archived" ? "Unarchive" : "Archive",
            onclick: function () { Store.updateBatch(b.id, { status: b.status === "archived" ? "macerating" : "archived" }); render(); } }),
          el("button", { type: "button", class: "danger", text: "Delete", onclick: function () { remove(b); } })
        ])
      ]),

      el("div", { class: "stats" }, [
        stat("Size", (b.batchSize || "—") + " g", b.concentration + "% concentration"),
        stat("Weighed", Object.keys(b.weighed || {}).length + " / " + (b.plan || []).length, "materials ticked off"),
        stat("Carrier", b.carrier != null ? b.carrier.toFixed(3) + " g" : "—", "alcohol to add"),
        stat(left > 0 ? "Macerating" : "Ready", left > 0 ? left + " days left" : "now",
          ready ? "ready " + UI.fmtDate(ready.toISOString().slice(0, 10)) : "", left <= 0)
      ]),

      renderPlan(b),
      renderEvaluations(b),
      renderNextTime(b)
    ]);
  }

  function stat(k, v, note, highlight) {
    return el("div", { class: "stat" + (highlight ? " highlight" : "") }, [
      el("div", { class: "k", text: k }),
      el("div", { class: "v", text: v }),
      note ? el("div", { class: "n", text: note }) : null
    ]);
  }

  function renderPlan(b) {
    if (!(b.plan || []).length) return null;
    var running = 0;
    return el("section", { class: "sub-panel" }, [
      el("h4", { class: "section-label", text: "Weigh sheet" }),
      el("div", { class: "table-wrap" }, el("table", null, [
        el("thead", null, el("tr", null, [th(""), th("Material"), th("Target (g)", "num"), th("Cumulative", "num"), th("Actual (g)", "num")])),
        el("tbody", null, b.plan.map(function (line, i) {
          running += line.dose;
          var actual = (b.weighed || {})[i];
          var box = el("input", { type: "checkbox", "aria-label": "Weighed " + line.name });
          box.checked = actual !== undefined;
          box.addEventListener("change", function () {
            var w = Store.clone(b.weighed || {});
            if (box.checked) w[i] = actual !== undefined ? actual : line.dose;
            else delete w[i];
            Store.updateBatch(b.id, { weighed: w });
            render();
          });
          var actualInput = el("input", { type: "number", step: "0.001", class: "mini" });
          actualInput.value = actual !== undefined ? actual : "";
          actualInput.addEventListener("change", function () {
            var w = Store.clone(b.weighed || {});
            if (actualInput.value === "") delete w[i]; else w[i] = parseFloat(actualInput.value);
            Store.updateBatch(b.id, { weighed: w });
            render();
          });
          var off = actual !== undefined && Math.abs(actual - line.dose) > Math.max(0.002, line.dose * 0.02);
          return el("tr", { class: actual !== undefined ? "done" : "" }, [
            td(box), td(el("span", null, [
              document.createTextNode(line.name),
              line.isDiluted ? el("span", { class: "tag dil", text: "dilution" }) : null
            ])),
            td(line.dose.toFixed(3), "num"),
            td(running.toFixed(3), "num"),
            td(el("span", { class: off ? "off-target" : "" }, actualInput), "num")
          ]);
        }))
      ]))
    ]);
  }

  function renderEvaluations(b) {
    var used = {};
    b.evaluations.forEach(function (e) { used[e.slot] = true; });
    var suggestions = Store.EVAL_SLOTS.filter(function (s) { return !used[s]; });

    return el("section", { class: "sub-panel" }, [
      el("div", { class: "detail-head" }, [
        el("h4", { class: "section-label", text: "How it smells" }),
        el("button", { type: "button", text: "Add evaluation", onclick: function () { addEval(b, suggestions[0] || "Custom"); } })
      ]),
      el("p", { class: "muted small", text: "Scent changes as it dries down — note it at each stage rather than once." }),
      el("div", { class: "chips" }, Store.EVAL_SLOTS.map(function (slot) {
        return el("button", {
          type: "button",
          class: "chip" + (used[slot] ? " filled" : ""),
          text: slot + (used[slot] ? " ✓" : " +"),
          onclick: function () { addEval(b, slot); }
        });
      })),
      b.evaluations.length
        ? el("div", { class: "timeline" }, b.evaluations.slice().reverse().map(function (e) {
            return el("article", { class: "eval" }, [
              el("div", { class: "version-head" }, [
                el("div", null, [
                  el("strong", { text: e.slot }),
                  e.rating ? el("span", { class: "tag dil", text: "★ " + e.rating + "/5" }) : null,
                  el("span", { class: "muted small", text: " · " + UI.fmtDate(e.at) })
                ]),
                el("button", { type: "button", class: "ghost small-btn", text: "Remove",
                  onclick: function () { Store.removeEvaluation(b.id, e.id); render(); } })
              ]),
              el("p", { text: e.text })
            ]);
          }))
        : el("p", { class: "muted", text: "Nothing noted yet." })
    ]);
  }

  function addEval(b, slot) {
    UI.modal("Evaluation — " + b.code, [
      { key: "slot", label: "When", value: slot, required: true,
        hint: "10 minutes catches the top notes, 24 hours the drydown." },
      { key: "text", label: "What do you smell?", type: "textarea", rows: 4, required: true,
        placeholder: "Citrus is bright but gone in 20 minutes. Base feels thin." },
      { key: "rating", label: "Rating (1–5, optional)", type: "number", min: "1", step: "1" }
    ], function (values) {
      Store.addEvaluation(b.id, values.slot.trim(), values.text.trim(), values.rating ? parseInt(values.rating, 10) : null);
      render();
      UI.toast("Evaluation saved");
    });
  }

  function renderNextTime(b) {
    var box = el("textarea", { rows: 3, placeholder: "Cut the aldehyde by half. More ambroxan — it disappears after an hour." });
    box.value = b.nextTime || "";
    var notes = el("textarea", { rows: 3, placeholder: "Anything about this batch — weather, supplier lot, what went wrong." });
    notes.value = b.notes || "";

    return el("section", { class: "sub-panel" }, [
      el("h4", { class: "section-label", text: "Notes" }),
      UI.field("Next time, try…", box, "This is the first thing you'll see when you start the next batch of " + (b.formulaName || "this formula") + "."),
      UI.field("Batch notes", notes),
      el("div", { class: "actions" }, [
        el("button", {
          type: "button", class: "primary", text: "Save notes",
          onclick: function () {
            Store.updateBatch(b.id, { nextTime: box.value.trim(), notes: notes.value.trim() });
            UI.toast("Notes saved");
            render();
          }
        })
      ])
    ]);
  }

  function remove(b) {
    if (!UI.confirmDanger("Delete batch " + b.code + " and its notes? This cannot be undone.")) return;
    Store.deleteBatch(b.id);
    openId = null;
    render();
    UI.toast("Batch deleted", "warn");
  }

  function init() {
    Store.on(function () {
      var panel = document.querySelector('[data-panel="batches"]');
      if (panel && !panel.hidden) render();
    });
    UI.onTabShow("batches", render);
  }

  return { init: init, render: render, startFrom: startFrom, open: open, newBatch: newBatch };
})();

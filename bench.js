"use strict";

/* Bench mode — full-screen weighing. One material at a time, big numbers,
 * running cumulative total so you can weigh into a single beaker without
 * taring between additions. Built for a propped-up phone and dirty hands. */

var Bench = (function () {
  var el = UI.el;
  var batch = null;
  var index = 0;
  var cumulative = true;
  var overlay = null;
  var wakeLock = null;

  function steps() {
    var list = (batch.plan || []).map(function (line, i) { return { kind: "material", line: line, i: i }; });
    if (batch.carrier != null && batch.carrier > 0) {
      list.push({ kind: "carrier", amount: batch.carrier });
    }
    return list;
  }

  function runningTotal(upto) {
    var sum = 0;
    (batch.plan || []).forEach(function (line, i) {
      if (i <= upto) {
        var actual = (batch.weighed || {})[i];
        sum += actual !== undefined ? actual : line.dose;
      }
    });
    return sum;
  }

  function start(b) {
    batch = b;
    var all = steps();
    var firstUndone = (batch.plan || []).findIndex(function (line, i) { return (batch.weighed || {})[i] === undefined; });
    index = firstUndone === -1 ? Math.max(0, all.length - 1) : firstUndone;
    requestWake();
    build();
  }

  function requestWake() {
    if (!navigator.wakeLock || !navigator.wakeLock.request) return;
    navigator.wakeLock.request("screen").then(function (lock) { wakeLock = lock; }).catch(function () { /* not critical */ });
  }

  function releaseWake() {
    if (wakeLock && wakeLock.release) { try { wakeLock.release(); } catch (e) { /* ignore */ } }
    wakeLock = null;
  }

  function close() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    releaseWake();
    document.body.classList.remove("modal-open");
    if (typeof Batches !== "undefined") Batches.render();
  }

  function build() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    var all = steps();
    var step = all[index];
    var done = Object.keys(batch.weighed || {}).length;

    overlay = el("div", { class: "bench" }, [
      el("div", { class: "bench-top" }, [
        el("button", { type: "button", class: "ghost", text: "✕ Exit", onclick: close }),
        el("div", { class: "bench-progress" }, [
          el("div", { class: "bar" }, el("div", { class: "fill", style: "width:" + Math.round((done / Math.max(1, (batch.plan || []).length)) * 100) + "%" })),
          el("span", { class: "muted small", text: batch.code + " · " + done + " of " + (batch.plan || []).length + " weighed" })
        ]),
        el("button", {
          type: "button", class: "ghost", text: cumulative ? "Cumulative" : "Tare each",
          title: "Switch between weighing into one beaker and taring between materials",
          onclick: function () { cumulative = !cumulative; build(); }
        })
      ]),
      step ? renderStep(step, all) : renderDone(),
      el("div", { class: "bench-nav" }, [
        el("button", { type: "button", class: "ghost", text: "← Back", disabled: index === 0 ? "disabled" : null,
          onclick: function () { if (index > 0) { index--; build(); } } }),
        el("button", { type: "button", class: "ghost", text: "Skip →", disabled: index >= all.length ? "disabled" : null,
          onclick: function () { if (index < all.length) { index++; build(); } } })
      ])
    ]);

    document.body.appendChild(overlay);
    document.body.classList.add("modal-open");
  }

  function renderStep(step, all) {
    if (step.kind === "carrier") {
      return el("div", { class: "bench-body" }, [
        el("p", { class: "bench-step", text: "Last step" }),
        el("h2", { class: "bench-name", text: "Perfumer's alcohol" }),
        el("div", { class: "bench-number" }, [
          el("span", { class: "big", text: step.amount.toFixed(2) }),
          el("span", { class: "unit", text: "g" })
        ]),
        el("p", { class: "bench-hint", text: cumulative ? "Cumulative total: " + (runningTotal(9e9) + step.amount).toFixed(2) + " g" : "Tare, then add" }),
        el("button", { type: "button", class: "bench-confirm", text: "Done — batch complete", onclick: function () { index++; build(); } })
      ]);
    }

    var line = step.line;
    var actual = (batch.weighed || {})[step.i];
    var cum = runningTotal(step.i - 1) + line.dose;

    var actualInput = el("input", { type: "number", step: "0.001", class: "bench-actual", placeholder: line.dose.toFixed(3), inputmode: "decimal" });
    actualInput.value = actual !== undefined ? actual : "";

    return el("div", { class: "bench-body" }, [
      el("p", { class: "bench-step", text: "Material " + (step.i + 1) + " of " + (batch.plan || []).length }),
      el("h2", { class: "bench-name" }, [
        document.createTextNode(line.name),
        line.isDiluted ? el("span", { class: "tag dil", text: "dilution" }) : null
      ]),
      line.family ? el("p", { class: "bench-family", text: line.family }) : null,
      el("div", { class: "bench-number" }, [
        el("span", { class: "big", text: (cumulative ? cum : line.dose).toFixed(3) }),
        el("span", { class: "unit", text: "g" })
      ]),
      el("p", { class: "bench-hint", text: cumulative
        ? "Scale should read " + cum.toFixed(3) + " g  (adding " + line.dose.toFixed(3) + " g)"
        : "Tare the scale, then add " + line.dose.toFixed(3) + " g" }),
      el("label", { class: "bench-actual-wrap" }, [
        document.createTextNode("Actual weight (optional)"),
        actualInput
      ]),
      el("button", {
        type: "button",
        class: "bench-confirm" + (actual !== undefined ? " again" : ""),
        text: actual !== undefined ? "Weighed ✓ — next" : "Weighed — next",
        onclick: function () {
          var w = Store.clone(batch.weighed || {});
          w[step.i] = actualInput.value === "" ? line.dose : parseFloat(actualInput.value);
          Store.updateBatch(batch.id, { weighed: w });
          batch = Store.getBatch(batch.id);
          index++;
          build();
        }
      })
    ]);
  }

  function renderDone() {
    var totalTarget = (batch.plan || []).reduce(function (s, l) { return s + l.dose; }, 0);
    var totalActual = runningTotal(9e9);
    var drift = totalActual - totalTarget;

    return el("div", { class: "bench-body" }, [
      el("h2", { class: "bench-name", text: "Batch complete" }),
      el("p", { class: "bench-hint", text: batch.code + " · " + batch.formulaName }),
      el("div", { class: "stats" }, [
        el("div", { class: "stat" }, [el("div", { class: "k", text: "Target" }), el("div", { class: "v", text: totalTarget.toFixed(3) + " g" })]),
        el("div", { class: "stat" }, [el("div", { class: "k", text: "Actually weighed" }), el("div", { class: "v", text: totalActual.toFixed(3) + " g" })]),
        el("div", { class: "stat" + (Math.abs(drift) > totalTarget * 0.02 ? " highlight" : "") }, [
          el("div", { class: "k", text: "Drift" }),
          el("div", { class: "v", text: (drift >= 0 ? "+" : "") + drift.toFixed(3) + " g" })
        ])
      ]),
      el("p", { class: "bench-hint", text: "Let it macerate, then come back and note how it smells." }),
      el("button", { type: "button", class: "bench-confirm", text: "Back to batch", onclick: close })
    ]);
  }

  document.addEventListener("keydown", function (e) {
    if (!overlay) return;
    if (e.key === "Escape") close();
  });

  return { start: start, close: close };
})();

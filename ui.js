"use strict";

/* Shared UI helpers: DOM building, tabs, modal, toast.
 * Everything builds nodes rather than HTML strings, so user text can never
 * become markup. */

var UI = (function () {

  function el(tag, props, children) {
    var node = document.createElement(tag);
    var p = props || {};
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      if (v === null || v === undefined) return;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k === "value") node.value = v;
      else if (typeof v === "function" && k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    });
    [].concat(children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function td(child, cls) { return el("td", { class: cls }, child); }
  function th(text, cls) { return el("th", { scope: "col", class: cls, text: text }); }

  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }

  function num(v) {
    var n = parseFloat(v);
    return Number.isFinite(n) ? n : NaN;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
    if (isNaN(d)) return iso;
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function relativeDays(n) {
    if (n === null || n === undefined) return "";
    if (n > 1) return "in " + n + " days";
    if (n === 1) return "tomorrow";
    if (n === 0) return "today";
    if (n === -1) return "1 day ago";
    return Math.abs(n) + " days ago";
  }

  function empty(message, actionLabel, onAction) {
    return el("div", { class: "empty" }, [
      el("p", { text: message }),
      actionLabel ? el("button", { type: "button", class: "primary", text: actionLabel, onclick: onAction }) : null
    ]);
  }

  function field(labelText, input, hint) {
    return el("label", null, [
      document.createTextNode(labelText),
      input,
      hint ? el("small", { text: hint }) : null
    ]);
  }

  function input(props) { return el("input", props); }
  function textarea(props) { return el("textarea", props); }

  /* ---------------- tabs ---------------- */

  var tabHandlers = {};

  function showTab(name) {
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
      var on = btn.getAttribute("data-tab") === name;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll("[data-panel]").forEach(function (panel) {
      panel.hidden = panel.getAttribute("data-panel") !== name;
    });
    try { location.hash = name; } catch (e) { /* ignore */ }
    if (tabHandlers[name]) tabHandlers[name]();
  }

  function onTabShow(name, fn) { tabHandlers[name] = fn; }

  function initTabs(defaultTab) {
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () { showTab(btn.getAttribute("data-tab")); });
    });
    var fromHash = (location.hash || "").replace("#", "");
    var valid = !!document.querySelector('[data-panel="' + fromHash + '"]');
    showTab(valid ? fromHash : defaultTab);
  }

  /* ---------------- modal ---------------- */

  var modalEl = null;

  function closeModal() {
    if (modalEl && modalEl.parentNode) modalEl.parentNode.removeChild(modalEl);
    modalEl = null;
    document.body.classList.remove("modal-open");
  }

  /* fields: [{key, label, type, value, hint, options, rows, required}]
   * onSubmit(values) — return false to keep the modal open. */
  function modal(title, fields, onSubmit, submitLabel) {
    closeModal();

    var inputs = {};
    var body = fields.map(function (f) {
      var node;
      if (f.type === "textarea") {
        node = el("textarea", { rows: f.rows || 3, placeholder: f.placeholder || "" });
        node.value = f.value || "";
      } else if (f.type === "select") {
        node = el("select", null, (f.options || []).map(function (o) {
          return el("option", { value: o.value, text: o.label });
        }));
        node.value = f.value || "";
      } else {
        node = el("input", { type: f.type || "text", step: f.step, min: f.min, placeholder: f.placeholder || "" });
        node.value = f.value != null ? f.value : "";
      }
      inputs[f.key] = node;
      return f.type === "static"
        ? el("div", { class: "static-note" }, [el("strong", { text: f.label }), el("div", { text: f.value })])
        : field(f.label, node, f.hint);
    });

    var form = el("form", { class: "modal-form" }, body.concat([
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "ghost", text: "Cancel", onclick: closeModal }),
        el("button", { type: "submit", class: "primary", text: submitLabel || "Save" })
      ])
    ]));

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var values = {};
      Object.keys(inputs).forEach(function (k) { values[k] = inputs[k].value; });
      var missing = fields.filter(function (f) { return f.required && !String(values[f.key] || "").trim(); });
      if (missing.length) {
        inputs[missing[0].key].focus();
        toast("“" + missing[0].label + "” is required.", "warn");
        return;
      }
      if (onSubmit(values) !== false) closeModal();
    });

    modalEl = el("div", { class: "modal-backdrop", onclick: function (e) { if (e.target === modalEl) closeModal(); } }, [
      el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title }, [
        el("h3", { text: title }),
        form
      ])
    ]);

    document.body.appendChild(modalEl);
    document.body.classList.add("modal-open");
    var first = form.querySelector("input, textarea, select");
    if (first) first.focus();
    return modalEl;
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modalEl) closeModal();
  });

  /* ---------------- toast ---------------- */

  var toastTimer = null;

  function toast(message, kind) {
    var host = document.getElementById("toastHost");
    if (!host) return;
    clear(host);
    host.appendChild(el("div", { class: "toast " + (kind || "ok"), text: message }));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { clear(host); }, 3600);
  }

  function confirmDanger(message) { return window.confirm(message); }

  function download(content, filename, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var link = el("a", { href: url, download: filename });
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  return {
    el: el, td: td, th: th, clear: clear, num: num,
    fmtDate: fmtDate, relativeDays: relativeDays,
    empty: empty, field: field, input: input, textarea: textarea,
    initTabs: initTabs, showTab: showTab, onTabShow: onTabShow,
    modal: modal, closeModal: closeModal,
    toast: toast, confirmDanger: confirmDanger, download: download
  };
})();

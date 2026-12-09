/* Maharashtra Times Swasthya Sangam 2027 — Summit page tickets (index.html #tickets).

   Flow (same shape as the Shaam-e-Awadh ticket modal, on this event's live APIs):
     1. Cards: each `.plan[data-ticket]` carries its product code (data-pcode)
        and a fixed struck-through price (data-was). The selling price is read
        live from get-product-details, and the features, popular badge and
        sold-out flag from the public products API (both via js/payment.js).
        A stepper / number field sets how many passes (no upper limit) and shows the total.
     2. Every "Book your pass" button (cards, header, hero, sticky bar) opens
        the dialog. Step 1 "Details" is the live EventHub form
        "maharashtra-s-health-register" (EventFormRenderer, mobile OTP).
     3. Step 2 "Payment": pick the pass and quantity, review the GST-inclusive
        total, then
          Pay        → the details are saved, the price is re-checked, a signed
                       payload is requested and POSTed to the payment gateway.
          Pay later  → the details are saved with payment_status "pay_later"
                       and the team follows up.
     4. On return from the gateway a status dialog shows success, failure or
        pending; failure/pending offer "Try again" with the form prefilled.

   No GRX funnel or Meta pixel for this event. */
(function () {
  "use strict";

  var cards = document.querySelectorAll(".plan[data-ticket]");
  var dlg = document.getElementById("ticket-dialog");
  var statusDlg = document.getElementById("ticket-status-dialog");
  if (!cards.length || !dlg || !statusDlg || !window.MTPay) return;

  var PAY = window.MTPay;
  var inr = PAY.inr;
  var ENV = PAY.env.raw;
  var FORM_CODE = "maharashtra-s-health-register";
  var CHECKOUT_KEY = "mt_health_ticket_checkout";
  // Any whole number of passes of at least 1; there is no upper limit.
  function toQty(value) {
    var n = Math.floor(Number(value));
    return n >= 1 ? n : 1;
  }

  function fill(root, key, text) {
    var node = root.querySelector('[data-fill="' + key + '"]');
    if (node) node.textContent = text;
  }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ── Tickets: live price per product code ─────────────────── */
  var tickets = {};
  var order = [];
  cards.forEach(function (card) {
    var id = card.getAttribute("data-ticket");
    order.push(id);
    tickets[id] = {
      id: id,
      code: card.getAttribute("data-pcode"),
      name: card.querySelector(".plan-name").textContent.trim(),
      was: Number(card.getAttribute("data-was")) || 0,
      card: card,
      product: null,
      soldOut: false,
      qty: 1,
    };
  });

  function renderCard(t, typing) {
    var box = t.card.querySelector("[data-price-box]");
    var buy = t.card.querySelector("[data-open-ticket]");
    var p = t.product;
    box.textContent = "";
    buy.disabled = !p || t.soldOut;
    buy.textContent = t.soldOut ? "Sold out" : "Buy Tickets";

    if (!p) {
      box.appendChild(el("span", "plan-loading", "Price unavailable right now. Please refresh the page."));
      t.card.querySelector("[data-total]").textContent = "—";
    } else {
      if (t.was > p.base) {
        var del = el("del");
        del.appendChild(el("span", "sr-only", "Original price "));
        del.appendChild(document.createTextNode(inr(t.was)));
        box.appendChild(del);
        box.appendChild(document.createTextNode(" "));
      }
      var strong = el("strong", null, inr(p.base));
      strong.appendChild(el("small", null, " + GST"));
      box.appendChild(strong);
      if (t.was > p.base) box.appendChild(el("span", "plan-save", "Save " + inr(t.was - p.base) + " per pass"));
      t.card.querySelector("[data-total]").textContent = inr(p.base * t.qty);
    }

    // while the visitor is typing the field keeps what they typed
    if (!typing) t.card.querySelector(".qty-in").value = t.qty;
    t.card.querySelector('[data-qty="-1"]').disabled = t.qty <= 1;
  }

  order.forEach(function (id) {
    var t = tickets[id];
    renderCard(t);
    PAY.fetchProduct(t.code).catch(function () { return null; }).then(function (product) {
      t.product = product;
      renderCard(t);
      renderUpsell();
      if (dlg.open) renderPay();
    });
  });

  // Features, popular badge and sold-out flag come from the products API; the
  // upsell line is derived from them and from the live prices.
  var upsell = document.querySelector("[data-upsell]");
  function renderUpsell() {
    if (!upsell || order.length < 2) return;
    var top = tickets[order[0]];
    var entry = tickets[order[1]];
    if (!top.product || !entry.product || top.product.base <= entry.product.base) return;
    var have = {};
    entry.card.querySelectorAll(".plan-list li").forEach(function (li) { have[li.textContent.trim().toLowerCase()] = true; });
    var extra = [];
    top.card.querySelectorAll(".plan-list li").forEach(function (li) {
      var text = li.textContent.trim();
      if (!have[text.toLowerCase()]) extra.push(text);
    });
    if (!extra.length) return;
    upsell.textContent = "Upgrade to the " + top.name + " for just " + inr(top.product.base - entry.product.base) +
      " more: " + extra.join(", ");
    upsell.hidden = false;
  }
  PAY.fetchCatalog().then(function (catalog) {
    order.forEach(function (id) {
      var item = catalog[tickets[id].code];
      if (!item) return;
      PAY.applyListing(tickets[id].card, item);
      tickets[id].soldOut = item.sold_out === true;
      renderCard(tickets[id]);
    });
    renderUpsell();
  });

  cards.forEach(function (card) {
    var t = tickets[card.getAttribute("data-ticket")];
    card.addEventListener("input", function (event) {
      if (!event.target.classList.contains("qty-in")) return;
      if (Math.floor(Number(event.target.value)) >= 1) { t.qty = toQty(event.target.value); renderCard(t, true); }
    });
    card.addEventListener("change", function (event) {
      if (!event.target.classList.contains("qty-in")) return;
      t.qty = toQty(event.target.value);
      renderCard(t);
    });
    card.addEventListener("click", function (event) {
      var step = event.target.closest("[data-qty]");
      if (step) {
        t.qty = toQty(t.qty + Number(step.getAttribute("data-qty")));
        renderCard(t);
        return;
      }
      if (event.target.closest("[data-open-ticket]")) openTicket(t.id, t.qty);
    });
  });

  // Header, hero and sticky-bar "Book your pass" buttons: details first in the
  // dialog, then the pass and payment. They start on the popular pass.
  document.addEventListener("click", function (event) {
    var trigger = event.target.closest("[data-open-ticket]");
    if (!trigger || trigger.closest(".plan[data-ticket]")) return;
    event.preventDefault();
    var menu = document.querySelector("details.menu");
    if (menu) menu.removeAttribute("open");
    var open = order.filter(function (id) { return !tickets[id].soldOut; });
    var pick = open.filter(function (id) { return tickets[id].card.querySelector(".plan-badge"); })[0] || open[0] || order[0];
    openTicket(pick, tickets[pick].qty);
  });

  /* ── Dialog plumbing ──────────────────────────────────────── */
  var head = dlg.querySelector(".nom-head");
  var steps = dlg.querySelector(".stp");
  var views = {
    details: dlg.querySelector('[data-view="details"]'),
    pay: dlg.querySelector('[data-view="pay"]'),
    done: dlg.querySelector('[data-view="done"]'),
  };
  var form = views.details.querySelector("form");
  var fieldsEl = form.querySelector("[data-form-fields]");
  var formNote = form.querySelector(".nom-note");
  var payNote = views.pay.querySelector("[data-pay-note]");
  var payBtn = views.pay.querySelector("[data-pay]");
  var laterBtn = views.pay.querySelector("[data-later]");
  var qtyIn = views.pay.querySelector(".qty-in");
  var sel = { id: order[0], qty: 1 };
  var answers = null;     // validated form answers, kept while the user moves between steps
  var saved = null;       // { key, id } of the submission already stored for this pass + quantity

  function lock(on) { document.documentElement.classList.toggle("modal-open", on); }
  function anyOpen() { return dlg.open || statusDlg.open; }
  function show(d) {
    if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
    lock(true);
  }
  function hide(d) {
    if (typeof d.close === "function") d.close(); else d.removeAttribute("open");
    if (!anyOpen()) lock(false);
  }
  [dlg, statusDlg].forEach(function (d) {
    d.addEventListener("close", function () {
      if (!anyOpen()) lock(false);
      // a finished purchase starts clean the next time the dialog opens
      if (d === dlg && !views.done.hidden) { answers = null; saved = null; setView("details"); }
    });
    d.addEventListener("click", function (event) {
      if (event.target.closest("[data-close]")) return hide(d);
      var rect = d.getBoundingClientRect();
      if (event.target === d && (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom)) hide(d);
    });
  });

  function setView(name) {
    Object.keys(views).forEach(function (key) { views[key].hidden = key !== name; });
    head.hidden = name === "done";
    steps.hidden = name === "done";
    steps.querySelectorAll("li").forEach(function (li, i) {
      var on = (name === "details" && i === 0) || (name === "pay" && i === 1);
      li.classList.toggle("on", on);
      li.classList.toggle("done", name === "pay" && i === 0);
      if (on) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    dlg.scrollTop = 0;
  }

  /* ── Step 1: live EventHub form ───────────────────────────── */
  var formHandle = null;
  var formReady = null;
  function mountForm() {
    if (formReady) return formReady;
    if (!window.EventFormRenderer) {
      formNote.textContent = "The form could not be loaded. Please refresh the page.";
      return (formReady = Promise.resolve(null));
    }
    fieldsEl.textContent = "Loading form...";
    formReady = window.EventFormRenderer.mount(fieldsEl, FORM_CODE, {
      fetchBaseUrl: ENV.eventHubBaseURL ? ENV.eventHubBaseURL + "/forms/code" : undefined,
      submitBaseUrl: ENV.eventHubBaseURL ? ENV.eventHubBaseURL + "/form-submissions" : undefined,
      requireLogin: true,
    }).then(function (handle) {
      formHandle = handle;
      return handle;
    }).catch(function (error) {
      fieldsEl.textContent = "";
      formNote.textContent = (error && error.message) || "Unable to load the form. Please try again.";
      formReady = null; // let the next open retry
      return null;
    });
    return formReady;
  }

  // Clear a field's error as soon as it is edited.
  function clearFieldError(event) {
    var target = event.target;
    var id = (target.id || "").replace(/^efr-/, "") || target.name;
    var error = id && fieldsEl.querySelector("#efr-error-" + id);
    if (error && !error.hidden) { error.textContent = ""; error.hidden = true; }
    if (formNote.textContent) formNote.textContent = "";
  }
  fieldsEl.addEventListener("input", clearFieldError);
  fieldsEl.addEventListener("change", clearFieldError);

  // Restore answers after a failed/pending payment so "Try again" is prefilled.
  // The phone field is left to the renderer's own OTP state.
  function prefill(values) {
    if (!values) return;
    Object.keys(values).forEach(function (key) {
      var value = values[key];
      if (Array.isArray(value)) {
        value.forEach(function (item) {
          var box = fieldsEl.querySelector('input[type="checkbox"][name="' + key + '"][value="' + item + '"]');
          if (box && !box.checked) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); }
        });
        return;
      }
      var control = fieldsEl.querySelector("#efr-" + key);
      if (!control || control.type === "tel") return;
      if (control.type === "checkbox") control.checked = value === true || value === "true";
      else if (!control.value) control.value = value;
      control.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function openTicket(id, qty) {
    sel = { id: tickets[id] ? id : order[0], qty: toQty(qty) };
    formNote.textContent = "";
    payNote.textContent = "";
    setView(answers ? "pay" : "details");
    if (answers) renderPay();
    show(dlg);
    mountForm();
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    formNote.textContent = "";
    if (!formHandle) {
      formNote.textContent = "The form is still loading. Please wait and try again.";
      return;
    }
    var result = formHandle.collect();
    if (result.firstError) {
      formNote.textContent = result.firstError.message || "Please check the highlighted fields.";
      if (result.firstError.control) result.firstError.control.focus();
      return;
    }
    answers = result.answers;
    renderPay();
    setView("pay");
  });

  /* ── Step 2: pass, quantity and totals ────────────────────── */
  function renderPay(typing) {
    var t = tickets[sel.id];
    var p = t.product;
    order.forEach(function (id) {
      var radio = views.pay.querySelector('input[name="tk-pass"][value="' + id + '"]');
      var price = views.pay.querySelector('[data-opt-price="' + id + '"]');
      radio.checked = id === sel.id;
      radio.disabled = !tickets[id].product || tickets[id].soldOut;
      price.textContent = tickets[id].soldOut ? "Sold out"
        : tickets[id].product ? inr(tickets[id].product.base) + " + GST" : "Unavailable";
    });
    if (!typing) qtyIn.value = sel.qty;
    views.pay.querySelector('[data-dqty="-1"]').disabled = sel.qty <= 1;

    fill(views.pay, "pass", t.name + " × " + sel.qty);
    fill(views.pay, "ratelabel", "Price (" + sel.qty + " × " + (p ? inr(p.base) : "—") + ")");
    fill(views.pay, "subtotal", p ? inr(p.base * sel.qty) : "—");
    fill(views.pay, "gstlabel", p && p.base ? "GST (" + Math.round(p.gst / p.base * 100) + "%)" : "GST");
    fill(views.pay, "gst", p ? inr(p.gst * sel.qty) : "—");
    fill(views.pay, "total", p ? inr(p.total * sel.qty) : "—");
    payBtn.textContent = p ? "Pay " + inr(p.total * sel.qty) : "Price unavailable";
    payBtn.disabled = laterBtn.disabled = !p || t.soldOut;
  }

  views.pay.addEventListener("change", function (event) {
    if (event.target.name !== "tk-pass") return;
    sel.id = event.target.value;
    payNote.textContent = "";
    renderPay();
  });
  qtyIn.addEventListener("input", function () {
    if (Math.floor(Number(qtyIn.value)) >= 1) { sel.qty = toQty(qtyIn.value); payNote.textContent = ""; renderPay(true); }
  });
  qtyIn.addEventListener("change", function () { sel.qty = toQty(qtyIn.value); renderPay(); });
  views.pay.addEventListener("click", function (event) {
    var step = event.target.closest("[data-dqty]");
    if (step) {
      sel.qty = toQty(sel.qty + Number(step.getAttribute("data-dqty")));
      payNote.textContent = "";
      renderPay();
    }
  });
  views.pay.querySelector("[data-back]").addEventListener("click", function () { setView("details"); });

  function setBusy(busy) {
    if (busy) dlg.setAttribute("data-busy", ""); else dlg.removeAttribute("data-busy");
    views.pay.querySelectorAll(".nom-actions button").forEach(function (b) { b.disabled = busy; });
    if (!busy) renderPay();
  }

  /* Save the details once per pass + quantity (the Back button must not create
     duplicates); the extra answers tell the team what was chosen. */
  function saveDetails(paymentStatus) {
    var t = tickets[sel.id];
    var key = sel.id + "×" + sel.qty + "×" + paymentStatus;
    if (saved && saved.key === key) return Promise.resolve(saved.id);
    return formHandle.submit({
      ticket_pass: t.name,
      ticket_product_code: t.code,
      ticket_quantity: sel.qty,
      ticket_amount_incl_gst: t.product ? t.product.total * sel.qty : "",
      payment_status: paymentStatus,
    }).then(function (response) {
      var id = (response && response.data && response.data.submission_id) ||
        (response && (response.submission_id || response.id || response._id)) || "";
      saved = { key: key, id: id };
      return id;
    });
  }

  payBtn.addEventListener("click", function () {
    var t = tickets[sel.id];
    if (!t.product || !formHandle || !answers) return;
    payNote.textContent = "";
    setBusy(true);
    payBtn.textContent = "Processing...";
    var unitTotal = t.product.total;
    saveDetails("payment_initiated").then(function (submissionId) {
      return PAY.startPayment({
        code: t.code,
        quantity: sel.qty,
        expectedUnitTotal: unitTotal,
        name: answers.full_name,
        email: answers.email,
        phone: answers.phone_number,
        submissionId: submissionId,
        storageKey: CHECKOUT_KEY,
        checkout: {
          id: t.id,
          name: t.name,
          quantity: sel.qty,
          productCode: t.code,
          amount: unitTotal * sel.qty,
          answers: answers,
        },
      });
    }).catch(function (error) {
      if (error && error.product) { t.product = error.product; renderCard(t); }
      setBusy(false);
      payNote.textContent = (error && error.message) ||
        "We could not start the payment. Please try again or choose Pay Later.";
    });
  });

  laterBtn.addEventListener("click", function () {
    var t = tickets[sel.id];
    if (!formHandle || !answers) return;
    payNote.textContent = "";
    setBusy(true);
    laterBtn.textContent = "Saving...";
    saveDetails("pay_later").then(function () {
      var first = String(answers.full_name || "").trim().split(/\s+/)[0] || "there";
      var done = views.done;
      done.querySelector(".conf-tick").className = "conf-tick";
      fill(done, "title", "Thank you, " + first + "!");
      fill(done, "copy", "Your details for " + sel.qty + " × " + t.name + " (" + inr(t.product.total * sel.qty) +
        " incl. GST) are saved. Our team will contact you shortly with payment instructions.");
      setView("done");
      done.querySelector(".conf-done").focus();
    }).catch(function (error) {
      payNote.textContent = (error && error.message) || "We could not save your details. Please try again.";
    }).then(function () {
      laterBtn.textContent = "Pay later";
      setBusy(false);
    });
  });

  /* ── Return from the gateway ──────────────────────────────── */
  function handlePaymentReturn() {
    var result = PAY.readReturn();
    if (!result) return;
    var checkout = PAY.readCheckout(CHECKOUT_KEY) || {};
    var byCode = order.map(function (id) { return tickets[id]; }).filter(function (t) { return t.code === result.code; })[0];
    var label = (checkout.quantity ? checkout.quantity + " × " : "") + (checkout.name || (byCode && byCode.name) || "your pass");
    var tick = statusDlg.querySelector(".conf-tick");
    var retry = statusDlg.querySelector("[data-retry]");
    tick.className = "conf-tick" + (result.status === "success" ? "" : " is-" + result.status);
    retry.hidden = result.status === "success";

    if (result.status === "success") {
      fill(statusDlg, "title", "Payment successful");
      fill(statusDlg, "copy", "Your payment for " + label + " is complete" +
        (checkout.amount ? " (" + inr(checkout.amount) + ")" : "") +
        (result.reference ? ". Reference: " + result.reference : "") +
        ". Our team will be in touch with your ticket details.");
      PAY.writeCheckout(CHECKOUT_KEY, null);
    } else if (result.status === "failure") {
      fill(statusDlg, "title", "Payment failed");
      fill(statusDlg, "copy", "Your payment for " + label + " could not be completed. Please try again.");
    } else {
      fill(statusDlg, "title", "Payment pending");
      fill(statusDlg, "copy", "Your payment for " + label + " is being processed. We will notify you once it is confirmed.");
    }
    show(statusDlg);
    (retry.hidden ? statusDlg.querySelector(".conf-done") : retry).focus();

    // "Try again" starts from the details step: the reload wiped the saved submission.
    retry.onclick = function () {
      hide(statusDlg);
      answers = null;
      saved = null;
      openTicket(checkout.id, checkout.quantity);
      mountForm().then(function () { prefill(checkout.answers); });
    };
  }
  handlePaymentReturn();
})();

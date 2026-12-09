/* Maharashtra Times Swasthya Sangam 2027 — shared payment helpers.

   Used by js/tickets.js (Summit) and js/nomination.js (Awards). Exposes
   window.MTPay:
     env            { langapiBase, gatewayBase, merchantCode } from js/config.js
     inr(n)         "₹1,23,456"
     fetchProduct   live price of a product code (get-product-details)
     fetchCatalog / applyListing   features, badge and sold-out flag from the public products API
     startPayment   re-checks the price, asks langapi for a signed payload and
                    POSTs it to the payment gateway (the page is left)
     read/writeCheckout  what the return from the gateway needs, kept in
                    sessionStorage because the redirect wipes the page

   Prices are never hardcoded; the product codes live on the cards in the HTML. */
(function () {
  "use strict";

  var IS_PROD_ENV = String(window.isProdEnv) === "true";
  var ENV = (window.constants && window.constants.envDetails &&
    window.constants.envDetails[IS_PROD_ENV ? "production" : "testing"]) || {};
  var PAYMENT = (ENV.paymentConfig && ENV.paymentConfig.mt_health) || {};

  var env = {
    raw: ENV,
    langapiBase: PAYMENT.langapiBaseURL || ENV.langapiBaseURL || "",
    gatewayBase: PAYMENT.apiBaseURL || ENV.apiBaseURL || "",
    merchantCode: PAYMENT.merchantKey || PAYMENT.mcode || ENV.merchantKey || "",
  };

  var RETURN_PARAMS = ["status", "paymentStatus", "payment_status", "paymentReferenceID",
    "paymentReferenceId", "payment_reference_id", "pcode", "productCode", "ccode", "amount"];

  function inr(n) { return "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN"); }

  function phoneDigits(value) { return String(value || "").replace(/\D/g, "").slice(-10); }

  /* The API answers errors with HTTP 200 (E007), so the body is validated. */
  function fetchProduct(code) {
    if (!code || !env.langapiBase) return Promise.reject(new Error("Payment is not configured."));
    var url = env.langapiBase + "/payment/get-product-details?pcode=" + encodeURIComponent(code) +
      "&mcode=" + encodeURIComponent(env.merchantCode);
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).then(function (data) {
      var details = data && (data.data || data);
      var total = Number(details && (details._sale_price != null ? details._sale_price : details.final_billing_amount));
      if (!details || details.product_code !== code || details.currency !== "INR" || !(total > 0)) {
        throw new Error("Price unavailable.");
      }
      var base = Number(details._sale_price_without_gst) || Number(details.product_amount_without_gst) || 0;
      return {
        code: code,
        productName: details.product_name || "",
        base: base,
        list: Number(details.product_amount_without_gst) || base,
        gst: Number(details._gst_amount) || Math.max(0, total - base),
        total: total,
        couponCode: String(details._coupon_code || "").trim(),
      };
    });
  }

  /* The event's public products (features, badge, sold-out flag) keyed by
     product code. Cards keep the copy written in the HTML until this answers,
     and keep it for any product the API does not list. */
  var catalogPromise = null;
  function fetchCatalog() {
    if (catalogPromise) return catalogPromise;
    var base = ENV.eventHubBaseURL;
    var eventId = String(window.mtEventId || "");
    if (!base || !eventId) return (catalogPromise = Promise.resolve({}));
    catalogPromise = fetch(base + "/events/" + encodeURIComponent(eventId) + "/products", { headers: { Accept: "application/json" } })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      }).then(function (payload) {
        var map = {};
        ((payload && payload.data) || []).forEach(function (item) { if (item && item.product_code) map[item.product_code] = item; });
        return map;
      }).catch(function () { return {}; });
    return catalogPromise;
  }

  /* Writes a catalog entry onto a `.plan` card: feature list and popular badge. */
  function applyListing(card, item) {
    if (!card || !item) return;
    var list = card.querySelector(".plan-list");
    if (list && Array.isArray(item.features) && item.features.length) {
      list.textContent = "";
      item.features.forEach(function (feature) {
        var li = document.createElement("li");
        li.textContent = feature;
        list.appendChild(li);
      });
    }
    var badge = card.querySelector(".plan-badge");
    if (item.is_featured) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "plan-badge";
        card.insertBefore(badge, card.firstChild);
      }
      badge.textContent = item.badge_text || "Most Popular";
    } else if (badge) {
      badge.remove();
    }
  }

  function readCheckout(key) {
    try { return JSON.parse(sessionStorage.getItem(key) || "null"); } catch (error) { return null; }
  }
  function writeCheckout(key, value) {
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch (error) {}
  }

  /* URL the gateway sends the visitor back to, e.g. index.html?status=success&pcode=… */
  function returnUrl(status, code) {
    var url = new URL(window.location.href);
    RETURN_PARAMS.forEach(function (key) { url.searchParams.delete(key); });
    url.hash = "";
    url.searchParams.set("status", status);
    url.searchParams.set("pcode", code);
    return url.toString();
  }

  /* Reads the payment result off the URL after the gateway redirect and cleans
     the URL. Returns null when the visit is not a payment return. */
  function readReturn() {
    var params = new URLSearchParams(window.location.search);
    var raw = String(params.get("paymentStatus") || params.get("payment_status") || params.get("status") || "").toLowerCase();
    var status = ["paid", "success", "successful"].indexOf(raw) > -1 ? "success"
      : ["pending", "processing"].indexOf(raw) > -1 ? "pending"
      : ["failed", "failure", "cancelled", "canceled"].indexOf(raw) > -1 ? "failure" : "";
    if (!status) return null;
    var result = {
      status: status,
      reference: params.get("paymentReferenceID") || params.get("paymentReferenceId") || params.get("payment_reference_id") || "",
      code: params.get("productCode") || params.get("pcode") || "",
    };
    try {
      var url = new URL(window.location.href);
      RETURN_PARAMS.forEach(function (key) { url.searchParams.delete(key); });
      window.history.replaceState({}, document.title, url.toString());
    } catch (error) {}
    return result;
  }

  function trackingParams() {
    var params = new URLSearchParams(window.location.search);
    return {
      acq_source: params.get("acqsource") || params.get("acq_source") || params.get("utm_source") || "",
      acq_sub_source: params.get("acqsubsource") || params.get("acq_sub_source") || params.get("utm_medium") || "",
    };
  }

  function submitToGateway(signed) {
    var form = document.createElement("form");
    form.method = "POST";
    form.action = env.gatewayBase + "/pay";
    form.style.display = "none";
    Object.keys(signed).forEach(function (key) {
      var input = document.createElement("input");
      input.type = "hidden";
      input.name = key;
      input.value = typeof signed[key] === "object" ? JSON.stringify(signed[key]) : String(signed[key]);
      form.appendChild(input);
    });
    document.body.appendChild(form);
    form.submit();
  }

  /* o: { code, quantity, expectedUnitTotal, name, email, phone, submissionId,
          storageKey, checkout }
     Rejects with a readable Error (error.product is set when the price moved). */
  function startPayment(o) {
    if (!env.langapiBase || !env.gatewayBase || !env.merchantCode) {
      return Promise.reject(new Error("Payment service is not configured. Please choose Pay Later."));
    }
    return fetchProduct(o.code).then(function (product) {
      if (o.expectedUnitTotal != null && product.total !== o.expectedUnitTotal) {
        var changed = new Error("The price has changed. Please review the new total and tap Pay again.");
        changed.product = product;
        throw changed;
      }
      var payload = {
        first_name: o.name || "Customer",
        pcode: product.code,
        mcode: env.merchantCode,
        surl: returnUrl("success", product.code),
        furl: returnUrl("failure", product.code),
        purl: returnUrl("pending", product.code),
        email: o.email || "",
        phone: phoneDigits(o.phone),
        product_code: product.code,
        si: 0,
        quantity: o.quantity || 1,
        udf: trackingParams(),
        type: "standard",
        submission_id: o.submissionId || "",
        hostname: "sptree",
        miscellaneous: {},
      };
      if (product.couponCode) payload.ccode = product.couponCode;
      if (o.storageKey) writeCheckout(o.storageKey, o.checkout || null);
      return fetch(env.langapiBase + "/payment/generate-payment-payload", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
    }).then(function (response) {
      if (!response.ok) throw new Error("Unable to start payment. Please try again.");
      return response.json();
    }).then(function (signed) {
      if (!signed || typeof signed !== "object") throw new Error("Payment service returned an invalid response.");
      submitToGateway(signed);
    });
  }

  window.MTPay = {
    env: env,
    inr: inr,
    phoneDigits: phoneDigits,
    fetchProduct: fetchProduct,
    fetchCatalog: fetchCatalog,
    applyListing: applyListing,
    startPayment: startPayment,
    readReturn: readReturn,
    readCheckout: readCheckout,
    writeCheckout: writeCheckout,
  };
})();

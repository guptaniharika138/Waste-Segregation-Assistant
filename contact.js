"use strict";
// Contact form: client-side validation with clear messages, then POST /api/contact.
// The server validates again (never trust the browser).
(function () {
  var form = document.getElementById("contactForm");
  if (!form) return;

  var submitBtn = document.getElementById("submitBtn");
  var status = document.getElementById("formMessage");
  var messageBox = document.getElementById("message");
  var counter = document.getElementById("messageCount");
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // One rule per field; returns an error text or "" when the value is fine.
  var rules = {
    name: function (v) { return v.length < 2 ? "Please enter your name (at least 2 characters)." : v.length > 80 ? "Name is too long (80 characters maximum)." : ""; },
    email: function (v) { return !v ? "Please enter your email address." : (!EMAIL.test(v) || v.length > 120) ? "That email address does not look right. Example: name@example.com" : ""; },
    subject: function (v) { return v.length < 3 ? "Please enter a subject (at least 3 characters)." : v.length > 120 ? "Subject is too long (120 characters maximum)." : ""; },
    message: function (v) { return v.length < 10 ? "Please write a message of at least 10 characters." : v.length > 2000 ? "Message is too long (2000 characters maximum)." : ""; }
  };

  function field(name) { return form.elements[name]; }

  function showError(name, text) {
    var input = field(name);
    var box = document.getElementById(name + "Error");
    if (!input || !box) return;
    box.textContent = text;
    box.classList.toggle("is-visible", !!text);
    if (text) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  }

  function validateField(name) {
    var text = rules[name](field(name).value.trim());
    showError(name, text);
    return !text;
  }

  function setStatus(text, kind) {
    status.textContent = text;
    status.className = "form-status" + (kind ? " is-" + kind : "");
  }

  Object.keys(rules).forEach(function (name) {
    field(name).addEventListener("blur", function () { if (field(name).value !== "") validateField(name); });
    field(name).addEventListener("input", function () { if (field(name).getAttribute("aria-invalid")) validateField(name); });
  });
  messageBox.addEventListener("input", function () { counter.textContent = messageBox.value.length + " / 2000"; });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    setStatus("", "");

    var firstBad = null;
    Object.keys(rules).forEach(function (name) { if (!validateField(name) && !firstBad) firstBad = field(name); });
    if (firstBad) {
      setStatus("Please fix the highlighted fields and try again.", "error");
      firstBad.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Sending...";

    var payload = {};
    Object.keys(rules).forEach(function (name) { payload[name] = field(name).value.trim(); });

    fetch(window.wwApiUrl("/api/contact"), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        return response.json().catch(function () { return null; }).then(function (data) { return { ok: response.ok, status: response.status, data: data }; });
      })
      .then(function (result) {
        if (result.ok) {
          form.reset();
          counter.textContent = "0 / 2000";
          Object.keys(rules).forEach(function (name) { showError(name, ""); });
          setStatus("Thank you! Your message was saved. We will read it soon.", "success");
          return;
        }
        if (result.status === 400 && result.data && result.data.errors) {
          var first = null;
          Object.keys(result.data.errors).forEach(function (name) {
            showError(name, result.data.errors[name]);
            if (!first && field(name)) first = field(name);
          });
          setStatus("Please fix the highlighted fields and try again.", "error");
          if (first) first.focus();
          return;
        }
        setStatus((result.data && result.data.error) || "Something went wrong (server status " + result.status + "). Please try again.", "error");
      })
      .catch(function () {
        setStatus("Could not reach the WasteWise server, so your message was NOT sent. Start the backend (run \"npm start\" in the project folder) and try again.", "error");
      })
      .then(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit Message";
      });
  });
})();

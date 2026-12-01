"use strict";
// Mobile menu: below 850px the links collapse behind a "Menu" button.
// Without JavaScript the nav simply stays fully visible (progressive enhancement).
(function () {
  function init() {
    var nav = document.querySelector("nav.navbar");
    var button = nav && nav.querySelector(".nav-toggle");
    var links = nav && nav.querySelector(".nav-links");
    if (!nav || !button || !links) return;

    nav.classList.add("is-js");

    function setOpen(open) {
      nav.classList.toggle("is-open", open);
      button.setAttribute("aria-expanded", String(open));
      button.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      button.innerHTML = open ? "&#10005; Close" : "&#9776; Menu";
    }

    button.addEventListener("click", function () { setOpen(!nav.classList.contains("is-open")); });
    links.addEventListener("click", function (event) { if (event.target.closest("a")) setOpen(false); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && nav.classList.contains("is-open")) { setOpen(false); button.focus(); }
    });
    window.addEventListener("resize", function () { if (window.innerWidth > 850) setOpen(false); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

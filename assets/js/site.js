(function () {
  "use strict";

  var config = window.CAREER_TOOLBOX || {};
  var apps = config.apps || {};

  // App links: keep the destinations in site-data.js.
  document.querySelectorAll("[data-app-link]").forEach(function (link) {
    var key = link.getAttribute("data-app-link");
    var app = apps[key];
    if (app && app.url) {
      link.setAttribute("href", app.url);
    }
  });

  // Support email: one constant, with a clear placeholder state until confirmed.
  var email = config.contactEmail || "";
  var isPlaceholder = config.contactEmailIsPlaceholder === true;

  document.querySelectorAll("[data-contact-email]").forEach(function (slot) {
    slot.classList.toggle("is-placeholder", isPlaceholder);
    if (!email) {
      slot.textContent = "Support email not set yet";
      return;
    }
    if (isPlaceholder) {
      slot.textContent = email;
      return;
    }
    var link = document.createElement("a");
    link.href = "mailto:" + email;
    link.textContent = email;
    slot.textContent = "";
    slot.appendChild(link);
  });

  document.querySelectorAll("[data-contact-placeholder]").forEach(function (note) {
    note.hidden = !(isPlaceholder && email);
  });
})();

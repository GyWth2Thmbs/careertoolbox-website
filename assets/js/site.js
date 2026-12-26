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

  // Support email is rendered as a mailto link from the value in site-data.js.
  var email = config.contactEmail || "";

  document.querySelectorAll("[data-contact-email]").forEach(function (slot) {
    if (!email) {
      slot.textContent = "Support email not set yet";
      return;
    }
    var link = document.createElement("a");
    link.href = "mailto:" + email;
    link.textContent = email;
    slot.textContent = "";
    slot.appendChild(link);
  });
})();

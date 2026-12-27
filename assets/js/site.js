(function () {
  "use strict";

  var config = window.CAREER_TOOLBOX || {};
  var apps = config.apps || {};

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

  // Install panel: one dialog for all apps, filled from site-data.js.
  var panel = document.getElementById("install-panel");
  var opener = null;

  function appUrl(app) {
    return app && app.url ? app.url : "";
  }

  if (panel && typeof panel.showModal === "function") {
    var title = panel.querySelector("[data-install-title]");
    var art = panel.querySelector("[data-install-art]");
    var links = panel.querySelectorAll("[data-install-link]");
    var closeButton = panel.querySelector("[data-install-close]");

    var openPanel = function (button) {
      var app = apps[button.getAttribute("data-install-open")];
      var url = appUrl(app);
      if (!app || !url) return;
      opener = button;
      if (title) title.textContent = "Install " + app.name;
      if (art) {
        if (app.logo) art.setAttribute("src", app.logo);
        art.setAttribute("alt", app.logoAlt || "");
      }
      links.forEach(function (link) {
        link.setAttribute("href", url);
      });
      panel.showModal();
      if (closeButton) closeButton.focus();
    };

    document.querySelectorAll("[data-install-open]").forEach(function (button) {
      button.addEventListener("click", function () {
        openPanel(button);
      });
    });

    // The Close button and either app link close the panel.
    panel.querySelectorAll("[data-install-close], [data-install-link]").forEach(function (control) {
      control.addEventListener("click", function () {
        if (panel.open) panel.close();
      });
    });

    // Tapping the backdrop closes the panel. The inner wrapper holds the content,
    // so a click on the dialog element itself is a click outside.
    panel.addEventListener("click", function (event) {
      if (event.target === panel && panel.open) panel.close();
    });

    // Escape closes the dialog natively; restore focus to the button that opened it.
    panel.addEventListener("close", function () {
      if (opener && typeof opener.focus === "function") opener.focus();
      opener = null;
    });
  } else {
    // No dialog support: open the app directly in a new tab.
    document.querySelectorAll("[data-install-open]").forEach(function (button) {
      button.addEventListener("click", function () {
        var app = apps[button.getAttribute("data-install-open")];
        var url = appUrl(app);
        if (url) window.open(url, "_blank", "noopener");
      });
    });
  }
})();

/*
 * Career Toolbox website — the one file to edit when app links or the
 * support email change. The HTML has fallback hrefs so links still work
 * without JavaScript; site.js replaces them with the values below.
 */
window.CAREER_TOOLBOX = {
  apps: {
    hub: {
      name: "Career Toolbox Hub",
      url: "https://career-toolbox-hub.vercel.app"
    },
    hvac: {
      name: "Career Toolbox HVAC",
      url: "https://equipment-tracker-tau.vercel.app"
    },
    plumbing: {
      name: "Career Toolbox Plumbing",
      url: "https://plumbing-helper.vercel.app"
    },
    electrical: {
      name: "Career Toolbox Electrical",
      url: "https://electrician-helper.vercel.app"
    }
  },

  // PLACEHOLDER: Mav must confirm the real support address before launch.
  // While contactEmailIsPlaceholder is true, the site shows the address as
  // plain text (no mailto link) with a visible "placeholder" note.
  // When the real address is ready, set the email and change the flag to false.
  contactEmail: "support@placeholder.invalid",
  contactEmailIsPlaceholder: true
};

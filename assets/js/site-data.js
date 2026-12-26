/*
 * Career Toolbox website — the one file to edit when app links or the
 * support email change. The HTML has fallback hrefs so links still work
 * without JavaScript; site.js replaces them with the values below.
 */
window.CAREER_TOOLBOX = {
  apps: {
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

  // Support email confirmed by Career Toolbox Apps. Set contactEmailIsPlaceholder to true
  // only if the address must be temporarily shown as plain text.
  contactEmail: "support@careertoolboxapps.com",
  contactEmailIsPlaceholder: false
};

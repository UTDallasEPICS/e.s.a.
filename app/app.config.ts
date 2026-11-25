// EPICS lives at UT Dallas, so the one accent is UTD orange ("comet", defined in
// assets/css/main.css) on true neutral greys rather than Nuxt UI's stock green
// on slate, which read as a template.
export default defineAppConfig({
  ui: {
    colors: {
      primary: 'comet',
      neutral: 'neutral',
    },
  },
})

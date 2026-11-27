// Wraps app.json so the private Firebase file comes from an EAS secret in cloud builds and from the project root locally.
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});

// Wraps app.json so the private Firebase file comes from an EAS secret in cloud builds and from the project root locally.
const { appEnvironment } = require('./scripts/release/app-environment.cjs');
module.exports = ({ config }) => ({
  ...appEnvironment(config, process.env),
  android: {
    ...appEnvironment(config, process.env).android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});

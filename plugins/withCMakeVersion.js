const { withAppBuildGradle } = require('@expo/config-plugins');

const withCMakeVersion = (config, cmakeVersion = '3.31.6') => {
  return withAppBuildGradle(config, (modConfig) => {
    if (!modConfig.modResults.contents.includes('cmake {')) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        /androidResources\s*\{[\s\S]*?\}/,
        (match) => `${match}
    externalNativeBuild {
        cmake {
            version "${cmakeVersion}"
        }
    }`
      );
    }
    return modConfig;
  });
};

module.exports = withCMakeVersion;

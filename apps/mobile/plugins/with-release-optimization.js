// Keep native release optimization in Expo config so clean prebuilds and EAS
// builds use identical settings. No changes to debug builds or signing.
const { withGradleProperties } = require('expo/config-plugins');

module.exports = function withReleaseOptimization(config) {
  return withGradleProperties(config, (config) => {
    const properties = {
      'android.enableMinifyInReleaseBuilds': 'true',
      'android.enableShrinkResourcesInReleaseBuilds': 'true',
    };
    config.modResults = config.modResults.filter(
      (entry) => entry.type !== 'property' || !Object.hasOwn(properties, entry.key),
    );
    for (const [key, value] of Object.entries(properties)) {
      config.modResults.push({ type: 'property', key, value });
    }
    return config;
  });
};

// Lets the home screen widgets be made smaller than their first size.
// react-native-android-widget has no option for this, so this adds it to the
// generated provider XML after all other mods have run.
const { withFinalizedMod } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

module.exports = function withWidgetMinResize(
  config,
  { widgets = [], minResizeWidth, minResizeHeight } = {},
) {
  return withFinalizedMod(config, [
    "android",
    (config) => {
      const xmlDir = path.join(
        config.modRequest.platformProjectRoot,
        "app/src/main/res/xml",
      );
      const namespace =
        'xmlns:android="http://schemas.android.com/apk/res/android"';
      for (const name of widgets) {
        const file = path.join(
          xmlDir,
          `widgetprovider_${name.toLowerCase()}.xml`,
        );
        const xml = fs.readFileSync(file, "utf8");
        if (!xml.includes("minResizeWidth")) {
          fs.writeFileSync(
            file,
            xml.replace(
              namespace,
              `${namespace}\n    android:minResizeWidth="${minResizeWidth}"\n    android:minResizeHeight="${minResizeHeight}"`,
            ),
          );
        }
      }
      return config;
    },
  ]);
};

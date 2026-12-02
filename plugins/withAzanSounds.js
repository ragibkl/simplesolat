// Copies the azan recordings (assets/azan/azan_*.mp3) into Android's res/raw,
// where notification channels can use them as their sound (notifee refers to
// them by name), and keeps them through resource shrinking: nothing in the
// code references them, so the shrinker would otherwise drop them.
const { withDangerousMod } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

module.exports = function withAzanSounds(config) {
  return withDangerousMod(config, [
    "android",
    (config) => {
      const src = path.join(config.modRequest.projectRoot, "assets/azan");
      const raw = path.join(
        config.modRequest.platformProjectRoot,
        "app/src/main/res/raw",
      );
      fs.mkdirSync(raw, { recursive: true });
      const files = fs
        .readdirSync(src)
        .filter((f) => /^azan_[a-z0-9_]+\.mp3$/.test(f));
      for (const file of files) {
        fs.copyFileSync(path.join(src, file), path.join(raw, file));
      }
      fs.writeFileSync(
        path.join(raw, "keep_azan.xml"),
        '<?xml version="1.0" encoding="utf-8"?>\n' +
          '<resources xmlns:tools="http://schemas.android.com/tools"\n' +
          '    tools:keep="@raw/azan_*" />\n',
      );
      return config;
    },
  ]);
};

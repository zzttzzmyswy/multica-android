// Multica DOCX-preview asset config plugin for Android.
//
// The generated apps/mobile/android/ tree is gitignored (Expo convention), so
// jszip.min.js and docx-preview.min.js (the offline DOCX renderer loaded by
// DocxAttachmentPreview via file:///android_asset/) must be injected at
// prebuild time from devDependencies. Idempotent: re-runs overwrite the same
// two assets cleanly.
const { withDangerousMod } = require("@expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const ASSETS = [
  {
    pkg: "jszip",
    rel: ["node_modules", "jszip", "dist", "jszip.min.js"],
    dest: "jszip.min.js",
  },
  {
    pkg: "docx-preview",
    rel: ["node_modules", "docx-preview", "dist", "docx-preview.min.js"],
    dest: "docx-preview.min.js",
  },
];

function withDocxAsset(config) {
  return withDangerousMod(config, [
    "android",
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const assetsDir = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "assets",
      );
      fs.mkdirSync(assetsDir, { recursive: true });

      for (const asset of ASSETS) {
        const from = path.join(projectRoot, ...asset.rel);
        if (!fs.existsSync(from)) {
          throw new Error(
            `Missing ${asset.pkg} runtime: expected ${from} (pnpm install pulls it as a devDependency).`,
          );
        }
        fs.copyFileSync(from, path.join(assetsDir, asset.dest));
      }
      return config;
    },
  ]);
}

module.exports = withDocxAsset;

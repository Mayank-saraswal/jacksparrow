const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

// Runtime imports of the shared, platform-neutral memory contract must also
// resolve in native exports. Keep the web app and its dependencies out of Metro.
const config = getDefaultConfig(__dirname);
config.watchFolders = [
  ...config.watchFolders,
  path.resolve(__dirname, "../src/lib"),
];

module.exports = config;

const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const RemoveEmptyScriptsPlugin = require('webpack-remove-empty-scripts');
const { ROOT, SRC_ROOT, createBaseConfig } = require('./webpack.base');
const {
  EXTENSION_INLINE_ALL,
  CSS_ENTRIES,
  EXTRA_CSS_ENTRIES,
  ICON_DIR_REGEX,
  iconRules,
} = require('./webpack.css');

const base = createBaseConfig();

const EXTENSION_CSS_ENTRIES = {
  ...Object.fromEntries(
    Object.entries(CSS_ENTRIES).map(([name, filePath]) => [`capture/css/${name}`, filePath])
  ),
  ...EXTRA_CSS_ENTRIES,
};

module.exports = {
  ...base,
  entry: {
    'content-script': path.join(SRC_ROOT, 'Capture/js/content-script.js'),
    panel: path.join(SRC_ROOT, 'Capture/js/panel.js'),
    popup: path.join(SRC_ROOT, 'Popup/js/popup.js'),
    ...EXTENSION_CSS_ENTRIES,
  },
  output: {
    path: path.join(ROOT, 'output/extension'),
    filename: '[name].js',
    publicPath: '',
    clean: true,
  },
  module: {
    rules: [
      // For the extension, inline non-icon images referenced from CSS (e.g. modal-backdrop.svg)
      // so text-injected <style> tags work on any host page without relative-URL 404s.
      ...base.module.rules.map((rule) =>
        rule.exclude === ICON_DIR_REGEX ? { ...rule, type: 'asset/inline', generator: undefined } : rule
      ),
      ...iconRules({ inlineLimitBytes: EXTENSION_INLINE_ALL }),
    ],
  },
  plugins: [
    new RemoveEmptyScriptsPlugin(),
    new MiniCssExtractPlugin({
      filename: '[name].css',
      chunkFilename: '[name].css',
    }),
    new CopyPlugin({
      patterns: [
        {
          from: path.join(SRC_ROOT, 'Capture/images'),
          to: 'capture/images/[name][ext]',
          globOptions: {
            ignore: ['**/icons/**'],
          },
        },
        {
          from: path.join(SRC_ROOT, 'manifest.json'),
          to: 'manifest.json',
        },
        {
          from: path.join(SRC_ROOT, 'Capture/panel.html'),
          to: 'panel.html',
        },
        {
          from: path.join(SRC_ROOT, 'Popup/popup.html'),
          to: 'popup.html',
        },
      ],
    }),
  ],
};

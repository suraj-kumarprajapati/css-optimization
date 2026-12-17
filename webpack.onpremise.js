const path = require('path');
const zlib = require('zlib');
const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');
const CompressionPlugin = require('compression-webpack-plugin');
const RemoveEmptyScriptsPlugin = require('webpack-remove-empty-scripts');
const { WebpackManifestPlugin } = require('webpack-manifest-plugin');
const { ROOT, SRC_ROOT, createBaseConfig } = require('./webpack.base');
const {
  ON_PREMISE_ICON_INLINE_LIMIT_BYTES,
  CSS_ENTRIES,
  iconRules,
} = require('./webpack.css');

const CDN_URL = 'http://localhost:8080';
const COMPRESSIBLE_ASSETS_REGEX = /\.(css|svg|json|js|html)$/i;
const base = createBaseConfig();

module.exports = {
  ...base,
  entry: {
    'onprem-loader': path.join(SRC_ROOT, 'Capture/js/onprem-loader.js'),
    'onprem-panel': path.join(SRC_ROOT, 'Capture/js/onprem-panel.js'),
    ...CSS_ENTRIES,
  },
  output: {
    path: path.join(ROOT, 'output/onpremise'),
    filename: '[name].js',
    publicPath: `${CDN_URL}/`,
    clean: true,
  },
  optimization: {
    minimize: true,
    minimizer: [new CssMinimizerPlugin()],
  },
  module: {
    rules: [
      ...base.module.rules,
      ...iconRules({ inlineLimitBytes: ON_PREMISE_ICON_INLINE_LIMIT_BYTES }),
    ],
  },
  plugins: [
    new webpack.DefinePlugin({
      BUILD_CDN_URL: JSON.stringify(CDN_URL),
    }),
    new RemoveEmptyScriptsPlugin(),
    new MiniCssExtractPlugin({
      filename: 'assets/[name].[contenthash:8].css',
      chunkFilename: 'assets/[name].[contenthash:8].css',
    }),
    new CopyPlugin({
      patterns: [
        {
          from: path.join(SRC_ROOT, 'Capture/onprem-panel.html'),
          to: 'onprem-panel.html',
        },
        {
          from: path.join(ROOT, 'test-host/index.html'),
          to: path.join(ROOT, 'output/onpremise-host/index.html'),
        },
      ],
    }),
    new WebpackManifestPlugin({
      fileName: 'asset-manifest.json',
      publicPath: '',
      filter: (file) => !/\.(gz|br)$/i.test(file.path),
      generate: (_seed, files) => {
        const manifest = {};
        for (const file of files) {
          const baseName = path.basename(file.path);
          const logicalName = baseName.replace(/\.[0-9a-f]{8}(\.[^.]+)$/i, '$1');
          manifest[logicalName] = file.path;
        }
        return manifest;
      },
    }),
    new CompressionPlugin({
      filename: '[path][base].gz',
      algorithm: 'gzip',
      test: COMPRESSIBLE_ASSETS_REGEX,
      threshold: 0,
      minRatio: 0.9,
    }),
    new CompressionPlugin({
      filename: '[path][base].br',
      algorithm: 'brotliCompress',
      test: COMPRESSIBLE_ASSETS_REGEX,
      compressionOptions: {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        },
      },
      threshold: 0,
      minRatio: 0.9,
    }),
  ],
};

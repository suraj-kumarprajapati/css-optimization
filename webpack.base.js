const path = require('path');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const { ICON_DIR_REGEX } = require('./webpack.css');

const ROOT = path.resolve(__dirname);
const SRC_ROOT = path.join(ROOT, 'src');

function createBaseConfig() {
  return {
    mode: 'production',
    devtool: false,
    optimization: {
      minimize: false,
    },
    resolve: {
      extensions: ['.js'],
    },
    performance: {
      hints: false,
    },
    module: {
      rules: [
        {
          test: /\.css$/i,
          use: [
            MiniCssExtractPlugin.loader,
            {
              loader: 'css-loader',
              options: {
                url: true,
              },
            },
          ],
        },
        {
          test: /\.(png|jpe?g|gif|webp|svg)$/i,
          exclude: ICON_DIR_REGEX,
          type: 'asset/resource',
          generator: {
            filename: 'assets/[name].[contenthash:8][ext]',
          },
        },
      ],
    },
  };
}

module.exports = {
  ROOT,
  SRC_ROOT,
  createBaseConfig,
};

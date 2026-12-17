const path = require('path');
const svgToMiniDataURI = require('mini-svg-data-uri');

const ROOT = path.resolve(__dirname);
const SRC_ROOT = path.join(ROOT, 'src');

/**
 * On-premise inline threshold: SVGs <= 2 KB are URL-encoded into CSS;
 * larger images are emitted as hashed immutable files under assets/icons/.
 */
const ON_PREMISE_ICON_INLINE_LIMIT_BYTES = 2 * 1024;

/**
 * Extension inline threshold: inline all CSS-referenced icons so no external
 * network requests or cross-origin host-page issues occur.
 */
const EXTENSION_INLINE_ALL = Infinity;

/**
 * Core logical CSS entries shared between on-premise and extension builds.
 */
const CSS_ENTRIES = {
  shadow: path.join(SRC_ROOT, 'Capture/css/shadow.css'),
  'shadow-reset': path.join(SRC_ROOT, 'Capture/css/shadow-reset.css'),
  panel: path.join(SRC_ROOT, 'Capture/css/panel.css'),
  'main-page': path.join(SRC_ROOT, 'Capture/css/main-page.css'),
  ckeditor5: path.join(SRC_ROOT, 'Capture/css/ckeditor5.css'),
};

/**
 * Additional standalone CSS files in kepler-repro (Authoring, Playback, Popup)
 * processed through the same webpack CSS pipeline.
 */
const EXTRA_CSS_ENTRIES = {
  'authoring/css/style': path.join(SRC_ROOT, 'Authoring/css/style.css'),
  'playback/css/keplerng-page': path.join(SRC_ROOT, 'Playback/css/keplerng-page.css'),
  'popup/css/popup': path.join(SRC_ROOT, 'Popup/css/popup.css'),
};

const ICON_DIR_REGEX = /[\\/]src[\\/].*[\\/]images[\\/]icons[\\/]/i;

/**
 * Creates webpack asset rules for icons under src/<module>/images/icons/.
 * Splits SVG and raster rules so mini-svg-data-uri is only applied to SVGs.
 *
 * @param {{ inlineLimitBytes: number }} options
 * @returns {import('webpack').RuleSetRule[]}
 */
function iconRules({ inlineLimitBytes }) {
  return [
    {
      test: /\.svg$/i,
      include: ICON_DIR_REGEX,
      type: 'asset',
      parser: {
        dataUrlCondition: {
          maxSize: inlineLimitBytes,
        },
      },
      generator: {
        filename: 'assets/icons/[name].[contenthash:8][ext]',
        dataUrl(content) {
          return svgToMiniDataURI(content.toString('utf8'));
        },
      },
    },
    {
      test: /\.(png|jpe?g|gif|webp)$/i,
      include: ICON_DIR_REGEX,
      type: 'asset',
      parser: {
        dataUrlCondition: {
          // On-prem never base64-inlines raster images; extension (Infinity) inlines everything
          maxSize: inlineLimitBytes === Infinity ? Infinity : 0,
        },
      },
      generator: {
        filename: 'assets/icons/[name].[contenthash:8][ext]',
      },
    },
  ];
}

module.exports = {
  ON_PREMISE_ICON_INLINE_LIMIT_BYTES,
  EXTENSION_INLINE_ALL,
  CSS_ENTRIES,
  EXTRA_CSS_ENTRIES,
  ICON_DIR_REGEX,
  iconRules,
};

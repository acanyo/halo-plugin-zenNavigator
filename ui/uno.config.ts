import presetHaloDesignTokens from '@halo-dev/design-tokens/unocss'
import { defineConfig, presetWind4, transformerCompileClass } from 'unocss'

const haloDesignTokens = presetHaloDesignTokens({ preset: 'wind4' })

export default defineConfig({
  presets: [
    presetWind4({
      dark: {
        dark: '[data-theme="dark"]',
      },
      preflights: {
        reset: false,
        theme: false,
        property: false,
      },
      variablePrefix: 'zen-navigator-',
    }),
    {
      ...haloDesignTokens,
      preflights: [],
    },
  ],
  outputToCssLayers: {
    cssLayerName: (layer) =>
      layer === 'default'
        ? 'halo-plugins.ZenNavigator'
        : `halo-plugins.ZenNavigator.${layer}`,
  },
  transformers: [transformerCompileClass()],
})

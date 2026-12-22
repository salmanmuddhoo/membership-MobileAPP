// Written by scripts/make-opening-art.py: do not edit by hand.
//
// Each layer of the emblem and where it sits, as left, top, width and
// height in fractions of the canvas assets/splash-icon.png is drawn on.
import type { ImageSourcePropType } from 'react-native';

export type Layer = { source: ImageSourcePropType; at: [number, number, number, number] };

export const LAYERS: Record<'base' | 'leafLeft' | 'leafRight', Layer> = {
  base: { source: require('../../assets/opening/base.png'), at: [0.12988, 0.17871, 0.74023, 0.64258] },
  leafLeft: { source: require('../../assets/opening/leafLeft.png'), at: [0.44824, 0.28906, 0.06836, 0.17676] },
  leafRight: { source: require('../../assets/opening/leafRight.png'), at: [0.49707, 0.31934, 0.12012, 0.14648] },
};

// The rows of kernels, from the leaves up.
export const ROWS: Layer[] = [
  { source: require('../../assets/opening/row00.png'), at: [0.4873, 0.34082, 0.03223, 0.03418] },
  { source: require('../../assets/opening/row01.png'), at: [0.47852, 0.32812, 0.02734, 0.02246] },
  { source: require('../../assets/opening/row02.png'), at: [0.46777, 0.31055, 0.07812, 0.03809] },
  { source: require('../../assets/opening/row03.png'), at: [0.46484, 0.29395, 0.08008, 0.02344] },
  { source: require('../../assets/opening/row04.png'), at: [0.46582, 0.2793, 0.07812, 0.02148] },
  { source: require('../../assets/opening/row05.png'), at: [0.46777, 0.26367, 0.07422, 0.02148] },
  { source: require('../../assets/opening/row06.png'), at: [0.4707, 0.24707, 0.06836, 0.02246] },
  { source: require('../../assets/opening/row07.png'), at: [0.47559, 0.23438, 0.06055, 0.02051] },
  { source: require('../../assets/opening/row08.png'), at: [0.47852, 0.21973, 0.05469, 0.01953] },
  { source: require('../../assets/opening/row09.png'), at: [0.4834, 0.20801, 0.0459, 0.01758] },
  { source: require('../../assets/opening/row10.png'), at: [0.49414, 0.19824, 0.02539, 0.02441] },
];

// The stem's point, which the leaves turn about.
export const STEM = [0.50830, 0.46387] as const;

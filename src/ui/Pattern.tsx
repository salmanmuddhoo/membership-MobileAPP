// The eight-pointed star of Islamic geometry, in fine gold line, laid over
// the dark emerald surfaces (the welcome, the partners' banner).
// Two squares, one turned 45°: plain Views, so nothing to load and
// nothing to install. Decoration only: hidden from screen readers and
// never in the way of a touch.
import React from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { colors } from './theme';

// The opening's star and cross (scripts/make-opening-art.py), one star to a
// tile, in the size it is drawn for.
export const PATTERN_TILE = require('../../assets/opening/tile.png');
export const PATTERN_TILE_SIZE = 104;
const FADE = require('../../assets/opening/fade.png');
const CALM = require('../../assets/opening/calm.png');

// A soft clearing in the pattern behind words that sit on it. Goes first
// inside whatever holds them.
export function Clearing() {
  return <Image source={CALM} fadeDuration={0} resizeMode="stretch" style={styles.clearing} />;
}

// The same pattern the app opens on, still, behind the top of a page: it
// fills whatever holds it and goes out into the paper at the lower edge.
export function PaperPattern({ rows = 5 }: { rows?: number }) {
  const { width } = useWindowDimensions();
  const across = Math.ceil(width / 2 / PATTERN_TILE_SIZE + 0.5);
  const tiles = [];
  for (let y = 0; y < rows; y++) {
    for (let x = -across; x <= across; x++) {
      tiles.push(
        <Image
          key={`${x},${y}`}
          source={PATTERN_TILE}
          fadeDuration={0}
          style={[styles.tile, { left: width / 2 + (x - 0.5) * PATTERN_TILE_SIZE, top: (y - 0.35) * PATTERN_TILE_SIZE }]}
        />
      );
    }
  }
  return (
    <View
      style={styles.paper}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={[StyleSheet.absoluteFill, styles.paperTiles]}>{tiles}</View>
      <Image source={FADE} fadeDuration={0} resizeMode="stretch" style={styles.fade} />
    </View>
  );
}

type StarSpec = { size: number; top: number; right: number; opacity: number };

function Star({ size, top, right, opacity, stroke }: StarSpec & { stroke: number }) {
  // A square whose diagonal is the star's width.
  const side = size / Math.SQRT2;
  const square = { width: side, height: side, borderWidth: stroke, borderColor: colors.accent };
  return (
    <View style={[styles.star, { width: size, height: size, top, right, opacity }]}>
      <View style={[styles.square, square]} />
      <View style={[styles.square, square, { transform: [{ rotate: '45deg' }] }]} />
    </View>
  );
}

// A cluster, nested and offset, bleeding off the top right corner.
const CLUSTER: StarSpec[] = [
  { size: 260, top: -70, right: -80, opacity: 0.22 },
  { size: 190, top: -35, right: -45, opacity: 0.16 },
  { size: 120, top: 0, right: -10, opacity: 0.12 },
  { size: 86, top: 118, right: 128, opacity: 0.12 },
];

export function StarPattern({ scale = 1, stroke = 1.25 }: { scale?: number; stroke?: number }) {
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {CLUSTER.map((s, i) => (
        <Star
          key={i}
          size={s.size * scale}
          top={s.top * scale}
          right={s.right * scale}
          opacity={s.opacity}
          stroke={stroke}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  star: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  square: { position: 'absolute' },
  paper: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: colors.bg },
  paperTiles: { opacity: 0.55 },
  tile: { position: 'absolute', width: PATTERN_TILE_SIZE, height: PATTERN_TILE_SIZE },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: 110 },
  // The clearing is round and clear only in its middle, so it reaches well
  // past the words.
  clearing: { position: 'absolute', left: '-22%', top: '-55%', width: '144%', height: '210%' },
});

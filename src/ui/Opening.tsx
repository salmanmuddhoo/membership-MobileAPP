// The opening: the emblem on paper-white, a star-and-cross pattern
// spreading out behind it, and the maize folding shut and blooming — the
// leaves part, the kernels fill in from the bottom up, and it throws off
// sparks. Then it gives way to whatever the app has ready beneath it.
//
// Its first frame is the native splash exactly (same paper, same emblem,
// same size, same place), because the system's own splash can be only a
// colour and a picture: the pattern and the movement begin here. Once per
// start of the app, never on coming back to it; a touch skips it; and a
// phone set to reduce motion gets the emblem and the pattern, still.
//
// One clock drives everything, natively. Each movement is a track cut from
// it, its easing sampled into the interpolation, since the native driver
// takes no easing of its own.
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { LAYERS, ROWS, STEM, type Layer } from './opening-layers';
import { PATTERN_TILE, PATTERN_TILE_SIZE as TILE } from './Pattern';
import { colors } from './theme';

// The native splash's imageWidth (app.json): the canvas the layers sit on.
const CANVAS = 180;
const GROWN = 1.9;
const LENGTH_MS = 2400;
const STILL_MS = 900;
const LEAVE_MS = 320;

const spark = require('../../assets/opening/spark.png');
const glow = require('../../assets/opening/glow.png');
const calm = require('../../assets/opening/calm.png');

// --- the timeline, in milliseconds --------------------------------------------

type Move = { at: number; until: number; to: number; ease?: (t: number) => number };

const SMOOTH = Easing.inOut(Easing.cubic);
const OUT = Easing.out(Easing.cubic);
const SPRING = Easing.out(Easing.back(1.9));

function track(clock: Animated.Value, start: number, moves: Move[]) {
  const inputRange = [0];
  const outputRange = [start];
  let value = start;
  for (const { at, until, to, ease = SMOOTH } of moves) {
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      inputRange.push(at + ((until - at) * i) / steps);
      outputRange.push(value + (to - value) * ease(i / steps));
    }
    value = to;
  }
  return clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}
const degrees = (of: Animated.AnimatedInterpolation<number>) =>
  of.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });

const rowOpens = (i: number) => 690 + i * 62;
const BURST = 1400;

// Where the sparks fly: angle, reach, size and delay, scattered by
// rule rather than by chance, so the opening is the same every time.
const SPARKS = Array.from({ length: 22 }, (_, i) => {
  const turn = i * 137.5 * (Math.PI / 180); // the sunflower's angle
  const reach = 0.24 + ((i * 7) % 11) * 0.026;
  return {
    x: Math.cos(turn) * reach,
    y: Math.sin(turn) * reach * 0.92 - 0.03,
    size: [0.115, 0.06, 0.085, 0.045][i % 4],
    delay: ((i * 5) % 9) * 38,
    spin: i % 2 ? 70 : -70,
  };
});

// The middle of the cob, which the light comes from.
const COB = [0.504, 0.268] as const;

// --- the pieces ----------------------------------------------------------------

export function Opening({ ready, onShown }: { ready: boolean; onShown: () => void }) {
  const [clock] = useState(() => new Animated.Value(0));
  const [away] = useState(() => new Animated.Value(0));
  const [gone, setGone] = useState(false);
  // The clock has run out, or the person has touched the screen.
  const [over, setOver] = useState(false);
  const started = useRef(false);
  const loaded = useRef(0);

  const begin = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    onShown();
    const still = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
    if (still) {
      clock.setValue(LENGTH_MS);
      setTimeout(() => setOver(true), STILL_MS);
      return;
    }
    Animated.timing(clock, {
      toValue: LENGTH_MS,
      duration: LENGTH_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setOver(true);
    });
  }, [clock, onShown]);

  // The native splash stays until every layer can be drawn, or the emblem
  // would come apart for a moment; and never for long, whatever happens.
  const layerLoaded = useCallback(() => {
    loaded.current += 1;
    if (loaded.current === ROWS.length + 3) begin();
  }, [begin]);
  useEffect(() => {
    const t = setTimeout(begin, 1500);
    return () => clearTimeout(t);
  }, [begin]);

  useEffect(() => {
    if (!over || !ready) return;
    Animated.timing(away, { toValue: 1, duration: LEAVE_MS, easing: OUT, useNativeDriver: true }).start(() =>
      setGone(true)
    );
  }, [over, ready, away]);

  if (gone) return null;
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        styles.paper,
        { opacity: away.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
      ]}
      testID="opening"
    >
      {/* Mounted again once the app beneath is, so that its bar is not the one that shows. */}
      <StatusBar key={ready ? 'over-app' : 'alone'} style="dark" />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => setOver(true)}
        accessibilityRole="image"
        accessibilityLabel="Al Barakah, since 1998"
      >
        <Pattern clock={clock} />
        <View style={styles.middle}>
          <Emblem clock={clock} onLayer={layerLoaded} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

// Star and cross, a star behind the emblem's centre and the rest around it,
// each tile coming up in turn from there outwards.
function Pattern({ clock }: { clock: Animated.Value }) {
  const { width, height } = useWindowDimensions();
  const tiles = useMemo(() => {
    const across = Math.ceil(width / 2 / TILE + 0.5);
    const down = Math.ceil(height / 2 / TILE + 0.5);
    const far = Math.hypot(width, height) / 2;
    const all = [];
    for (let x = -across; x <= across; x++) {
      for (let y = -down; y <= down; y++) {
        const at = 180 + Math.min(1, (Math.hypot(x, y) * TILE) / far) * 820;
        all.push({
          key: `${x},${y}`,
          left: width / 2 + (x - 0.5) * TILE,
          top: height / 2 + (y - 0.5) * TILE,
          opacity: track(clock, 0, [{ at, until: at + 520, to: 1 }]),
        });
      }
    }
    return all;
  }, [clock, width, height]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.pattern]} pointerEvents="none">
      {tiles.map(({ key, ...at }) => (
        <Animated.Image key={key} source={PATTERN_TILE} style={[styles.tile, at]} fadeDuration={0} />
      ))}
    </View>
  );
}

function Emblem({ clock, onLayer }: { clock: Animated.Value; onLayer: () => void }) {
  const move = useMemo(
    () => ({
      grow: track(clock, 1, [{ at: 220, until: 1150, to: GROWN }]),
      calm: track(clock, 0, [{ at: 150, until: 600, to: 1 }]),
      leftTurn: degrees(
        track(clock, 0, [
          { at: 240, until: 560, to: 17 },
          { at: 600, until: 1250, to: 0, ease: SPRING },
        ])
      ),
      rightTurn: degrees(
        track(clock, 0, [
          { at: 240, until: 560, to: -30 },
          { at: 600, until: 1300, to: 0, ease: SPRING },
        ])
      ),
      leafSize: track(clock, 1, [
        { at: 240, until: 560, to: 0.72 },
        { at: 600, until: 1220, to: 1, ease: SPRING },
      ]),
      glow: track(clock, 0, [
        { at: 1050, until: BURST + 120, to: 0.95 },
        { at: BURST + 200, until: 2300, to: 0 },
      ]),
      glowSize: track(clock, 0.5, [{ at: 1050, until: 2300, to: 1.25, ease: OUT }]),
      rows: ROWS.map((_, i) => ({
        // Away from the top down, back from the bottom up.
        size: track(clock, 1, [
          { at: 230 + (ROWS.length - i) * 14, until: 380 + (ROWS.length - i) * 14, to: 0 },
          { at: rowOpens(i), until: rowOpens(i) + 330, to: 1, ease: SPRING },
        ]),
        twinkle: track(clock, 0, [
          { at: rowOpens(i) + 70, until: rowOpens(i) + 200, to: 1, ease: OUT },
          { at: rowOpens(i) + 210, until: rowOpens(i) + 460, to: 0 },
        ]),
      })),
      sparks: SPARKS.map(s => {
        const at = BURST + s.delay;
        return {
          x: track(clock, 0, [{ at, until: at + 620, to: s.x * CANVAS, ease: OUT }]),
          // Out with the burst, then a little down, as sparks fall.
          y: track(clock, 0, [
            { at, until: at + 460, to: s.y * CANVAS, ease: OUT },
            { at: at + 460, until: at + 700, to: (s.y + 0.035) * CANVAS, ease: Easing.in(Easing.quad) },
          ]),
          size: track(clock, 0, [
            { at, until: at + 230, to: 1, ease: OUT },
            { at: at + 330, until: at + 700, to: 0 },
          ]),
          turn: degrees(track(clock, 0, [{ at, until: at + 700, to: s.spin, ease: OUT }])),
        };
      }),
    }),
    [clock]
  );

  return (
    <Animated.View style={[styles.canvas, { transform: [{ scale: move.grow }] }]} pointerEvents="none">
      <Animated.Image source={calm} style={[styles.calm, { opacity: move.calm }]} fadeDuration={0} />
      <Animated.Image
        source={glow}
        style={[styles.glow, { opacity: move.glow, transform: [{ scale: move.glowSize }] }]}
        fadeDuration={0}
      />
      <Piece layer={LAYERS.base} onLoad={onLayer} />
      {ROWS.map((layer, i) => (
        <Piece key={i} layer={layer} onLoad={onLayer} style={{ transform: [{ scale: move.rows[i].size }] }} />
      ))}
      <Piece
        layer={LAYERS.leafLeft}
        onLoad={onLayer}
        about={STEM}
        style={{ transform: [{ rotate: move.leftTurn }, { scale: move.leafSize }] }}
      />
      <Piece
        layer={LAYERS.leafRight}
        onLoad={onLayer}
        about={STEM}
        style={{ transform: [{ rotate: move.rightTurn }, { scale: move.leafSize }] }}
      />
      {/* A glint on each row as it fills, one side and then the other. */}
      {ROWS.map(({ at: [x, y, w, h] }, i) => (
        <Animated.Image
          key={i}
          source={spark}
          fadeDuration={0}
          style={[
            styles.light,
            box(x + w * (i % 2 ? 0.86 : 0.14), y + h / 2, 0.075),
            { opacity: move.rows[i].twinkle, transform: [{ scale: move.rows[i].twinkle }] },
          ]}
        />
      ))}
      {SPARKS.map((s, i) => {
        const m = move.sparks[i];
        return (
          <Animated.Image
            key={i}
            source={spark}
            fadeDuration={0}
            style={[
              styles.light,
              box(COB[0], COB[1], s.size),
              { transform: [{ translateX: m.x }, { translateY: m.y }, { scale: m.size }, { rotate: m.turn }] },
            ]}
          />
        );
      })}
    </Animated.View>
  );
}

// A square of the canvas about a point, both in fractions of it.
function box(x: number, y: number, size: number) {
  return {
    left: (x - size / 2) * CANVAS,
    top: (y - size / 2) * CANVAS,
    width: size * CANVAS,
    height: size * CANVAS,
  };
}

function Piece({
  layer: { source, at: [x, y, w, h] },
  onLoad,
  about,
  style,
}: {
  layer: Layer;
  onLoad: () => void;
  // What it turns about, when not its own middle.
  about?: readonly [number, number];
  style?: React.ComponentProps<typeof Animated.Image>['style'];
}) {
  return (
    <Animated.Image
      source={source}
      onLoadEnd={onLoad}
      fadeDuration={0}
      style={[
        styles.light,
        { left: x * CANVAS, top: y * CANVAS, width: w * CANVAS, height: h * CANVAS },
        about ? { transformOrigin: [(about[0] - x) * CANVAS, (about[1] - y) * CANVAS, 0] } : null,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  paper: { backgroundColor: colors.bg, overflow: 'hidden' },
  pattern: { opacity: 0.72 },
  tile: { position: 'absolute', width: TILE, height: TILE },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  canvas: { width: CANVAS, height: CANVAS },
  calm: { position: 'absolute', ...box(0.5, 0.5, 1.3) },
  glow: { position: 'absolute', ...box(COB[0], COB[1], 0.62) },
  light: { position: 'absolute' },
});

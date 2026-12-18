/**
 * Ornek notun el yazisindan tek bir satiri cizer (tanitim ekrani icin).
 * Her zaman beyaz kagit ustunde durdugu icin murekkep rengi temadan bagimsizdir.
 */
import { useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';

import { sampleInkFor } from '@/lib/onboarding';

import { PAPER } from './theme';

const LINE_GAP = 64;

export function InkLine({ line, height = 44 }: { line: number; height?: number }) {
  const sampleInk = sampleInkFor();
  const { d, box } = useMemo(() => {
    const base = LINE_GAP * (3 + line);
    const paths: string[] = [];
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const raw of sampleInk.strokes) {
      const pts = raw.map((v) => v / sampleInk.scale);
      let ys = 0;
      for (let i = 1; i < pts.length; i += 2) ys += pts[i];
      const avg = ys / (pts.length / 2);
      if (avg < base - 52 || avg > base + 8) continue;
      let p = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i < pts.length; i += 2) {
        p += `L${pts[i]} ${pts[i + 1]}`;
        x0 = Math.min(x0, pts[i]);
        x1 = Math.max(x1, pts[i]);
        y0 = Math.min(y0, pts[i + 1]);
        y1 = Math.max(y1, pts[i + 1]);
      }
      paths.push(p);
    }
    return { d: paths.join(' '), box: { x: x0 - 6, y: y0 - 6, w: x1 - x0 + 12, h: y1 - y0 + 12 } };
  }, [line, sampleInk]);
  return (
    <Svg width={(height * box.w) / box.h} height={height} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} style={{ maxWidth: '100%' }}>
      <Path d={d} stroke={PAPER.ink} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * Kalemin yan tusu ve silgi ucu (Android). Bilgi yerel "HattStylus" modulunden
 * gelir (modules/hatt-stylus). Modul yoksa (iOS, Expo Go) hicbir sey olmaz.
 */
import { requireOptionalNativeModule } from 'expo';

export interface PenState {
  /** Yan tus basili. */
  button: boolean;
  /** Kalemin silgi ucu kullaniliyor. */
  eraser: boolean;
}

type StylusModule = {
  addListener: (event: 'onChange', cb: (s: PenState) => void) => { remove: () => void };
  state: () => PenState;
};

let mod: StylusModule | null | undefined;
function native(): StylusModule | null {
  if (mod === undefined) {
    try {
      mod = requireOptionalNativeModule<StylusModule>('HattStylus');
    } catch {
      mod = null;
    }
  }
  return mod;
}

export function subscribePen(cb: (s: PenState) => void): () => void {
  const m = native();
  if (!m) return () => {};
  try {
    const sub = m.addListener('onChange', (s) => cb({ button: !!s.button, eraser: !!s.eraser }));
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

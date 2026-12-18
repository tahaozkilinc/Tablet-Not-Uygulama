/**
 * Kalemin yan tusu ve silgi ucu (web): tarayicinin isaretci olaylarindan okunur.
 * W3C: yan tus = buttons & 2, silgi ucu = buttons & 32.
 * Olaylar yakalama asamasinda dinlenir; tuval kalemin degdigini gormeden once
 * durum guncellenmis olur.
 */
export interface PenState {
  button: boolean;
  eraser: boolean;
}

const listeners = new Set<(s: PenState) => void>();
let state: PenState = { button: false, eraser: false };
let installed = false;

function onPointer(e: PointerEvent) {
  if (e.pointerType !== 'pen') return;
  const leaving = e.type === 'pointercancel';
  const barrel = (e.buttons & 2) !== 0;
  const eraserTip = (e.buttons & 32) !== 0 || e.button === 5;
  // Uc degerken gelen olay tus bilgisini her cihazda dogru vermez; tusun birakildigi
  // havadayken (ya da kalem kalkinca) anlasilir. Kalem ekrana degmeden once havada
  // algilandigi icin durum o anda zaten bellidir.
  const touching = (e.buttons & 1) !== 0 && e.type !== 'pointerup';
  const next = {
    button: leaving ? false : touching && !barrel ? state.button : barrel,
    eraser: leaving ? false : touching && !eraserTip ? state.eraser : eraserTip,
  };
  if (next.button === state.button && next.eraser === state.eraser) return;
  state = next;
  listeners.forEach((l) => l(state));
}

export function subscribePen(cb: (s: PenState) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  if (!installed) {
    installed = true;
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) {
      document.addEventListener(type, onPointer, { capture: true, passive: true });
    }
    // Yan tusla dokunmak tarayicida sag tik sayilir; yazarken baglam menusu acilmasin.
    document.addEventListener('contextmenu', (e) => {
      if (state.button) e.preventDefault();
    }, { capture: true });
  }
  listeners.add(cb);
  return () => listeners.delete(cb);
}

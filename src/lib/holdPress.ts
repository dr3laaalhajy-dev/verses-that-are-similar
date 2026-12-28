/**
 * A press that lasts as long as the finger is on the screen, wherever it goes (the microphone of the chat, Composer.tsx).
 *
 * The end is heard on the window, for this finger alone: outside the button, or if the button lost the pointer, or with a second
 * finger, the press goes on. pointercancel ends it too: the system took the finger, and no lift will come after it.
 */
const CAPTURE = { capture: true };
type Win = Pick<Window, 'addEventListener' | 'removeEventListener'>;
interface Press { pointerId: number; currentTarget: { setPointerCapture?: (id: number) => void } }

/** Gives what stops listening, without an end. */
export function holdPress({ pointerId, currentTarget }: Press, onEnd: () => void, win: Win = window): () => void {
  // For a mouse that leaves the window. A pointer that is already gone throws
  try { currentTarget.setPointerCapture?.(pointerId); } catch { /* the window is enough */ }
  const forget = () => { win.removeEventListener('pointerup', end, CAPTURE); win.removeEventListener('pointercancel', end, CAPTURE); };
  function end(e: Event) {
    if ((e as PointerEvent).pointerId !== pointerId) return;
    forget();
    onEnd();
  }
  win.addEventListener('pointerup', end, CAPTURE);
  win.addEventListener('pointercancel', end, CAPTURE);
  return forget;
}

/**
 * For the ref of the button. A phone that begins a scroll, a "back" from the edge or a selection of text cancels the pointer with
 * the finger still down. touch-action does not stop all of them on an iPhone: only refusing the touch itself does. React listens to
 * touches passively, where nothing can be refused, so this is by hand. The click of a screen reader has no touch, and stays.
 */
export function refuseGestures(button: Pick<HTMLElement, 'addEventListener' | 'removeEventListener'> | null): (() => void) | undefined {
  if (!button) return undefined;
  const refuse = (e: Event) => { if (e.cancelable) e.preventDefault(); };
  const kinds = ['touchstart', 'touchmove'] as const;
  kinds.forEach((kind) => button.addEventListener(kind, refuse, { passive: false }));
  return () => kinds.forEach((kind) => button.removeEventListener(kind, refuse));
}

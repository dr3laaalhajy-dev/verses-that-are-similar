/**
 * Ends a recitation for good: no sound, no more events, no more download. The listeners go first,
 * because emptying the source fires an error event of its own.
 */
export function stopAyahAudio(audio: HTMLAudioElement | null): void {
  if (!audio) return;
  audio.onended = null;
  audio.ontimeupdate = null;
  audio.onerror = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

/**
 * What the Android app's web page lacks, done by MainActivity.java through window.AndroidBridge (since 1.0.5): the share sheet,
 * saving a picture, and the place of a notification that was pressed. In a browser nothing here does anything.
 */
const bridge = () => (typeof window === 'undefined' ? undefined : window.AndroidBridge);

const base64Of = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/** navigator.share and canShare for the page inside the app, so every share button works as in the browser. */
export function installAndroidShare(nav: Navigator = navigator): void {
  if (!bridge()?.share || typeof nav.share === 'function') return;
  const png = (data?: ShareData) => data?.files?.[0];
  const canShare = (data?: ShareData) => !data?.files?.length || (data.files.length === 1 && png(data)!.type === 'image/png');
  const share = async (data: ShareData = {}) => {
    if (!canShare(data)) throw new TypeError('Only one PNG picture can be shared');
    const file = png(data);
    const text = [data.text, data.url].filter((part, i, all) => part && !(i === 1 && all[0]?.includes(part))).join('\n');
    if (!bridge()?.share?.(text, file ? await base64Of(file) : '', file?.name ?? '')) throw new Error('The share sheet did not open');
  };
  Object.defineProperty(nav, 'canShare', { value: canShare, configurable: true });
  Object.defineProperty(nav, 'share', { value: share, configurable: true });
}

/** A picture (data: address) to the device. In the app: the gallery, or the share sheet on an old Android. */
export function savePicture(dataUrl: string, fileName: string): 'gallery' | 'shared' | 'downloaded' {
  const app = bridge();
  const base64 = dataUrl.split(',')[1] ?? '';
  if (app?.saveImage?.(base64, fileName)) return 'gallery';
  if (app?.share?.('', base64, fileName)) return 'shared';
  const link = document.createElement('a');
  link.download = fileName;
  link.href = dataUrl;
  link.click();
  return 'downloaded';
}

/** Opens the place of a pressed notification: the one that started the app, and those pressed while it is in the background. */
export function watchNotificationOpens(open: (route: string) => void): () => void {
  const take = () => {
    const route = bridge()?.takeNotificationRoute?.();
    if (route) open(route);
  };
  // After the first effects: the one that opens addresses (AppContext) listens by then
  const first = setTimeout(take, 0);
  window.addEventListener('androidNotificationOpened', take);
  return () => { clearTimeout(first); window.removeEventListener('androidNotificationOpened', take); };
}

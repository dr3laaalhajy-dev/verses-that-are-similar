/** The site's address for a link that leaves the app. Inside the Android app the page's own address is localhost, which opens nothing elsewhere. */
import { Capacitor } from '@capacitor/core';
import { NATIVE_API_ORIGIN } from './playerSession';

export const publicOrigin = (): string =>
  typeof window === 'undefined' || Capacitor.isNativePlatform() ? NATIVE_API_ORIGIN : window.location.origin;

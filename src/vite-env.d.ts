/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly PROD: boolean;
  readonly DEV: boolean;
  readonly MODE: string;
  readonly BASE_URL: string;
  [key: string]: any;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface AndroidBridgeInterface {
  requestNotificationPermission: () => void;
  disableNotifications?: () => void;
  getFcmToken?: () => void;
  isNotificationPermissionGranted?: () => boolean;
  /** Since 1.0.5 (src/lib/androidApp.ts). */
  takeNotificationRoute?: () => string;
  share?: (text: string, imageBase64: string, fileName: string) => boolean;
  saveImage?: (imageBase64: string, fileName: string) => boolean;
}

interface Window {
  AndroidBridge?: AndroidBridgeInterface;
}


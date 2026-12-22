export type AppDialogTone = 'default' | 'info' | 'success' | 'warning' | 'danger';

export interface AppDialogOptions {
  title?: string;
  tone?: AppDialogTone;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface AppDialogRequest {
  id: number;
  mode: 'alert' | 'confirm';
  title?: string;
  message: string;
  tone: AppDialogTone;
  confirmLabel?: string;
  cancelLabel?: string;
  resolve: (confirmed: boolean) => void;
}

type DialogListener = (active: AppDialogRequest | null) => void;

let nextDialogId = 1;
const dialogQueue: AppDialogRequest[] = [];
const listeners = new Set<DialogListener>();

const notifyListeners = () => {
  const current = dialogQueue[0] ?? null;
  listeners.forEach((listener) => listener(current));
};

export const subscribeAppDialogs = (listener: DialogListener): (() => void) => {
  listeners.add(listener);
  listener(dialogQueue[0] ?? null);
  return () => {
    listeners.delete(listener);
  };
};

export const resolveActiveAppDialog = (confirmed: boolean): void => {
  const current = dialogQueue.shift();
  if (current) {
    current.resolve(confirmed);
  }
  notifyListeners();
};

const enqueueDialog = (
  mode: 'alert' | 'confirm',
  message: string,
  options: AppDialogOptions = {}
): Promise<boolean> => {
  // Outside a browser DOM or mounted host, fall back safely without hanging forever.
  if (typeof document === 'undefined' || listeners.size === 0) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    dialogQueue.push({
      id: nextDialogId++,
      mode,
      title: options.title,
      message,
      tone: options.tone ?? (mode === 'confirm' ? 'warning' : 'info'),
      confirmLabel: options.confirmLabel,
      cancelLabel: options.cancelLabel,
      resolve,
    });
    if (dialogQueue.length === 1) {
      notifyListeners();
    }
  });
};

export const appAlert = async (
  message: string,
  options: AppDialogOptions = {}
): Promise<void> => {
  await enqueueDialog('alert', message, options);
};

export const appConfirm = (
  message: string,
  options: AppDialogOptions = {}
): Promise<boolean> => {
  return enqueueDialog('confirm', message, options);
};

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlobalModalWrapper, ModalButtonVariant, ModalType } from './GlobalModalWrapper';
import {
  AppDialogRequest,
  AppDialogTone,
  resolveActiveAppDialog,
  subscribeAppDialogs,
} from '../../lib/appDialog';

const toneToModalType = (tone: AppDialogTone): ModalType => {
  switch (tone) {
    case 'danger':
      return 'danger';
    case 'warning':
      return 'alert';
    case 'success':
      return 'success';
    case 'info':
    case 'default':
    default:
      return 'default';
  }
};

const toneToButtonVariant = (tone: AppDialogTone): ModalButtonVariant => {
  switch (tone) {
    case 'danger':
      return 'danger';
    case 'warning':
      return 'gold';
    case 'success':
    case 'info':
    case 'default':
    default:
      return 'primary';
  }
};

const defaultTitleForRequest = (req: AppDialogRequest): string => {
  if (req.title) return req.title;
  if (req.mode === 'confirm') return 'تأكيد الإجراء';
  if (req.tone === 'success') return 'تم بنجاح';
  if (req.tone === 'danger') return 'تعذّر إكمال الإجراء';
  return 'تنبيه';
};

/**
 * Global host rendering appAlert / appConfirm requests in the Settings-aligned modal style.
 */
export const AppDialogHost: React.FC = () => {
  const [active, setActive] = useState<AppDialogRequest | null>(null);

  useEffect(() => {
    return subscribeAppDialogs(setActive);
  }, []);

  if (!active || typeof document === 'undefined') return null;

  const isConfirm = active.mode === 'confirm';
  const modalType = toneToModalType(active.tone);
  const primaryVariant = toneToButtonVariant(active.tone);

  const modalNode = (
    <GlobalModalWrapper
      isOpen={true}
      onClose={() => resolveActiveAppDialog(false)}
      title={defaultTitleForRequest(active)}
      subtitle={active.message}
      type={modalType}
      zIndex={100020}
      closeOnBackdropClick={true}
      primaryAction={{
        label: active.confirmLabel || (isConfirm ? 'تأكيد' : 'حسناً'),
        variant: primaryVariant,
        onClick: () => resolveActiveAppDialog(true),
      }}
      secondaryAction={
        isConfirm
          ? {
              label: active.cancelLabel || 'إلغاء',
              variant: 'secondary',
              onClick: () => resolveActiveAppDialog(false),
            }
          : undefined
      }
    />
  );

  return createPortal(modalNode, document.body);
};

export default AppDialogHost;

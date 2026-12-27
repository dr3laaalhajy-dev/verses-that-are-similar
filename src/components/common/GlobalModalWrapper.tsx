import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Info,
  Loader2,
  Megaphone,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useBackLayer } from '../../lib/backLayers';
export type ModalType = 'default' | 'success' | 'alert' | 'danger' | 'invite';
export type ModalButtonVariant = 'primary' | 'gold' | 'danger' | 'secondary' | 'outline';

export interface ModalAction {
  label: string;
  onClick: () => void;
  variant?: ModalButtonVariant;
  disabled?: boolean;
  loading?: boolean;
}

export interface ModalButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: ModalButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
  fullWidth?: boolean;
}

/**
 * Unified button component matching SettingsView modal actions.
 */
export const ModalButton: React.FC<ModalButtonProps> = ({
  children,
  onClick,
  variant = 'primary',
  disabled = false,
  loading = false,
  type = 'button',
  className = '',
  fullWidth = false,
}) => {
  const getVariantClasses = () => {
    switch (variant) {
      case 'primary':
        return 'bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white active:scale-[0.98]';
      case 'gold':
        return 'bg-[#92400e] hover:bg-[#78350f] dark:bg-amber-600 dark:hover:bg-amber-500 text-white active:scale-[0.98]';
      case 'danger':
        return 'bg-[#b91c1c] hover:bg-[#991b1b] dark:bg-red-700 dark:hover:bg-red-600 text-white active:scale-[0.98]';
      case 'secondary':
        return 'bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#1c1917] border-[0.5px] border-[#e7e0cc] dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 dark:border-zinc-700 active:scale-[0.98]';
      case 'outline':
        return 'bg-transparent border border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#faf8f2] dark:hover:bg-zinc-800 active:scale-[0.98]';
      default:
        return 'bg-[#064e3b] hover:bg-[#065f46] text-white';
    }
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={`
        px-4 py-2.5 rounded-xl font-bold text-sm
        transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer
        disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100
        ${fullWidth ? 'w-full' : ''}
        ${getVariantClasses()}
        ${className}
      `}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
};

export interface GlobalModalWrapperProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  badge?: string;
  icon?: React.ReactNode;
  type?: ModalType;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  primaryAction?: ModalAction;
  secondaryAction?: ModalAction;
  maxWidthClass?: string;
  showCloseButton?: boolean;
  closeOnBackdropClick?: boolean;
  zIndex?: number;
  headerClassName?: string;
  headerContent?: React.ReactNode;
}

const MODAL_ICON_CONFIG: Record<ModalType, { boxClass: string; icon: React.ReactNode }> = {
  danger: {
    boxClass: 'bg-[#fef2f2] dark:bg-red-950/40 text-[#b91c1c] dark:text-red-300 border-[#fecaca] dark:border-red-800/40',
    icon: <AlertCircle className="w-6 h-6" strokeWidth={2.2} />,
  },
  alert: {
    boxClass: 'bg-[#fef3c7] dark:bg-amber-950/40 text-[#92400e] dark:text-amber-300 border-[#fde68a] dark:border-amber-700/40',
    icon: <AlertTriangle className="w-6 h-6" strokeWidth={2.2} />,
  },
  success: {
    boxClass: 'bg-[#ecfdf5] dark:bg-emerald-950/40 text-[#065f46] dark:text-emerald-300 border-[#a7f3d0] dark:border-emerald-700/40',
    icon: <Check className="w-6 h-6" strokeWidth={2.4} />,
  },
  invite: {
    boxClass: 'bg-[#faf8f2] dark:bg-[#064e3b]/20 text-[#064e3b] dark:text-emerald-300 border-[#e7e0cc] dark:border-emerald-700/40',
    icon: <Megaphone className="w-6 h-6" strokeWidth={2.1} />,
  },
  default: {
    boxClass: 'bg-[#faf8f2] dark:bg-zinc-800 text-[#064e3b] dark:text-emerald-300 border-[#e7e0cc] dark:border-zinc-700',
    icon: <Info className="w-6 h-6" strokeWidth={2.1} />,
  },
};

export const GlobalModalWrapper: React.FC<GlobalModalWrapperProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  badge,
  icon,
  type = 'default',
  children,
  footer,
  primaryAction,
  secondaryAction,
  maxWidthClass = 'max-w-md',
  showCloseButton = true,
  closeOnBackdropClick = true,
  zIndex = 1100,
  headerClassName = '',
  headerContent,
}) => {
  useBackLayer(isOpen, () => (showCloseButton ? onClose() : false));
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !showCloseButton) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showCloseButton, onClose]);

  if (!mounted || !isOpen) return null;

  const iconCfg = MODAL_ICON_CONFIG[type] ?? MODAL_ICON_CONFIG.default;
  const hasActions = Boolean(footer || primaryAction || secondaryAction);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
          style={{ zIndex }}
          dir="rtl"
          role="dialog"
          aria-modal="true"
          onClick={closeOnBackdropClick ? onClose : undefined}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', damping: 28, stiffness: 360 }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-center ${headerClassName}`}
          >
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer absolute top-4 left-4"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {headerContent && <div className="mb-3">{headerContent}</div>}

            {badge && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 mb-3 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[11px] font-bold text-[#78716c] dark:text-zinc-300">
                <span>{badge}</span>
              </div>
            )}

            <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto mb-3.5 ${iconCfg.boxClass}`}>
              {icon || iconCfg.icon}
            </div>

            {title && (
              <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100 leading-snug mb-1.5 px-4">
                {title}
              </h3>
            )}

            {subtitle && (
              <p className="text-xs sm:text-sm text-[#78716c] dark:text-zinc-400 leading-relaxed whitespace-pre-line">
                {subtitle}
              </p>
            )}

            {children && (
              <div className="mt-4 text-right text-sm text-[#1c1917] dark:text-zinc-200 leading-relaxed">
                {children}
              </div>
            )}

            {hasActions && (
              <div className="mt-5">
                {footer ? (
                  footer
                ) : (
                  <div className="flex items-center gap-2.5">
                    {primaryAction && (
                      <ModalButton
                        variant={primaryAction.variant || (type === 'danger' ? 'danger' : 'primary')}
                        onClick={primaryAction.onClick}
                        disabled={primaryAction.disabled}
                        loading={primaryAction.loading}
                        fullWidth
                        className="flex-1"
                      >
                        {primaryAction.label}
                      </ModalButton>
                    )}

                    {secondaryAction && (
                      <ModalButton
                        variant={secondaryAction.variant || 'secondary'}
                        onClick={secondaryAction.onClick}
                        disabled={secondaryAction.disabled}
                        loading={secondaryAction.loading}
                        fullWidth
                        className="flex-1"
                      >
                        {secondaryAction.label}
                      </ModalButton>
                    )}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default GlobalModalWrapper;

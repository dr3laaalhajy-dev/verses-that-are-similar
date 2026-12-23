import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock, UserPlus, User, AtSign, ArrowLeft, LogIn, Eye, EyeOff,
  ArrowRight, BookOpen, DoorOpen, MessageCircle, Loader2, RotateCcw, AlertTriangle
} from 'lucide-react';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { useApp } from '../../contexts/AppContext';
import { NewPasswordDialog } from './NewPasswordDialog';
import { GuideModal } from '../guide/GuideModal';
import { APP_GUIDE_TITLE, VISITOR_GUIDE_TOPIC_IDS } from '../../content/guide';
import { peekPendingRoomCode } from '../../lib/roomLink';
import { contactLinks, type ContactLink } from '../../constants/contact';
import { BRAND_BACKGROUND } from '../../constants/brandBackground';
import { useLoginCountdown, loginLockedText } from '../../lib/loginCountdown';

/** Shown under the terms checkbox when the form is sent without it. */
export const TERMS_REQUIRED_MESSAGE = 'وافق على الشروط وسياسة الخصوصية للمتابعة';

/** Background of the full-screen gate: shared with the privacy / terms header. */
const GATE_BACKGROUND = BRAND_BACKGROUND;

/** Full height (dvh where supported) with room for the notch and the home bar. */
const screenStyle = (top: string, bottom: string): React.CSSProperties => ({
  minHeight: '100dvh',
  paddingTop: `calc(env(safe-area-inset-top, 0px) + ${top})`,
  paddingBottom: `calc(env(safe-area-inset-bottom, 0px) + ${bottom})`,
});

const CONTACT_LINKS = contactLinks();

async function openContactLink(link: ContactLink) {
  if (link.href.startsWith('mailto:')) {
    window.location.href = link.href;
    return;
  }
  try {
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url: link.href, toolbarColor: '#064e3b' });
      return;
    }
  } catch {}
  window.open(link.href, '_blank', 'noopener,noreferrer');
}

/**
 * Shown over the app while no player is logged in (not in the admin screen):
 *   1. a welcome step: login, create account, the guide, privacy / terms, admin login;
 *   2. the login / register form (moved from MainLayout), with a way back to the welcome step.
 * Opening the form adds one history entry (same address and view), so the back button
 * (Android included) returns to the welcome step instead of leaving the app.
 */
export const WelcomeGate: React.FC = () => {
  const app = useApp();

  // Show/hide toggle for the player login/register password field (UI only).
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const isAuthModalOpen = !app.playerName && app.view !== 'admin';
  // Shown under the terms checkbox after a send without it; nothing is sent then.
  const [termsError, setTermsError] = useState(false);
  // Blocks a second send before the busy state reaches the button (fast double tap).
  const sendingRef = useRef(false);
  // After a 429 (too many wrong logins): seconds left, from the real clock; 0 when free again.
  const lockSecondsLeft = useLoginCountdown(app.loginRetryUntil, () => app.setLoginRetryUntil?.(null));
  const isLoginLocked = lockSecondsLeft > 0;

  // Hidden again whenever the form opens again or switches between login and register.
  useEffect(() => {
    setShowLoginPassword(false);
    setTermsError(false);
  }, [isAuthModalOpen, app.playerAuthMode]);

  const isRegisterMode = app.playerAuthMode === 'register';
  const isSending = Boolean(app.isRegistering);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingRef.current || isSending) return;
    if (!app.hasAgreedToPrivacy) {
      setTermsError(true);
      return;
    }
    setTermsError(false);
    setShowLoginPassword(false);
    sendingRef.current = true;
    try {
      await app.handlePlayerAuth(e);
    } finally {
      sendingRef.current = false;
    }
  };

  // The page behind does not scroll while the gate is open. An inline style (kept and put back)
  // and not the shared 'overflow-hidden' class, which other windows remove when they close.
  useEffect(() => {
    if (!isAuthModalOpen) return;
    const prevBody = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
    };
  }, [isAuthModalOpen]);

  const [step, setStep] = useState<'welcome' | 'form'>('welcome');
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  // True while the history entry added when the form opened is the current one.
  const formEntryRef = useRef(false);

  // Each time the gate opens (first visit, after logout) it starts on the welcome step.
  useEffect(() => {
    if (isAuthModalOpen) {
      setStep('welcome');
      formEntryRef.current = false;
    } else {
      setIsGuideOpen(false);
    }
  }, [isAuthModalOpen]);

  // Back (browser or Android) from the form returns to the welcome step; forward reopens it.
  useEffect(() => {
    if (!isAuthModalOpen) return;
    const onPop = (e: PopStateEvent) => {
      const toForm = e.state?.welcomeStep === 'form';
      formEntryRef.current = toForm;
      setStep(toForm ? 'form' : 'welcome');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isAuthModalOpen]);

  const openForm = (mode: 'login' | 'register') => {
    app.setPlayerAuthMode(mode);
    app.setRegistrationError(null);
    setStep('form');
    try {
      // Same address and view: only marks the form step for the back button.
      window.history.pushState({ ...(window.history.state || {}), welcomeStep: 'form' }, '', window.location.href);
      formEntryRef.current = true;
    } catch {
      formEntryRef.current = false;
    }
  };

  const backToWelcome = () => {
    if (formEntryRef.current) {
      window.history.back(); // the popstate listener shows the welcome step
    } else {
      setStep('welcome');
    }
  };

  const openPolicy = (tab: 'privacy' | 'terms') => {
    if (typeof app.openPrivacyModal === 'function') {
      app.openPrivacyModal(tab);
    } else {
      if (typeof app.setPrivacyModalInitialTab === 'function') app.setPrivacyModalInitialTab(tab);
      app.setShowPrivacyModal(true);
    }
  };

  // A room invite link opened before login (kept by fix-room-links, joined after login).
  const hasRoomInvite = isAuthModalOpen && !!peekPendingRoomCode();

  // "تواصل معنا": one link opens directly; several show a choice.
  const [showContactChoice, setShowContactChoice] = useState(false);
  const onContact = () => {
    if (CONTACT_LINKS.length === 1) void openContactLink(CONTACT_LINKS[0]);
    else setShowContactChoice((v) => !v);
  };

  return (
    <>
    {/* Login gate for a visitor: full screen, the welcome step then the form */}
    <AnimatePresence>
      {!app.playerName && app.view !== 'admin' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          dir="rtl"
          className="fixed inset-0 z-[1000] overflow-y-auto overscroll-contain text-white"
          style={GATE_BACKGROUND}
        >
          {step === 'welcome' ? (
          <motion.div
            key="welcome"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="min-h-screen w-full max-w-md mx-auto flex flex-col px-7"
            style={screenStyle('clamp(24px, 7.5vh, 64px)', '28px')}
          >
            <div className="flex flex-col items-center gap-3.5">
              <div className="w-24 h-24 rounded-[26px] bg-white flex items-center justify-center shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
                <img src="/logo.webp" className="w-16 h-16 object-contain" alt="شعار متين" />
              </div>
              <img src="/matin-title-light.webp" className="h-[66px] w-auto object-contain mt-1" alt="متين" />
              <p className="text-base font-semibold text-[#a7f3d0]">لعلوم القرآن الكريم</p>
            </div>

            <p className="mt-7 px-2 text-center text-base leading-[1.7] font-semibold text-[#d1fae5]">
              تحديات المتشابهات، والختمة، والأذكار، والمكتبة، في تطبيق واحد.
            </p>

            <div className="flex-grow min-h-6" />

            {hasRoomInvite && (
              <div className="mb-3 px-4 py-3 rounded-2xl bg-white/10 border border-white/15 text-[#ecfdf5] text-sm font-semibold leading-relaxed flex items-center gap-3 text-right">
                <DoorOpen className="w-5 h-5 shrink-0 text-[#6ee7b7]" />
                <span>لديك دعوة إلى غرفة تحدٍّ. سجّل الدخول أو أنشئ حساباً لتنضم إليها.</span>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => openForm('login')}
                className="h-14 rounded-2xl bg-[#f7f3e8] text-[#064e3b] text-lg font-extrabold flex items-center justify-center gap-2.5 shadow-[0_8px_20px_rgba(0,0,0,0.3)] active:scale-[0.98] transition-transform cursor-pointer"
              >
                <LogIn size={22} />
                <span>تسجيل الدخول</span>
              </button>
              <button
                type="button"
                onClick={() => openForm('register')}
                className="h-14 rounded-2xl border-[1.5px] border-white/55 bg-transparent text-white text-lg font-bold flex items-center justify-center gap-2.5 hover:bg-white/5 active:scale-[0.98] transition cursor-pointer"
              >
                <UserPlus size={22} />
                <span>إنشاء حساب جديد</span>
              </button>
              <div className="flex gap-2.5 mt-1">
                <button
                  type="button"
                  onClick={() => setIsGuideOpen(true)}
                  className="flex-1 min-w-0 h-12 rounded-[14px] bg-white/10 hover:bg-white/15 text-[#ecfdf5] text-[15px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <BookOpen size={20} />
                  <span>{APP_GUIDE_TITLE}</span>
                </button>
                {CONTACT_LINKS.length > 0 && (
                  <button
                    type="button"
                    onClick={onContact}
                    aria-expanded={CONTACT_LINKS.length > 1 ? showContactChoice : undefined}
                    className="flex-1 min-w-0 h-12 rounded-[14px] bg-white/10 hover:bg-white/15 text-[#ecfdf5] text-[15px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <MessageCircle size={20} />
                    <span>تواصل معنا</span>
                  </button>
                )}
              </div>
              {showContactChoice && CONTACT_LINKS.length > 1 && (
                <div className="flex gap-2 justify-center">
                  {CONTACT_LINKS.map((link) => (
                    <button
                      key={link.id}
                      type="button"
                      onClick={() => void openContactLink(link)}
                      className="px-4 h-10 rounded-xl bg-white/10 hover:bg-white/15 text-[#ecfdf5] text-sm font-bold cursor-pointer"
                    >
                      {link.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-[22px] flex flex-col items-center gap-2.5 text-[13px] font-semibold">
              <div className="flex gap-3.5 items-center text-[#a7f3d0]">
                <button type="button" onClick={() => openPolicy('privacy')} className="hover:text-white hover:underline cursor-pointer py-1">
                  سياسة الخصوصية
                </button>
                <span className="opacity-50" aria-hidden="true">|</span>
                <button type="button" onClick={() => openPolicy('terms')} className="hover:text-white hover:underline cursor-pointer py-1">
                  شروط الاستخدام
                </button>
              </div>
            </div>
          </motion.div>
          ) : (
          <motion.div
            key="form"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="min-h-screen w-full max-w-md mx-auto flex flex-col px-5"
            style={screenStyle('16px', '24px')}
          >
            <div className="flex items-center">
              <button
                type="button"
                onClick={backToWelcome}
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                title="رجوع"
                aria-label="رجوع إلى شاشة الترحيب"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center mt-2 mb-6">
              <div className="w-20 h-20 rounded-[22px] bg-white flex items-center justify-center shadow-[0_10px_24px_rgba(0,0,0,0.3)] mb-4">
                <img src="/logo.webp" className="w-14 h-14 object-contain" alt="شعار متين" />
              </div>
              <h2 className="text-2xl font-extrabold text-white mb-1.5">
                {app.playerAuthMode === 'register' ? 'أهلاً بك في تطبيق متين' : 'تسجيل الدخول'}
              </h2>
              <p className="text-sm font-semibold text-[#a7f3d0]">
                {app.playerAuthMode === 'register'
                  ? 'أنشئ حسابك لحفظ تقدمك والتنافس في لوحة المتصدرين'
                  : 'أدخل بيانات حسابك لمتابعة التحدي وحفظ نقاطك'}
              </p>
            </div>

            <div className="bg-white text-slate-800 rounded-3xl px-5 pt-7 pb-7 sm:px-6 shadow-[0_12px_32px_rgba(0,0,0,0.3)] text-center">
            {app.registrationError && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mb-5 p-3.5 bg-red-50 text-red-600 rounded-2xl text-xs md:text-sm font-bold border border-red-100 text-center"
              >
                {app.registrationError}
              </motion.div>
            )}

            <form
              onSubmit={onSubmit}
              aria-busy={isSending}
              className="space-y-4 text-right"
            >
              {app.playerAuthMode === 'register' && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 mr-1 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-brand-emerald" />
                    <span>الاسم</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="مثال: أحمد محمد"
                    value={app.nameInput}
                    onChange={(e) => app.setNameInput(e.target.value)}
                    className="w-full px-5 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald transition-all font-bold text-sm text-slate-800"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 mr-1 flex items-center gap-1.5">
                  <AtSign className="w-3.5 h-3.5 text-brand-emerald" />
                  <span>{app.playerAuthMode === 'register' ? 'اسم المستخدم' : 'اسم المستخدم أو الاسم'}</span>
                </label>
                <div className="relative flex items-center bg-slate-50 border border-slate-200 focus-within:ring-2 focus-within:ring-brand-emerald/20 focus-within:border-brand-emerald rounded-2xl transition-all overflow-hidden">
                  <span className="pr-4 pl-1 text-brand-emerald font-black text-lg select-none shrink-0 pointer-events-none">
                    @
                  </span>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="username"
                    value={app.usernameInput}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/@/g, '').trim();
                      app.setUsernameInput(cleaned);
                    }}
                    className="w-full py-3.5 pr-1 pl-4 bg-transparent outline-none font-bold text-sm text-slate-800 text-right"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 mr-1 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  <span>كلمة المرور</span>
                </label>
                <div className="relative">
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    autoComplete={isRegisterMode ? 'new-password' : 'current-password'}
                    placeholder="••••••••"
                    value={app.passwordInput}
                    onChange={(e) => app.setPasswordInput(e.target.value)}
                    className="w-full pr-5 pl-12 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald transition-all font-bold text-sm text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    aria-label={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    aria-pressed={showLoginPassword}
                    title={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-xl text-slate-400 hover:text-brand-emerald hover:bg-brand-emerald/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-emerald/30 transition-colors cursor-pointer"
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-1 pb-1">
                <label
                  data-terms-box
                  className={`flex items-start gap-2.5 cursor-pointer select-none text-right group rounded-xl px-3 py-2.5 border-[1.5px] transition-colors ${
                    termsError ? 'border-red-400 bg-red-50' : 'border-transparent'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={app.hasAgreedToPrivacy}
                    aria-invalid={termsError}
                    aria-describedby={termsError ? 'terms-required-error' : undefined}
                    onChange={(e) => {
                      app.setHasAgreedToPrivacy(e.target.checked);
                      if (e.target.checked) setTermsError(false);
                      if (app.registrationError && e.target.checked) {
                        app.setRegistrationError(null);
                      }
                    }}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-brand-emerald focus:ring-brand-emerald/30 cursor-pointer accent-emerald-600 shrink-0"
                  />
                  <span className="text-[11px] sm:text-xs text-slate-600 font-bold leading-relaxed">
                    أوافق على{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (typeof app.openPrivacyModal === 'function') {
                          app.openPrivacyModal('privacy');
                        } else {
                          if (typeof app.setPrivacyModalInitialTab === 'function') {
                            app.setPrivacyModalInitialTab('privacy');
                          }
                          app.setShowPrivacyModal(true);
                        }
                      }}
                      className="text-brand-emerald hover:text-emerald-700 underline font-black inline cursor-pointer"
                    >
                      سياسة الخصوصية
                    </button>
                    {' '}و{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (typeof app.openPrivacyModal === 'function') {
                          app.openPrivacyModal('terms');
                        } else {
                          if (typeof app.setPrivacyModalInitialTab === 'function') {
                            app.setPrivacyModalInitialTab('terms');
                          }
                          app.setShowPrivacyModal(true);
                        }
                      }}
                      className="text-brand-emerald hover:text-emerald-700 underline font-black inline cursor-pointer"
                    >
                      شروط الاستخدام
                    </button>
                  </span>
                </label>
                {termsError && (
                  <p id="terms-required-error" role="alert" className="mt-1.5 mr-1 text-xs font-bold text-red-600">
                    {TERMS_REQUIRED_MESSAGE}
                  </p>
                )}
              </div>

              {isLoginLocked && (
                <p
                  role="status"
                  aria-live="polite"
                  className="p-3 bg-amber-50 text-amber-800 rounded-2xl text-xs md:text-sm font-bold border border-amber-200 text-center tabular-nums"
                >
                  {loginLockedText(lockSecondsLeft)}
                </p>
              )}

              <button
                type="submit"
                disabled={isSending || isLoginLocked}
                aria-busy={isSending}
                className="w-full py-4 mt-2 bg-brand-emerald text-white rounded-2xl font-black shadow-lg shadow-brand-emerald/20 hover:bg-brand-emerald/90 transition-all active:scale-95 disabled:opacity-80 disabled:cursor-not-allowed disabled:active:scale-100 flex items-center justify-center gap-2 text-sm"
              >
                {isSending ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    <span>{isRegisterMode ? 'جارٍ إنشاء الحساب...' : 'جارٍ تسجيل الدخول...'}</span>
                  </>
                ) : app.playerAuthMode === 'register' ? (
                  <>
                    <span>ابدأ التحدي</span>
                    <ArrowLeft className="w-5 h-5" />
                  </>
                ) : (
                  <>
                    <span>تسجيل الدخول ومتابعة التحدي</span>
                    <LogIn className="w-5 h-5" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-slate-100 text-center">
              {app.playerAuthMode === 'register' ? (
                <button
                  type="button"
                  onClick={() => {
                    app.setPlayerAuthMode('login');
                    app.setRegistrationError(null);
                  }}
                  className="text-xs md:text-sm font-black text-brand-emerald hover:text-brand-emerald/80 hover:underline transition-colors py-1 cursor-pointer"
                >
                  لدي حساب بالفعل؟ تسجيل الدخول
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    app.setPlayerAuthMode('register');
                    app.setRegistrationError(null);
                  }}
                  className="text-xs md:text-sm font-black text-brand-emerald hover:text-brand-emerald/80 hover:underline transition-colors py-1 cursor-pointer"
                >
                  ليس لدي حساب، إنشاء حساب جديد
                </button>
              )}
            </div>

            </div>
          </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>

    <GuideModal
      isOpen={isGuideOpen}
      onClose={() => setIsGuideOpen(false)}
      topicIds={VISITOR_GUIDE_TOPIC_IDS}
    />

    {app.requiredPasswordChange && (
      <NewPasswordDialog
        error={app.requiredPasswordChange.error}
        isSending={isSending}
        onSubmit={app.submitRequiredPassword}
        onCancel={app.cancelRequiredPassword}
      />
    )}

    {app.pendingDeletionRestore && (
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-account-dialog-title"
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      >
        <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-sm w-full shadow-2xl border border-amber-200 text-center animate-in zoom-in-95 duration-200">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <h3
            id="restore-account-dialog-title"
            className="text-base sm:text-lg font-black text-slate-900 leading-relaxed mb-2.5"
          >
            {app.pendingDeletionRestore.message}
          </h3>
          <p className="text-xs sm:text-sm font-semibold text-slate-600 leading-relaxed mb-5">
            إذا ضغطت على نعم، سيتم إلغاء حذف حسابك واستعادته فوراً بكامل نقاطك وكؤوسك وأصدقائك. وإذا لم تسجل الدخول قبل انتهاء مهلة الـ 3 أيام، فسيُحذف الحساب نهائياً ولا يمكن استرداده إطلاقاً.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={isSending}
              onClick={() => app.confirmRestoreAccount()}
              className="flex-1 py-3 px-4 rounded-2xl bg-brand-emerald text-white font-black text-xs sm:text-sm shadow-lg shadow-brand-emerald/20 hover:bg-brand-emerald/90 transition-all active:scale-95 disabled:opacity-70 flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              )}
              <span>نعم، استعادة الحساب</span>
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => app.cancelRestoreAccount()}
              className="flex-1 py-3 px-4 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm hover:bg-slate-200 transition-all active:scale-95 disabled:opacity-70 cursor-pointer"
            >
              لا، إبقاء قرار الحذف
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default WelcomeGate;

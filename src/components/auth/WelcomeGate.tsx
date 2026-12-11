import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock, UserPlus, Key, User, AtSign, ArrowLeft, LogIn, ShieldCheck, Eye, EyeOff
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { router } from '../../services/router';

/**
 * The login / register form shown over the app while no player is logged in
 * (moved from MainLayout without changes). Not shown in the admin screen.
 */
export const WelcomeGate: React.FC = () => {
  const app = useApp();

  // Show/hide toggle for the player login/register password field (UI only).
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const isAuthModalOpen = !app.playerName && app.view !== 'admin';
  // Hidden again whenever the form opens again or switches between login and register.
  useEffect(() => {
    setShowLoginPassword(false);
  }, [isAuthModalOpen, app.playerAuthMode]);

  // Body scroll lock when Auth modal is open
  useEffect(() => {
    const isAuthModalOpen = !app.playerName && app.view !== 'admin';
    if (isAuthModalOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [app.playerName, app.view]);

  return (
    <>
    {/* Auth Modal for New/Returning Player */}
    <AnimatePresence>
      {!app.playerName && app.view !== 'admin' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[1000] flex items-center justify-center p-4 sm:p-6 bg-slate-900/60 backdrop-blur-xl overflow-y-auto"
        >
          <motion.div
            initial={{ scale: 0.9, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            className="glass p-6 sm:p-10 md:p-12 rounded-3xl md:rounded-[3.5rem] max-w-md w-full shadow-2xl text-center relative my-auto bg-white/95 max-h-[90vh] overflow-y-auto"
          >
            <div className="w-16 h-16 md:w-20 md:h-20 bg-brand-emerald rounded-2xl md:rounded-3xl flex items-center justify-center mx-auto mb-5 md:mb-6 shadow-xl shadow-brand-emerald/20 text-white">
              {app.playerAuthMode === 'register' ? (
                <UserPlus className="w-8 h-8 md:w-10 md:h-10 text-white" />
              ) : (
                <Key className="w-8 h-8 md:w-10 md:h-10 text-white" />
              )}
            </div>

            <h2 className="text-xl md:text-3xl font-black text-brand-emerald mb-2">
              {app.playerAuthMode === 'register' ? 'أهلاً بك في تطبيق متين' : 'تسجيل الدخول'}
            </h2>
            <p className="text-slate-500 font-bold text-xs md:text-sm mb-6">
              {app.playerAuthMode === 'register'
                ? 'أنشئ حسابك لحفظ تقدمك والتنافس في لوحة المتصدرين'
                : 'أدخل بيانات حسابك لمتابعة التحدي وحفظ نقاطك'}
            </p>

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
              onSubmit={(e) => {
                setShowLoginPassword(false);
                return app.handlePlayerAuth(e);
              }}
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
                    placeholder="مثال: أحمد محمد"
                    value={app.nameInput}
                    onChange={(e) => app.setNameInput(e.target.value)}
                    className="w-full px-5 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald transition-all font-bold text-sm text-slate-800"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 mr-1 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <AtSign className="w-3.5 h-3.5 text-brand-emerald" />
                    <span>{app.playerAuthMode === 'register' ? 'اسم المستخدم' : 'اسم المستخدم أو الاسم'}</span>
                  </span>
                  <span className="text-[9px] text-brand-emerald font-bold bg-brand-emerald/10 px-2 py-0.5 rounded-md">
                    تبدأ بـ @ تلقائياً
                  </span>
                </label>
                <div className="relative flex items-center bg-slate-50 border border-slate-200 focus-within:ring-2 focus-within:ring-brand-emerald/20 focus-within:border-brand-emerald rounded-2xl transition-all overflow-hidden">
                  <span className="pr-4 pl-1 text-brand-emerald font-black text-lg select-none shrink-0 pointer-events-none">
                    @
                  </span>
                  <input
                    type="text"
                    required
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
                {app.playerAuthMode === 'login' && (
                  <p className="text-[10px] text-slate-400 font-bold mr-1">
                    * كلمة المرور الافتراضية للحسابات السابقة: 1234
                  </p>
                )}
              </div>

              <div className="pt-1 pb-1">
                <label className="flex items-start gap-2.5 cursor-pointer select-none text-right group">
                  <input
                    type="checkbox"
                    checked={app.hasAgreedToPrivacy}
                    onChange={(e) => {
                      app.setHasAgreedToPrivacy(e.target.checked);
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
              </div>

              <button
                type="submit"
                disabled={app.isRegistering}
                className="w-full py-4 mt-2 bg-brand-emerald text-white rounded-2xl font-black shadow-lg shadow-brand-emerald/20 hover:bg-brand-emerald/90 transition-all active:scale-95 flex items-center justify-center gap-2 text-sm"
              >
                {app.isRegistering ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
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

            {/* رابط الدخول كأدمن (Admin Auth) */}
            <div className="mt-3 pt-3 border-t border-slate-100/80 flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  router.push('/admin');
                  app.setView('admin');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black text-slate-500 hover:text-brand-emerald hover:bg-slate-50 transition-all cursor-pointer group"
              >
                <ShieldCheck className="w-4 h-4 text-slate-400 group-hover:text-brand-emerald transition-colors" />
                <span>الدخول كأدمن (Admin Auth)</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
};

export default WelcomeGate;

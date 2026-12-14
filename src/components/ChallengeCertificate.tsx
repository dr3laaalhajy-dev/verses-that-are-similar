import React, { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, Printer, CheckCircle2, Award, Check, Edit3, X } from 'lucide-react';
import html2canvas from 'html2canvas';
import { inlineLegacyColors } from '../utils/html2canvasColors';

export interface ChallengeCertificateProps {
  playerName: string;
  challengeName: string;
  score: string | number;
  date?: string;
  rank?: string;
  certificateId?: string;
  surahOrJuz?: string;
  onClose?: () => void;
  showControls?: boolean;
  allowNameEdit?: boolean;
}

/**
 * مكون شهادة إكمال التحدي - تطبيق متين لعلوم القرآن الكريم
 * تصميم الميثاق الإسلامي الحديث المتوافق مع نظام الإعدادات والطباعة والتصدير
 */
export const ChallengeCertificate: React.FC<ChallengeCertificateProps> = ({
  playerName: initialPlayerName,
  challengeName,
  score,
  date,
  certificateId,
  surahOrJuz,
  onClose,
  showControls = true,
  allowNameEdit = true
}) => {
  const certificateRef = useRef<HTMLDivElement>(null);
  const [playerName, setPlayerName] = useState(initialPlayerName || 'فارس القرآن');
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState(playerName);
  const [isDownloading, setIsDownloading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialPlayerName) {
      setPlayerName(initialPlayerName);
      setTempName(initialPlayerName);
    }
  }, [initialPlayerName]);

  useEffect(() => {
    if (isEditingName) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isEditingName]);

  const finalCertId = useRef(
    certificateId || `MTN-${Math.floor(100000 + Math.random() * 900000)}`
  ).current;

  const formattedDate = date || new Date().toLocaleDateString('ar-EG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const handlePrint = () => {
    const certElement = document.getElementById('certificate-wrapper') || certificateRef.current;
    if (!certElement) return;

    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = 'none';
    document.body.appendChild(printFrame);

    const frameDoc = printFrame.contentWindow?.document;
    if (!frameDoc) return;

    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map(s => s.outerHTML)
      .join('');

    frameDoc.write(`
      <!DOCTYPE html>
      <html dir="rtl">
        <head>
          <title>طباعة الشهادة</title>
          ${styles}
          <style>
            @media print {
              * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              @page { size: A4 landscape; margin: 0; }
              body { margin: 0; padding: 0; background: white !important; }
            }
            * {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            @page { size: A4 landscape; margin: 0; }
            body { margin: 0; display: flex; justify-content: center; align-items: center; min-height: 100vh; background: white !important; }
            #certificate-wrapper { transform: scale(0.9); transform-origin: center; width: 100% !important; max-width: 1000px !important; }
          </style>
        </head>
        <body>
          ${certElement.outerHTML}
        </body>
      </html>
    `);
    frameDoc.close();

    printFrame.contentWindow?.focus();
    setTimeout(() => {
      printFrame.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(printFrame)) {
          document.body.removeChild(printFrame);
        }
      }, 500);
    }, 500);
  };

  const handleShare = async () => {
    const shareData = {
      title: 'شهادة إنجاز - تطبيق متين',
      text: `الحمد لله! أتممت بنجاح "${challengeName}" بنتيجة ${score} عبر تطبيق متين لعلوم القرآن الكريم.`,
      url: window.location.href
    };

    if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
      try {
        await navigator.share(shareData);
      } catch (_) {}
    } else {
      try {
        await navigator.clipboard.writeText(
          `شهادة إنجاز في "${challengeName}" بنتيجة ${score} من تطبيق متين لعلوم القرآن الكريم\nرقم الاعتماد: ${finalCertId}`
        );
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch (_) {}
    }
  };

  const handleDownloadImage = async () => {
    const certElement = document.getElementById('certificate-wrapper') || certificateRef.current;
    if (!certElement) return;

    try {
      setIsDownloading(true);
      const canvas = await html2canvas(certElement, {
        scale: 2,
        useCORS: true,
        scrollX: 0,
        scrollY: 0,
        windowWidth: document.documentElement.offsetWidth,
        onclone: (clonedDoc) => {
          const el = clonedDoc.getElementById('certificate-wrapper');
          if (el) {
            el.style.transform = 'none';
          }
          // html2canvas 1.4.1 cannot read Tailwind v4 oklch() colours: convert them on the clone.
          inlineLegacyColors(el, clonedDoc.defaultView);
        }
      });

      const image = canvas.toDataURL('image/png', 1.0);
      const link = document.createElement('a');
      link.download = `certificate_${playerName}.png`;
      link.href = image;
      link.click();
    } catch (error) {
      console.error('Error generating certificate:', error);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSaveCustomName = (e: React.FormEvent) => {
    e.preventDefault();
    if (tempName.trim()) {
      setPlayerName(tempName.trim());
      try {
        localStorage.setItem('quran_user_triple_name', tempName.trim());
      } catch (_) {}
    }
    setIsEditingName(false);
  };

  return (
    <div className="w-full flex flex-col items-center justify-center p-2 sm:p-4 md:p-6 gap-3" dir="rtl">
      {showControls && (
        <div className="w-full max-w-4xl bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 px-3.5 py-3 flex flex-col sm:flex-row justify-between items-center gap-3">
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <div className="w-9 h-9 rounded-[11px] bg-[#fef3c7] dark:bg-amber-500/15 flex items-center justify-center text-[#92400e] dark:text-amber-300 shrink-0">
              <Award className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight">
                شهادة الإنجاز الرسمية
              </h4>
              <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                وثيقة معتمدة ومجهزة للطباعة أو التنزيل الفوري
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-center sm:justify-end items-center gap-1.5 w-full sm:w-auto">
            {allowNameEdit && (
              <button
                type="button"
                onClick={() => setIsEditingName(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-[11px] text-xs font-bold transition-colors active:scale-95 cursor-pointer"
                title="تعديل اسم المستلم على الشهادة"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#92400e] dark:text-amber-300" aria-hidden="true" />
                <span>تعديل الاسم</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-[11px] text-xs font-bold transition-colors active:scale-95 cursor-pointer"
              title="طباعة الشهادة بتنسيق ورقي احترافي"
            >
              <Printer className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
              <span>طباعة</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#fef3c7] hover:brightness-95 dark:bg-amber-500/15 border-[0.5px] border-[#fde68a] dark:border-amber-500/25 text-[#92400e] dark:text-amber-300 rounded-[11px] text-xs font-bold transition-all active:scale-95 cursor-pointer"
              title="مشاركة الإنجاز مع الأصدقاء"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#065f46]" aria-hidden="true" /> : <Share2 className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{copied ? 'تم النسخ' : 'مشاركة'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadImage}
              disabled={isDownloading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[11px] text-xs font-bold active:scale-95 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isDownloading ? 'جاري التجهيز...' : 'تحميل الشهادة'}</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#b91c1c] flex items-center justify-center transition-colors cursor-pointer"
                title="إغلاق"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Custom Name Edit Modal (Settings-Aligned) */}
      {isEditingName && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
          onClick={() => setIsEditingName(false)}
          dir="rtl"
        >
          <form
            onSubmit={handleSaveCustomName}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-sm max-h-[90dvh] overflow-y-auto bg-white dark:bg-obsidian-900 rounded-[20px] p-5 shadow-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right"
          >
            <h3 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100 mb-1">
              تخصيص الاسم على الشهادة
            </h3>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-3">
              اكتب اسمك الثلاثي أو اللقب المفضل ليظهر في الشهادة المعتمدة:
            </p>
            <input
              type="text"
              value={tempName}
              onChange={(e) => setTempName(e.target.value)}
              placeholder="مثال: عبد الله أحمد المنصور"
              className="w-full px-3.5 py-2.5 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:outline-none focus:border-[#065f46] focus:bg-white text-sm font-bold text-[#1c1917] dark:text-regalGold-100 mb-4"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditingName(false)}
                className="px-4 py-2 rounded-[11px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-xs font-bold text-[#78716c] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-[11px] text-xs font-bold bg-[#064e3b] hover:bg-[#053e2f] text-white cursor-pointer"
              >
                حفظ على الشهادة
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Redesigned Modern Royal Charter Certificate Canvas */}
      <div className="w-full flex justify-center items-start overflow-hidden py-1 h-[270px] sm:h-[405px] md:h-auto">
        <div
          ref={certificateRef}
          id="certificate-wrapper"
          className="certificate-container relative origin-top scale-[0.42] min-[390px]:scale-[0.46] sm:scale-[0.68] md:scale-100 w-[800px] shrink-0 aspect-[1.414/1] bg-[#fdfbf7] text-[#1c1917] rounded-[24px] p-8 border-[6px] border-[#064e3b] overflow-hidden select-none flex flex-col justify-between transition-transform shadow-xl"
          style={{ boxShadow: '0 20px 50px -15px rgba(6, 78, 59, 0.25)' }}
        >
          <div className="absolute inset-3 border border-[#d4af37]/65 rounded-[16px] pointer-events-none" />
          <div className="absolute inset-[18px] border-[0.5px] border-[#064e3b]/20 rounded-[12px] pointer-events-none" />

          {[
            'top-4 right-4',
            'top-4 left-4 -scale-x-100',
            'bottom-4 right-4 -scale-y-100',
            'bottom-4 left-4 -scale-x-100 -scale-y-100'
          ].map((pos, idx) => (
            <svg
              key={idx}
              viewBox="0 0 40 40"
              className={`absolute ${pos} w-9 h-9 text-[#d4af37] pointer-events-none`}
              fill="none"
            >
              <path d="M2 2 H22 C12 2 2 12 2 22 V2 Z" fill="#064e3b" fillOpacity="0.08" />
              <path d="M3 3 H20 M3 3 V20" stroke="#064e3b" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M8 8 L14 8 L8 14 Z" fill="currentColor" opacity="0.7" />
              <circle cx="5.5" cy="5.5" r="2" fill="currentColor" />
            </svg>
          ))}

          {/* Top Heritage Arch & Header */}
          <div className="relative z-10 flex flex-col items-center text-center pt-1">
            <div className="flex items-center gap-3 mb-2">
              <span className="w-16 h-[1px] bg-[#d4af37]/70" />
              <span className="font-quran text-base font-bold text-[#064e3b]">
                بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
              </span>
              <span className="w-16 h-[1px] bg-[#d4af37]/70" />
            </div>

            <div className="inline-flex items-center gap-3 px-6 py-1.5 rounded-full bg-[#064e3b] text-[#fdfbf7] border border-[#d4af37]/50 mb-2">
              <span className="text-[11px] font-bold tracking-wide text-[#f2dcab]">
                مِنَصَّةُ مَتِين لِعُلُومِ القُرْآنِ الكَرِيمِ
              </span>
            </div>

            <h1 className="font-quran text-4xl font-bold text-[#806716] tracking-wide mt-0.5">
              شَهَادَةُ إِنجَازٍ وَإِتْقَان
            </h1>
          </div>

          {/* Core Body */}
          <div className="relative z-10 flex flex-col items-center justify-center text-center my-auto px-10 space-y-3">
            <p className="text-sm font-semibold text-[#57534e]">
              تَشْهَدُ إِدَارَةُ <span className="font-bold text-[#064e3b]">تَطْبِيقِ مَتِين</span> بِأَنَّ المُتَسَابِقَ المُكَرَّم
            </p>

            <div className="relative inline-flex items-center justify-center px-12 py-2 border-y border-[#d4af37]/55 bg-white/85 rounded-xl">
              <span className="text-[#d4af37] text-sm ml-3">✦</span>
              <h2 className="font-quran text-4xl font-bold text-[#064e3b] tracking-wide">
                {playerName}
              </h2>
              <span className="text-[#d4af37] text-sm mr-3">✦</span>
            </div>

            <div className="w-full max-w-xl bg-white border border-[#e7e0cc] rounded-2xl px-6 py-3.5 space-y-2">
              <p className="text-sm font-medium text-[#57534e]">
                قَدْ أَتَمَّ بِتَوْفِيقِ اللَّهِ وَفَضْلِهِ
              </p>
              <div className="text-lg font-bold text-[#1c1917] leading-snug break-words">
                {challengeName}
              </div>
              <div className="flex items-center justify-center gap-2 pt-0.5 flex-wrap">
                {surahOrJuz && (
                  <span className="px-3 py-1 rounded-lg bg-[#faf8f2] border border-[#e7e0cc] text-xs font-bold text-[#57534e]">
                    {surahOrJuz}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg bg-[#d1fae5] text-[#065f46] text-xs font-bold">
                  <span>النَّتِيجَةُ:</span>
                  <span className="font-mono text-sm font-bold">{score}</span>
                </span>
              </div>
            </div>

            <p className="font-quran text-sm text-[#78716c]">
              سَائِلِينَ المَوْلَى عَزَّ وَجَلَّ لَهُ الثَّبَاتَ وَالتَّوْفِيقَ، وَأَنْ يَجْعَلَ القُرْآنَ العَظِيمَ رَبِيعَ قَلْبِهِ وَنُورَ صَدْرِهِ.
            </p>
          </div>

          {/* Footer: Date, Shamseh Seal & Authority */}
          <div className="relative z-10 grid grid-cols-3 items-center pt-3 border-t border-[#e7e0cc] px-4">
            <div className="flex flex-col items-start text-right bg-white rounded-xl px-3 py-2 border border-[#e7e0cc]">
              <span className="text-[10px] font-bold text-[#78716c]">تَارِيخُ المَنْح وَالِاعْتِمَاد</span>
              <span className="text-xs font-bold text-[#064e3b] mt-0.5">
                {formattedDate}
              </span>
              <span className="text-[10px] font-mono text-[#78716c] mt-0.5">
                {finalCertId}
              </span>
            </div>

            <div className="flex justify-center">
              <div className="w-20 h-20 flex items-center justify-center">
                <svg viewBox="0 0 100 100" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                  <polygon
                    points="50,4 61,19 79,15 78,34 94,44 82,59 90,76 72,80 65,96 50,86 35,96 28,80 10,76 18,59 6,44 22,34 21,15 39,19"
                    fill="#064e3b"
                    stroke="#d4af37"
                    strokeWidth="2.2"
                  />
                  <circle cx="50" cy="50" r="31" fill="none" stroke="#f2dcab" strokeWidth="1" strokeDasharray="2.5,2" />
                  <circle cx="50" cy="50" r="25" fill="#d4af37" fillOpacity="0.16" stroke="#d4af37" strokeWidth="1.2" />
                  <text x="50" y="47" textAnchor="middle" fill="#fdfbf7" fontSize="11" fontWeight="800" fontFamily="'Tajawal', sans-serif">
                    مُعْتَمَدٌ
                  </text>
                  <text x="50" y="61" textAnchor="middle" fill="#f2dcab" fontSize="8" fontWeight="700" fontFamily="'Tajawal', sans-serif">
                    تَطْبِيقُ مَتِين
                  </text>
                </svg>
              </div>
            </div>

            <div className="flex flex-col items-end text-left bg-white rounded-xl px-3 py-2 border border-[#e7e0cc]">
              <span className="text-[10px] font-bold text-[#78716c]">الْجِهَةُ المَانِحَة</span>
              <div className="font-quran text-base font-bold text-[#064e3b] mt-0.5">
                إِدَارَةُ مَتِين
              </div>
              <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#065f46] mt-0.5">
                <CheckCircle2 className="w-3 h-3 text-[#065f46]" />
                <span>وَثِيقَةٌ مُوَثَّقَة</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChallengeCertificate;

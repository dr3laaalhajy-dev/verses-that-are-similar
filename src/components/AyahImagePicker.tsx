import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2 } from 'lucide-react';
import { BACKGROUNDS, FORMATS, ayahCardFile, shareOrDownload, type AyahCardData, type Background } from '../lib/ayahCard';
import { toast } from '../contexts/AppContext';
import { SOLO_MUTED, SOLO_TEXT, SoloSheet } from './challenge/soloUi';

type Card = { id: Background; file: File; url: string };

const NAMES: Record<Background, string> = { clouds: 'نور الغيوم', crescent: 'الهلال' };

/** The verse on each background that suits its length: a tap on one shares it. */
export const AyahImagePicker: React.FC<{ ayah: AyahCardData; onClose: () => void }> = ({ ayah, onClose }) => {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [isSharing, setIsSharing] = useState(false);

  useEffect(() => {
    let open = true;
    let urls: string[] = [];
    Promise.all(BACKGROUNDS.map((id) => ayahCardFile(ayah, id))).then((files) => {
      if (!open) return;
      urls = files.map((file) => URL.createObjectURL(file));
      setCards(files.map((file, i) => ({ id: BACKGROUNDS[i], file, url: urls[i] })));
    }).catch((err) => {
      if (!open) return;
      console.error('Ayah image failed:', err);
      toast.error('تعذر تجهيز الصورة، حاول مرة أخرى');
      onClose();
    });
    return () => {
      open = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
    // The verse cannot change while this is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const share = async (file: File) => {
    if (isSharing) return;
    setIsSharing(true);
    try {
      const result = await shareOrDownload(file);
      if (result === 'cancelled') return;
      if (result === 'downloaded') toast.success('تم تنزيل صورة الآية');
      onClose();
    } catch (err) {
      console.error('Ayah image sharing failed:', err);
      toast.error('تعذرت المشاركة، حاول مرة أخرى');
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <SoloSheet title="اختر الخلفية" icon={<ImageIcon className="w-[18px] h-[18px]" />} onClose={onClose}>
      <p className={`text-xs mb-3 ${SOLO_MUTED}`}>اضغط على الصورة لمشاركتها</p>
      <div className="grid grid-cols-2 gap-2.5" aria-busy={!cards}>
        {cards ? cards.map(({ id, file, url }) => (
          <button
            key={id}
            type="button"
            disabled={isSharing}
            onClick={() => share(file)}
            aria-label={`مشاركة بخلفية ${NAMES[id]}`}
            className="flex flex-col items-center gap-2 p-2 rounded-2xl border-[0.5px] bg-[#faf8f2] border-[#e7e0cc] hover:border-[#065f46] dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:hover:border-emerald-500/60 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
          >
            <img src={url} alt="" className="max-h-[60dvh] w-auto rounded-xl" />
            <span className={`text-sm font-medium ${SOLO_TEXT}`}>{NAMES[id]}</span>
          </button>
        )) : BACKGROUNDS.map((id) => (
          <div key={id} className="flex items-center justify-center rounded-2xl bg-[#f5f5f4] dark:bg-obsidian-800" style={{ aspectRatio: `1080 / ${FORMATS.short.height}` }}>
            <Loader2 className="w-6 h-6 text-[#065f46] dark:text-emerald-300 animate-spin" />
          </div>
        ))}
      </div>
    </SoloSheet>
  );
};

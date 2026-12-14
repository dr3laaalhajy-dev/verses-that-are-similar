import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import WhatsNewModal, {
  WHATS_NEW_ICON_OPTIONS,
  type WhatsNewAlbum,
  type WhatsNewSlide,
} from '../WhatsNewModal';

const TAG_PRESETS = [
  'ميزة جديدة',
  'تحسين المظهر',
  'الأمان والحماية',
  'تطوير الإدارة',
  'إصلاح مشكلة',
];

const CTA_ROUTES: Array<{ value: string; label: string; defaultText: string }> = [
  { value: '', label: 'بدون زر انتقال', defaultText: '' },
  { value: '/encyclopedia', label: 'الموسوعة القرآنية', defaultText: 'افتح الموسوعة الآن' },
  { value: '/mushaf', label: 'المصحف الشريف', defaultText: 'افتح المصحف الشريف' },
  { value: '/leaderboard', label: 'لوحة المتصدرين', defaultText: 'عرض المتصدرين' },
  { value: '/challenges', label: 'صفحة التحديات', defaultText: 'ابدأ التحدي' },
  { value: '/adhkar', label: 'الأذكار', defaultText: 'تصفح الأذكار' },
  { value: '/friends', label: 'الأصدقاء', defaultText: 'فتح الأصدقاء' },
  { value: '/settings', label: 'الإعدادات', defaultText: 'فتح الإعدادات' },
];

function createEmptySlide(idx: number): WhatsNewSlide {
  return {
    id: `slide-${Date.now()}-${idx}`,
    tag: 'ميزة جديدة',
    title: '',
    subtitle: '',
    icon: 'sparkles',
    highlights: [{ title: '', desc: '' }],
    imageUrl: '',
    ctaRoute: '',
    ctaLabel: '',
  };
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        const maxWidth = 900;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/webp', 0.8);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        }
        if (dataUrl.length > 650_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function WhatsNewAdminSection({
  token,
  askConfirm,
  onActiveAlbumChange,
}: {
  token: string;
  askConfirm: (title: string, message: string, onYes: () => void) => void;
  onActiveAlbumChange?: (album: WhatsNewAlbum | null) => void;
}) {
  const [albums, setAlbums] = useState<WhatsNewAlbum[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editor state (null id = creating new album)
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [versionLabel, setVersionLabel] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [bumpRevision, setBumpRevision] = useState(false);
  const [slides, setSlides] = useState<WhatsNewSlide[]>([createEmptySlide(1)]);
  const [previewAlbum, setPreviewAlbum] = useState<WhatsNewAlbum | null>(null);

  const syncActiveUpward = useCallback(
    (list: WhatsNewAlbum[]) => {
      const active = list.find((a) => a.isActive && a.slides.length > 0) || null;
      onActiveAlbumChange?.(active);
    },
    [onActiveAlbumChange]
  );

  const loadAlbums = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/settings?target=whats-new&scope=all', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحميل ألبومات التحديثات');
      const list = Array.isArray(data.albums) ? data.albums : [];
      setAlbums(list);
      syncActiveUpward(list);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل ألبومات التحديثات');
    } finally {
      setLoading(false);
    }
  }, [token, syncActiveUpward]);

  useEffect(() => {
    void loadAlbums();
  }, [loadAlbums]);

  const startCreateAlbum = () => {
    setError(null);
    setNotice(null);
    setEditingId(null);
    setTitle('');
    setVersionLabel('v2.6');
    setIsActive(albums.every((a) => !a.isActive));
    setBumpRevision(false);
    setSlides([createEmptySlide(1)]);
    setIsEditorOpen(true);
  };

  const startEditAlbum = (album: WhatsNewAlbum) => {
    setError(null);
    setNotice(null);
    setEditingId(album.id);
    setTitle(album.title);
    setVersionLabel(album.versionLabel);
    setIsActive(album.isActive);
    setBumpRevision(false);
    setSlides(
      album.slides.length > 0
        ? album.slides.map((s) => ({
            ...s,
            highlights: s.highlights?.length ? s.highlights.map((h) => ({ ...h })) : [],
            imageUrl: s.imageUrl || '',
            ctaRoute: s.ctaRoute || '',
            ctaLabel: s.ctaLabel || '',
          }))
        : [createEmptySlide(1)]
    );
    setIsEditorOpen(true);
  };

  const updateSlide = (idx: number, patch: Partial<WhatsNewSlide>) => {
    setSlides((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const moveSlide = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= slides.length) return;
    setSlides((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeSlide = (idx: number) => {
    if (slides.length <= 1) return;
    setSlides((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleImagePick = async (idx: number, file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      updateSlide(idx, { imageUrl: compressed });
    } catch (e: any) {
      setError(e?.message || 'تعذر رفع الصورة');
    }
  };

  const buildDraftAlbum = (): WhatsNewAlbum => ({
    id: editingId || 'preview',
    title: title.trim() || 'تحديث تطبيق متين',
    versionLabel: versionLabel.trim() || 'جديد',
    isActive,
    revision: 1,
    slides: slides
      .map((s) => ({
        ...s,
        title: s.title.trim() || 'عنوان الشريحة',
        subtitle: s.subtitle.trim(),
        highlights: (s.highlights || []).filter((h) => h.title.trim() || (h.desc || '').trim()),
        imageUrl: s.imageUrl?.trim() || null,
        ctaRoute: s.ctaRoute || null,
        ctaLabel: s.ctaRoute ? (s.ctaLabel?.trim() || 'انتقل الآن') : null,
      })),
  });

  const performSaveAlbum = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payloadSlides = slides
        .map((s) => ({
          ...s,
          title: s.title.trim(),
          subtitle: s.subtitle.trim(),
          highlights: (s.highlights || []).filter((h) => h.title.trim() || (h.desc || '').trim()),
          imageUrl: s.imageUrl?.trim() || null,
          ctaRoute: s.ctaRoute || null,
          ctaLabel: s.ctaRoute ? (s.ctaLabel?.trim() || 'انتقل الآن') : null,
        }))
        .filter((s) => s.title.length > 0);

      if (!title.trim()) {
        setError('يرجى إدخال عنوان لألبوم التحديثات');
        setSaving(false);
        return;
      }
      if (payloadSlides.length === 0) {
        setError('أضف شريحة واحدة بعنوان واضح على الأقل');
        setSaving(false);
        return;
      }

      const res = await fetch('/api/settings?target=whats-new', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: editingId,
          title: title.trim(),
          versionLabel: versionLabel.trim() || 'جديد',
          isActive,
          bumpRevision,
          slides: payloadSlides,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر حفظ ألبوم التحديث');

      const nextList = Array.isArray(data.albums) ? data.albums : albums;
      setAlbums(nextList);
      syncActiveUpward(nextList);
      setIsEditorOpen(false);
      setNotice(
        isActive
          ? 'تم حفظ التحديث وتفعيله ليظهر للمستخدمين (تم إيقاف أي تحديث سابق تلقائياً)'
          : 'تم حفظ ألبوم التحديثات بنجاح'
      );
    } catch (e: any) {
      setError(e?.message || 'تعذر حفظ التحديث');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const otherActive = albums.find((a) => a.isActive && a.id !== editingId);
    if (isActive && otherActive) {
      askConfirm(
        'استبدال التحديث المعروض حالياً؟',
        `يوجد حالياً تحديث مفعّل للمستخدمين بعنوان «${otherActive.title}». لا يمكن إظهار تحديثين في نفس الوقت؛ هل تريد إيقافه وإظهار هذا التحديث بدلاً منه؟`,
        () => void performSaveAlbum()
      );
      return;
    }
    void performSaveAlbum();
  };

  const toggleAlbumActive = (album: WhatsNewAlbum, nextActive: boolean) => {
    const runToggle = async () => {
      setBusyId(album.id);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch('/api/settings?target=whats-new', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ id: album.id, isActive: nextActive }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || 'تعذر تغيير حالة الإظهار');
        const nextList = Array.isArray(data.albums) ? data.albums : albums;
        setAlbums(nextList);
        syncActiveUpward(nextList);
        setNotice(
          nextActive
            ? `تم تفعيل «${album.title}» ليظهر للمستخدمين`
            : `تم إيقاف عرض «${album.title}» عن المستخدمين`
        );
      } catch (e: any) {
        setError(e?.message || 'تعذر تحديث الحالة');
      } finally {
        setBusyId(null);
      }
    };

    const otherActive = albums.find((a) => a.isActive && a.id !== album.id);
    if (nextActive && otherActive) {
      askConfirm(
        'تبديل التحديث المعروض؟',
        `التحديث «${otherActive.title}» مفعّل حالياً للمستخدمين. لا يمكن إظهار أكثر من تحديث في نفس الوقت، هل تريد تفعيل «${album.title}» بدلاً منه؟`,
        () => void runToggle()
      );
      return;
    }
    void runToggle();
  };

  const handleDeleteAlbum = (album: WhatsNewAlbum) => {
    askConfirm(
      'حذف ألبوم التحديثات',
      `هل تريد حذف ألبوم «${album.title}» نهائياً؟`,
      async () => {
        setBusyId(album.id);
        setError(null);
        setNotice(null);
        try {
          const res = await fetch(`/api/settings?target=whats-new&id=${encodeURIComponent(album.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data?.message || 'تعذر حذف الألبوم');
          const nextList = Array.isArray(data.albums) ? data.albums : albums.filter((a) => a.id !== album.id);
          setAlbums(nextList);
          syncActiveUpward(nextList);
          setNotice(`تم حذف ألبوم «${album.title}»`);
        } catch (e: any) {
          setError(e?.message || 'تعذر الحذف');
        } finally {
          setBusyId(null);
        }
      }
    );
  };

  return (
    <section className="space-y-3.5 pt-2" data-whats-new-admin>
      {/* Header card */}
      <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
              إدارة عرض التحديثات الجديدة للمستخدمين (ما الجديد)
            </h3>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
              تظهر للمستخدمين مرة واحدة عند الدخول، وتستطيع تفعيل ألبوم واحد فقط بعدة شرائح
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAlbums()}
            disabled={loading}
            aria-label="تحديث ألبومات التحديثات"
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={startCreateAlbum}
            data-whats-new-create
            className="px-3.5 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة تحديث جديد</span>
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="p-3 bg-[#d1fae5]/70 border-[0.5px] border-[#a7f3d0] text-[#065f46] rounded-xl text-xs font-bold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] rounded-xl text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Editor Panel */}
      {isEditorOpen && (
        <form
          onSubmit={handleSaveSubmit}
          className="bg-white dark:bg-obsidian-900 p-4 rounded-[18px] border border-[#064e3b]/35 dark:border-holyEmerald-500/40 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#efeae0] dark:border-regalGold-500/15">
            <h4 className="font-bold text-sm text-[#1c1917] dark:text-regalGold-100">
              {editingId ? 'تعديل ألبوم التحديثات' : 'إنشاء ألبوم تحديثات جديد'}
            </h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewAlbum(buildDraftAlbum())}
                className="px-3 py-1.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border border-[#e7e0cc] dark:border-regalGold-500/20 text-[#064e3b] dark:text-holyEmerald-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة النافذة</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-[#faf8f2] flex items-center justify-center text-[#78716c] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#57534e] dark:text-regalGold-300/80 mb-1">
                عنوان التحديث الرئيسي
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: تحديث الموسوعة والأمان والإدارة"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#064e3b]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#57534e] dark:text-regalGold-300/80 mb-1">
                شارة الإصدار (اختياري)
              </label>
              <input
                type="text"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="مثال: v2.6"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#064e3b]"
              />
            </div>
          </div>

          {/* Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100">إظهار للمستخدمين</div>
                <div className="text-[11px] text-[#78716c]">يسمح بإظهار ألبوم واحد فقط للمستخدمين</div>
              </div>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-[#064e3b] cursor-pointer"
              />
            </label>

            {editingId && (
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100">إعادة إظهاره لمن شاهده سابقاً</div>
                  <div className="text-[11px] text-[#78716c]">إذا أضفت شرائح جديدة وتريد إعادة ظهوره للجميع</div>
                </div>
                <input
                  type="checkbox"
                  checked={bumpRevision}
                  onChange={(e) => setBumpRevision(e.target.checked)}
                  className="w-4 h-4 accent-[#064e3b] cursor-pointer"
                />
              </label>
            )}
          </div>

          {/* Slides List Builder */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                الشرائح ({slides.length})
              </span>
              <button
                type="button"
                onClick={() => setSlides((prev) => [...prev, createEmptySlide(prev.length + 1)])}
                disabled={slides.length >= 12}
                className="px-3 py-1.5 rounded-xl bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0] text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة شريحة</span>
              </button>
            </div>

            {slides.map((s, sIdx) => (
              <div
                key={s.id}
                className="p-3.5 rounded-2xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-[#064e3b] dark:text-holyEmerald-400">
                    الشريحة #{sIdx + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveSlide(sIdx, -1)}
                      disabled={sIdx === 0}
                      className="p-1.5 rounded-lg bg-white dark:bg-obsidian-900 border border-[#e7e0cc] disabled:opacity-30 cursor-pointer"
                      title="تحريك لأعلى"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSlide(sIdx, 1)}
                      disabled={sIdx === slides.length - 1}
                      className="p-1.5 rounded-lg bg-white dark:bg-obsidian-900 border border-[#e7e0cc] disabled:opacity-30 cursor-pointer"
                      title="تحريك لأسفل"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    {slides.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSlide(sIdx)}
                        className="p-1.5 rounded-lg bg-[#fee2e2]/70 text-[#b91c1c] cursor-pointer"
                        title="حذف الشريحة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#57534e] mb-1">التصنيف</label>
                    <select
                      value={TAG_PRESETS.includes(s.tag) ? s.tag : 'ميزة جديدة'}
                      onChange={(e) => updateSlide(sIdx, { tag: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-bold"
                    >
                      {TAG_PRESETS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#57534e] mb-1">الأيقونة</label>
                    <select
                      value={s.icon}
                      onChange={(e) => updateSlide(sIdx, { icon: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-bold"
                    >
                      {WHATS_NEW_ICON_OPTIONS.map((ic) => (
                        <option key={ic.id} value={ic.id}>{ic.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#57534e] mb-1">زر انتقال اختياري</label>
                    <select
                      value={s.ctaRoute || ''}
                      onChange={(e) => {
                        const found = CTA_ROUTES.find((r) => r.value === e.target.value);
                        updateSlide(sIdx, {
                          ctaRoute: e.target.value,
                          ctaLabel: found?.defaultText || '',
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-bold"
                    >
                      {CTA_ROUTES.map((r) => (
                        <option key={r.value || 'none'} value={r.value}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#57534e] mb-1">عنوان الشريحة *</label>
                    <input
                      type="text"
                      required
                      value={s.title}
                      onChange={(e) => updateSlide(sIdx, { title: e.target.value })}
                      placeholder="مثال: تطوير واجهة الموسوعة القرآنية"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#57534e] mb-1">وصف مختصر</label>
                    <input
                      type="text"
                      value={s.subtitle}
                      onChange={(e) => updateSlide(sIdx, { subtitle: e.target.value })}
                      placeholder="شرح موجز في سطر أو سطرين"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-medium"
                    />
                  </div>
                </div>

                {/* Highlights points */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#57534e]">نقاط مميزة داخل الشريحة (اختياري)</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSlide(sIdx, {
                          highlights: [...(s.highlights || []), { title: '', desc: '' }],
                        })
                      }
                      disabled={(s.highlights || []).length >= 6}
                      className="text-[11px] font-bold text-[#065f46] hover:underline cursor-pointer disabled:opacity-40"
                    >
                      + إضافة نقطة
                    </button>
                  </div>
                  {(s.highlights || []).map((h, hIdx) => (
                    <div key={hIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={h.title}
                        onChange={(e) => {
                          const next = [...s.highlights];
                          next[hIdx] = { ...next[hIdx], title: e.target.value };
                          updateSlide(sIdx, { highlights: next });
                        }}
                        placeholder="عنوان النقطة"
                        className="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={h.desc || ''}
                        onChange={(e) => {
                          const next = [...s.highlights];
                          next[hIdx] = { ...next[hIdx], desc: e.target.value };
                          updateSlide(sIdx, { highlights: next });
                        }}
                        placeholder="تفصيل قصير..."
                        className="sm:col-span-7 px-2.5 py-1.5 rounded-lg bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateSlide(sIdx, {
                            highlights: s.highlights.filter((_, idx2) => idx2 !== hIdx),
                          })
                        }
                        className="sm:col-span-1 p-1.5 text-[#b91c1c] cursor-pointer flex justify-center"
                        title="حذف النقطة"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Optional Image Upload or URL */}
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs font-bold text-[#1c1917] dark:text-regalGold-100 cursor-pointer hover:bg-[#f5f0e4]">
                    <Upload className="w-3.5 h-3.5 text-[#065f46]" />
                    <span>رفع صورة اختيارية</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        void handleImagePick(sIdx, f);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <div className="flex-1 min-w-[180px] flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#78716c] shrink-0" />
                    <input
                      type="text"
                      value={s.imageUrl && !s.imageUrl.startsWith('data:') ? s.imageUrl : ''}
                      onChange={(e) => updateSlide(sIdx, { imageUrl: e.target.value })}
                      placeholder={s.imageUrl?.startsWith('data:') ? 'تم إرفاق صورة مضغوطة من جهازك' : 'أو ضع رابط صورة اختياري (https://...)'}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-obsidian-900 border border-[#e7e0cc] text-xs"
                    />
                  </div>

                  {s.imageUrl && (
                    <div className="flex items-center gap-1.5">
                      <img src={s.imageUrl} alt="" className="w-9 h-9 rounded-lg object-cover border border-[#e7e0cc]" />
                      <button
                        type="button"
                        onClick={() => updateSlide(sIdx, { imageUrl: '' })}
                        className="text-[11px] text-[#b91c1c] font-bold cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#efeae0]">
            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              className="px-4 py-2 rounded-xl bg-[#faf8f2] border border-[#e7e0cc] text-xs font-bold text-[#57534e] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>حفظ ألبوم التحديثات</span>
            </button>
          </div>
        </form>
      )}

      {/* Existing Albums List */}
      {loading && albums.length === 0 ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#78716c] bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>جاري تحميل ألبومات التحديثات...</span>
        </div>
      ) : albums.length === 0 ? (
        <div className="py-10 px-4 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc]">
          <Sparkles className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
          <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">لا توجد ألبومات تحديثات بعد</p>
          <p className="text-xs text-[#78716c] mt-1">اضغط «إضافة تحديث جديد» لإنشاء شرائح الميزات وإظهارها للاعبين</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {albums.map((album) => {
            const busy = busyId === album.id;
            return (
              <div
                key={album.id}
                data-whats-new-album={album.id}
                className={`bg-white dark:bg-obsidian-900 p-4 rounded-[18px] border space-y-3 transition-colors ${
                  album.isActive
                    ? 'border-[#064e3b] dark:border-holyEmerald-500/60 shadow-xs'
                    : 'border-[#e7e0cc] dark:border-regalGold-500/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-lg font-bold ${
                          album.isActive
                            ? 'bg-[#d1fae5] text-[#065f46]'
                            : 'bg-[#f5f5f4] text-[#57534e]'
                        }`}
                      >
                        {album.isActive ? 'مفعّل للمستخدمين' : 'غير معروض'}
                      </span>
                      {album.versionLabel && (
                        <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] font-bold">
                          {album.versionLabel}
                        </span>
                      )}
                      <span className="text-[10px] text-[#78716c] font-bold">
                        {album.slides.length} شرائح
                      </span>
                    </div>
                    <h4 className="font-bold text-sm text-[#1c1917] dark:text-regalGold-100 mt-1.5 truncate">
                      {album.title}
                    </h4>
                  </div>

                  {busy && <Loader2 className="w-4 h-4 animate-spin text-[#78716c] shrink-0" />}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#efeae0] dark:border-regalGold-500/15">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => toggleAlbumActive(album, !album.isActive)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                      album.isActive
                        ? 'bg-[#fee2e2]/70 text-[#b91c1c] hover:bg-[#fee2e2]'
                        : 'bg-[#064e3b] text-white hover:bg-[#053e2f]'
                    }`}
                  >
                    {album.isActive ? (
                      <>
                        <X className="w-3.5 h-3.5" />
                        <span>إيقاف الإظهار</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>إظهار للمستخدمين</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewAlbum(album)}
                    className="px-3 py-1.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border border-[#e7e0cc] text-[#064e3b] dark:text-holyEmerald-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>معاينة</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startEditAlbum(album)}
                    className="px-3 py-1.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border border-[#e7e0cc] text-[#57534e] text-xs font-bold cursor-pointer"
                  >
                    تعديل
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteAlbum(album)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#fee2e2]/50 text-[#b91c1c] hover:bg-[#fee2e2] text-xs font-bold cursor-pointer mr-auto"
                    title="حذف الألبوم"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Live Preview Modal */}
      <WhatsNewModal
        isOpen={Boolean(previewAlbum)}
        album={previewAlbum}
        onClose={() => setPreviewAlbum(null)}
      />
    </section>
  );
}

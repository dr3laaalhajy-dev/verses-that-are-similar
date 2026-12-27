import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Copy,
  Eye,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Megaphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '../../lib/userPreferences';
import WhatsNewModal, {
  WHATS_NEW_ICON_OPTIONS,
  type WhatsNewAlbum,
  type WhatsNewHighlight,
  type WhatsNewSlide,
} from '../WhatsNewModal';
import { useBackLayer } from '../../lib/backLayers';

const VALID_ICON_IDS = new Set(WHATS_NEW_ICON_OPTIONS.map((o) => o.id));

function sanitizeImportImageUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/^https:\/\//i.test(trimmed)) return trimmed.slice(0, 1024);
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed) && trimmed.length <= 900_000) {
    return trimmed;
  }
  return '';
}

export const WHATS_NEW_EMPTY_AI_TEMPLATE = JSON.stringify(
  {
    title: '',
    versionLabel: '',
    isActive: true,
    slides: [
      {
        tag: '',
        title: '',
        subtitle: '',
        icon: 'sparkles',
        highlights: [
          { title: '', desc: '' },
          { title: '', desc: '' },
        ],
        ctaRoute: '',
        ctaLabel: '',
        imageUrl: '',
      },
    ],
  },
  null,
  2
);

export const WHATS_NEW_AI_PROMPT_TEMPLATE = [
  'أريدك أن تعبئ لي قالب JSON التالي لعرض التحديثات الجديدة في تطبيق متين بناءً على الميزات التي سأذكرها لك.',
  'التزم بهذه القواعد بدقة:',
  '- أخرج كود JSON صالحاً فقط دون أي نص خارجه.',
  '- أضف شريحة لكل ميزة أو مجموعة تحسينات داخل المصفوفة slides (من 1 إلى 8 شرائح).',
  `- حقل icon يقبل فقط إحدى هذه القيم: ${WHATS_NEW_ICON_OPTIONS.map((o) => `${o.id} (${o.label})`).join(' | ')}`,
  `- حقل tag المقترح: "ميزة جديدة" أو "تحسين المظهر" أو "الأمان والحماية" أو "تطوير الإدارة" أو "إصلاح مشكلة".`,
  '- حقلا ctaRoute و ctaLabel اختياريان؛ اتركهما "" عند عدم الحاجة، والمسارات المتاحة هي: /encyclopedia , /mushaf , /leaderboard , /challenges , /adhkar , /friends , /settings , /settings?page=myReports',
  '- اترك imageUrl فارغاً "" إلا إذا وفرت لك رابطاً بصيغة https://.',
  '',
  'النسخة الفاضية:',
  WHATS_NEW_EMPTY_AI_TEMPLATE,
  '',
  'الميزات والتحديثات التي أريد تحويلها إلى هذا الكود هي:',
  '[اكتب هنا التحديثات الجديدة...]',
].join('\n');

export const WHATS_NEW_CODE_SAMPLE = JSON.stringify(
  {
    title: 'تحديث التحسينات الشاملة',
    versionLabel: 'v2.6',
    isActive: false,
    slides: [
      {
        tag: 'ميزة جديدة',
        title: 'الموسوعة وسجل بلاغاتي',
        subtitle: 'تطوير واجهة الموسوعة القرآنية وإضافة متابعة البلاغات وردود الإدارة مباشرة من الإعدادات.',
        icon: 'sparkles',
        highlights: [
          { title: 'متابعة البلاغات', desc: 'استعرض حالة بلاغاتك ورد الإدارة الرسمي فور إرساله.' },
          { title: 'تحديث الموسوعة', desc: 'واجهة مطوّرة واختيار سريع للسور والآيات.' },
        ],
        ctaRoute: '/encyclopedia',
        ctaLabel: 'افتح الموسوعة الآن',
      },
      {
        tag: 'تطوير الإدارة',
        title: 'لوحة تحكم وتنبيهات أدق',
        subtitle: 'ربط سجل نشاطات المؤسس بالتوجه المباشر مع تخصيص سجل التنبيهات لكل مشرف.',
        icon: 'shield',
        highlights: [
          { title: 'انتقال ذكي من السجل', desc: 'اضغط على أي نشاط للتوجه إلى العنصر وإضاءته تلقائياً.' },
        ],
      },
    ],
  },
  null,
  2
);

export type ParseWhatsNewCodeResult =
  | {
      ok: true;
      album: {
        title: string;
        versionLabel: string;
        isActive?: boolean;
        slides: WhatsNewSlide[];
      };
    }
  | { ok: false; error: string };

/**
 * Parses a pasted JSON code block (tolerating markdown ```json fences and trailing commas)
 * into a validated WhatsNewAlbum draft ready for instant visual preview & saving.
 */
export function parseWhatsNewCodeInput(rawCode: string): ParseWhatsNewCodeResult {
  const raw = String(rawCode || '').trim();
  if (!raw) {
    return { ok: false, error: 'يرجى لصق كود التحديث أولاً' };
  }

  let cleaned = raw;
  const fenceMatch = cleaned.match(/^```(?:json|js|ts|javascript|typescript)?\s*\n?([\s\S]*?)\n?```$/i);
  if (fenceMatch && fenceMatch[1] != null) {
    cleaned = fenceMatch[1].trim();
  }
  // Remove trailing commas before closing object/array brackets
  cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { ok: false, error: 'صيغة الكود غير صحيحة — تأكد من نسخ كود JSON كاملاً دون نقص' };
  }

  const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.album && typeof parsed.album === 'object'
    ? parsed.album
    : parsed;

  const rawSlides: any[] = Array.isArray(root)
    ? root
    : Array.isArray(root?.slides)
      ? root.slides
      : [];

  if (rawSlides.length === 0) {
    return { ok: false, error: 'لم يتم العثور على شرائح (slides) صالحة داخل الكود' };
  }

  const normalizedSlides: WhatsNewSlide[] = rawSlides
    .slice(0, 12)
    .map((s: any, idx: number): WhatsNewSlide => {
      const iconCandidate = String(s?.icon || '').trim();
      const rawHighlights: any[] = Array.isArray(s?.highlights) ? s.highlights : [];
      const highlights: WhatsNewHighlight[] = rawHighlights
        .slice(0, 6)
        .map((h: any): WhatsNewHighlight | null => {
          if (typeof h === 'string') {
            const t = h.trim().slice(0, 120);
            return t ? { title: t, desc: '' } : null;
          }
          if (h && typeof h === 'object') {
            const t = String(h.title || '').trim().slice(0, 120);
            const d = String(h.desc || '').trim().slice(0, 200);
            return t || d ? { title: t, desc: d } : null;
          }
          return null;
        })
        .filter((h): h is WhatsNewHighlight => Boolean(h));

      const ctaRoute = typeof s?.ctaRoute === 'string' && s.ctaRoute.startsWith('/') ? s.ctaRoute.slice(0, 120) : '';
      const ctaLabel = ctaRoute && typeof s?.ctaLabel === 'string' ? s.ctaLabel.trim().slice(0, 40) : '';

      return {
        id: typeof s?.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 64) : `slide-${Date.now()}-${idx + 1}`,
        tag: String(s?.tag || '').trim().slice(0, 40) || 'ميزة جديدة',
        title: String(s?.title || '').trim().slice(0, 120),
        subtitle: String(s?.subtitle || '').trim().slice(0, 280),
        icon: VALID_ICON_IDS.has(iconCandidate) ? iconCandidate : 'sparkles',
        highlights,
        imageUrl: sanitizeImportImageUrl(s?.imageUrl),
        ctaRoute,
        ctaLabel: ctaLabel || (ctaRoute ? 'انتقل الآن' : ''),
      };
    })
    .filter((s) => s.title.length > 0);

  if (normalizedSlides.length === 0) {
    return { ok: false, error: 'كل شريحة يجب أن تحتوي على عنوان (title) غير فارغ' };
  }

  const albumObj = Array.isArray(root) ? null : root;
  const parsedTitle = String(albumObj?.title || '').trim().slice(0, 120) || 'تحديثات تطبيق متين';
  const parsedVersion = String(albumObj?.versionLabel || '').trim().slice(0, 40) || 'جديد';

  return {
    ok: true,
    album: {
      title: parsedTitle,
      versionLabel: parsedVersion,
      ...(typeof albumObj?.isActive === 'boolean' ? { isActive: albumObj.isActive } : {}),
      slides: normalizedSlides,
    },
  };
}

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

  // Quick Code-to-Design importer modal
  const [isCodeModalOpen, setIsCodeModalOpen] = useState(false);
  useBackLayer(isEditorOpen, () => setIsEditorOpen(false));
  useBackLayer(isCodeModalOpen, () => setIsCodeModalOpen(false));
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [isGuideExpanded, setIsGuideExpanded] = useState(true);
  const [copiedKind, setCopiedKind] = useState<'blank' | 'prompt' | null>(null);

  const handleCopyHelper = async (kind: 'blank' | 'prompt', text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKind(kind);
      window.setTimeout(() => {
        setCopiedKind((prev) => (prev === kind ? null : prev));
      }, 2200);
    }
  };

  const liveCodeParse = codeInput.trim() ? parseWhatsNewCodeInput(codeInput) : null;

  const openCodeImporter = () => {
    setCodeError(null);
    setCodeInput('');
    setIsCodeModalOpen(true);
  };

  const applyCodeToDesign = () => {
    const res = parseWhatsNewCodeInput(codeInput);
    if (!('album' in res)) {
      setCodeError(res.error);
      return;
    }
    const { album } = res;
    setError(null);
    setCodeError(null);
    setEditingId(null);
    setTitle(album.title);
    setVersionLabel(album.versionLabel);
    setIsActive(typeof album.isActive === 'boolean' ? album.isActive : albums.every((a) => !a.isActive));
    setBumpRevision(false);
    setSlides(album.slides);
    setIsEditorOpen(true);
    setIsCodeModalOpen(false);
    setPreviewAlbum({
      id: 'preview-from-code',
      title: album.title,
      versionLabel: album.versionLabel,
      isActive: typeof album.isActive === 'boolean' ? album.isActive : true,
      revision: 1,
      slides: album.slides,
    });
    setNotice('تم تحويل الكود إلى التصميم بنجاح؛ راجع المعاينة ثم اضغط «حفظ ألبوم التحديثات» للنشر');
  };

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
            <Megaphone className="w-[18px] h-[18px]" />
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
            onClick={openCodeImporter}
            data-whats-new-import-code
            className="px-3.5 py-2 rounded-xl bg-[#fef3c7]/80 hover:bg-[#fef3c7] dark:bg-regalGold-500/15 dark:hover:bg-regalGold-500/25 border-[0.5px] border-[#fde68a] dark:border-regalGold-500/30 text-[#92400e] dark:text-regalGold-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Code2 className="w-4 h-4" />
            <span>استيراد من كود</span>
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
          <Megaphone className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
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

      {/* AI Authoring Guide & Blank JSON Template */}
      <div
        data-whats-new-ai-guide
        className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setIsGuideExpanded((v) => !v)}
          className="w-full p-3.5 sm:p-4 flex items-center justify-between gap-3 text-right hover:bg-[#faf8f2]/70 dark:hover:bg-obsidian-850/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-[10px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0">
              <BookOpen className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                طريقة كتابة الكود والقالب الفارغ للذكاء الاصطناعي (AI)
              </h4>
              <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">
                انسخ القالب الفارغ أو البرومبت الجاهز وأرسله لأي AI مع قائمة إضافاتك ليجهّز لك الكود فوراً
              </p>
            </div>
          </div>
          <ChevronDown className={`w-4 h-4 text-[#78716c] shrink-0 transition-transform ${isGuideExpanded ? 'rotate-180' : ''}`} />
        </button>

        {isGuideExpanded && (
          <div className="px-3.5 sm:px-4 pb-4 pt-1 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 space-y-3.5">
            {/* Field explanations */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 space-y-1">
                <div className="font-bold text-[#064e3b] dark:text-holyEmerald-300">حقول الألبوم الرئيسية</div>
                <p className="text-[11px] text-[#57534e] dark:text-regalGold-200 leading-relaxed">
                  <code className="font-mono font-bold" dir="ltr">title</code>: عنوان التحديث العام.{' '}
                  <code className="font-mono font-bold" dir="ltr">versionLabel</code>: رقم الإصدار مثل <code dir="ltr">v2.7</code>.{' '}
                  <code className="font-mono font-bold" dir="ltr">isActive</code>: اجعلها <code dir="ltr">true</code> للإظهار للمستخدمين عند الحفظ أو <code dir="ltr">false</code> للمسودة.
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 space-y-1">
                <div className="font-bold text-[#064e3b] dark:text-holyEmerald-300">حقول كل شريحة (slides)</div>
                <p className="text-[11px] text-[#57534e] dark:text-regalGold-200 leading-relaxed">
                  <code className="font-mono font-bold" dir="ltr">tag</code> (الوسم)، <code className="font-mono font-bold" dir="ltr">title</code> (العنوان)،{' '}
                  <code className="font-mono font-bold" dir="ltr">subtitle</code> (الوصف)،{' '}
                  <code className="font-mono font-bold" dir="ltr">highlights</code> (نقاط <code dir="ltr">title</code> و <code dir="ltr">desc</code>)، وزر انتقال اختياري (<code dir="ltr">ctaRoute</code> + <code dir="ltr">ctaLabel</code>).
                </p>
              </div>
            </div>

            {/* Allowed icons & routes pills */}
            <div className="p-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 space-y-1.5">
              <div className="text-[11px] font-bold text-[#57534e] dark:text-regalGold-200">
                قيم الأيقونات المدعومة في <code className="font-mono" dir="ltr">icon</code>:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WHATS_NEW_ICON_OPTIONS.map((o) => (
                  <span
                    key={o.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[10px] font-medium text-[#1c1917] dark:text-regalGold-100"
                  >
                    <code className="font-mono font-bold text-[#065f46] dark:text-holyEmerald-300" dir="ltr">{o.id}</code>
                    <span className="text-[#78716c]">({o.label})</span>
                  </span>
                ))}
              </div>
              <div className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 pt-1">
                المسارات المتاحة لـ <code className="font-mono font-bold" dir="ltr">ctaRoute</code>:{' '}
                <span className="font-mono text-[10px]" dir="ltr">
                  /encyclopedia , /mushaf , /leaderboard , /challenges , /adhkar , /friends , /settings , /settings?page=myReports
                </span>
              </div>
            </div>

            {/* Blank JSON copy box */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                  النسخة الفاضية الجاهزة (أعطها لأي AI مع قائمة إضافاتك):
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyHelper('blank', WHATS_NEW_EMPTY_AI_TEMPLATE)}
                    data-whats-new-copy-blank
                    className="px-3 py-1.5 rounded-xl bg-[#faf8f2] hover:bg-[#f5f0e1] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKind === 'blank' ? <Check className="w-3.5 h-3.5 text-[#065f46]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKind === 'blank' ? 'تم نسخ القالب الفارغ' : 'نسخ النسخة الفاضية'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyHelper('prompt', WHATS_NEW_AI_PROMPT_TEMPLATE)}
                    data-whats-new-copy-ai-prompt
                    className="px-3 py-1.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKind === 'prompt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKind === 'prompt' ? 'تم نسخ البرومبت الكامل' : 'نسخ برومبت جاهز + القالب لأي AI'}</span>
                  </button>
                </div>
              </div>

              <pre
                dir="ltr"
                data-whats-new-blank-template
                className="p-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] font-mono text-[#1c1917] dark:text-regalGold-100 overflow-x-auto max-h-64 leading-relaxed text-left"
              >
                {WHATS_NEW_EMPTY_AI_TEMPLATE}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Code-to-Design Modal */}
      {isCodeModalOpen && (
        <div
          data-whats-new-code-modal
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs overflow-y-auto"
          onClick={() => setIsCodeModalOpen(false)}
        >
          <div
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-obsidian-900 w-full max-w-xl rounded-[20px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 sm:p-5 space-y-3.5 max-h-[90vh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 flex items-center justify-center shrink-0">
                  <Code2 className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                    تحويل كود إلى تصميم التحديثات
                  </h4>
                  <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">
                    الصق كود JSON هنا واضغط أوكي ليظهر التصميم الفخم فوراً
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCodeModalOpen(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-full text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#57534e] dark:text-regalGold-200">
                كود التحديث (JSON):
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCodeError(null);
                    setCodeInput(WHATS_NEW_CODE_SAMPLE);
                  }}
                  data-whats-new-fill-sample
                  className="px-2.5 py-1 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] font-bold text-[#064e3b] dark:text-holyEmerald-300 cursor-pointer"
                >
                  تعبئة مثال جاهز
                </button>
                {codeInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setCodeInput('');
                      setCodeError(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] font-bold text-[#78716c] cursor-pointer"
                  >
                    مسح
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={11}
              dir="ltr"
              value={codeInput}
              onChange={(e) => {
                setCodeInput(e.target.value);
                if (codeError) setCodeError(null);
              }}
              data-whats-new-code-input
              placeholder={'{\n  "title": "تحديث جديد",\n  "versionLabel": "v2.6",\n  "slides": [ ... ]\n}'}
              className="w-full px-3 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-mono text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400 resize-y"
            />

            {liveCodeParse && (
              <div
                className={`p-2.5 rounded-xl border-[0.5px] text-xs font-bold flex items-center gap-2 ${
                  'album' in liveCodeParse
                    ? 'bg-[#ecfdf5] dark:bg-holyEmerald-950/30 border-[#a7f3d0] text-[#065f46] dark:text-holyEmerald-300'
                    : 'bg-[#fef3c7]/60 dark:bg-amber-950/30 border-[#fde68a] text-[#92400e] dark:text-amber-300'
                }`}
              >
                {'album' in liveCodeParse ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      جاهز للتحويل: «{liveCodeParse.album.title}» ({liveCodeParse.album.versionLabel}) — {liveCodeParse.album.slides.length} شرائح
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{liveCodeParse.error}</span>
                  </>
                )}
              </div>
            )}

            {codeError && !liveCodeParse && (
              <div className="p-2.5 rounded-xl bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{codeError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
              <button
                type="button"
                onClick={() => setIsCodeModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#57534e] dark:text-regalGold-200 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={applyCodeToDesign}
                data-whats-new-convert-btn
                className="px-5 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>أوكي — تحويل للديزاين ومعاينة</span>
              </button>
            </div>
          </div>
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

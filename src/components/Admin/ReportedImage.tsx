/**
 * Admin dashboard, inside a report about an image of the chat or of a group. Covered until the admin asks for it, and asked from the server
 * only then: each opening is in the activity log. Nothing to save it with, and covering it again forgets it.
 * Server: api/_lib/chatImageAdmin.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, ImageOff, Loader2 } from 'lucide-react';

export default function ReportedImage({ reportId, size, token, section = 'reports', view = 'image' }: { reportId: string; /** Not known for what a deleted account left. */ size?: { width: number; height: number }; token: string; view?: 'image' | 'kept-file'; /** Whose reports: each has its own permission. */ section?: 'reports' | 'groups' }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const show = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin?action=${section}&view=${view}&reportId=${encodeURIComponent(reportId)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/jpeg')) throw new Error((await res.json().catch(() => null))?.message || 'تعذر فتح الصورة');
      const blob = await res.blob();
      if (here.current) setUrl(URL.createObjectURL(blob));
    } catch (e: any) {
      if (here.current) setError(e?.message || 'تعذر فتح الصورة');
    } finally {
      if (here.current) setLoading(false);
    }
  };

  if (url) {
    return (
      <div data-reported-image="open" className="space-y-1.5" onContextMenu={(e) => e.preventDefault()}>
        <img src={url} alt="الصورة المبلَّغ عنها" draggable={false} style={size && { aspectRatio: `${size.width} / ${size.height}` }} className="max-w-full max-h-[60vh] mx-auto rounded-lg object-contain pointer-events-none select-none" />
        <button type="button" onClick={() => setUrl(null)} className="w-full min-h-9 rounded-lg bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 font-bold flex items-center justify-center gap-1.5 cursor-pointer">
          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />تغطية الصورة
        </button>
      </div>
    );
  }
  return (
    <button
      type="button" data-reported-image="covered" disabled={loading} onClick={() => void show()}
      className="w-full min-h-24 px-3 py-3 rounded-lg bg-[#292524] text-white flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer disabled:cursor-default"
    >
      {loading ? <Loader2 role="status" aria-label="جاري فتح الصورة" className="w-5 h-5 animate-spin" /> : error ? <ImageOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
      {error ? <span role="alert" className="font-bold">{error}</span> : <span className="font-bold">صورة مغطاة، اضغط لعرضها</span>}
      <span className="text-[10px] opacity-75">{error ? 'اضغط للمحاولة مرة أخرى' : 'يُسجَّل فتحها في سجل النشاط'}</span>
    </button>
  );
}

// الكلمات بعد التسوية (قبل حذف المسافات): لمعرفة هل الإجابة كلمة واحدة أم أكثر
export function normalizeArabicWords(input: string = ''): string[] {
  const s = String(input)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // التشكيل والتطويل
    .replace(/[أإآٱ]/g, 'ا')                       // توحيد الألف
    .replace(/ة/g, 'ه')                            // التاء المربوطة -> هاء
    .replace(/ى/g, 'ي')                            // الألف المقصورة -> ياء
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // ٠-٩ -> 0-9
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)) // ۰-۹ (فارسية) -> 0-9
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')             // إزالة الرموز
    .replace(/\s+/g, ' ')
    .trim();
  // "ابن" و "بن" متطابقتان
  return s ? s.split(' ').map((w) => (w === 'ابن' || w === 'بن' ? 'بن' : w)) : [];
}

// تسوية النص العربي لتجاهل الأخطاء الإملائية البسيطة
// تجاهل المسافات كلياً (عبد الله = عبدالله)
export function normalizeArabic(input: string = ''): string {
  return normalizeArabicWords(input).join('');
}

// الإجابة المخزنة قد تحتوي عدة صيغ مقبولة مفصولة بـ |
export function isAnswerCorrect(userAnswer: string, storedAnswer: string): boolean {
  const u = normalizeArabic(userAnswer);
  if (!u) return false;
  return String(storedAnswer)
    .split('|')
    .some((a) => normalizeArabic(a) === u);
}


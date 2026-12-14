export * from '../../api/_lib/islamicOccasions';

/**
 * Background sync with Aladhan API to cache verified Hijri dates
 */
export async function syncAladhanHijri(date: Date = new Date()): Promise<void> {
  try {
    const dayStr = String(date.getDate()).padStart(2, '0');
    const monthStr = String(date.getMonth() + 1).padStart(2, '0');
    const yearStr = date.getFullYear();
    const cacheKey = `quran_hijri_aladhan_${dayStr}_${monthStr}_${yearStr}`;

    if (localStorage.getItem(cacheKey)) return;

    const res = await fetch(`https://api.aladhan.com/v1/gToH/${dayStr}-${monthStr}-${yearStr}`);
    if (res.ok) {
      const json = await res.json();
      if (json?.data?.hijri) {
        localStorage.setItem(cacheKey, JSON.stringify(json.data.hijri));
      }
    }
  } catch {
    // Fail silently, local calculation is fully accurate
  }
}

# حدود الآيات في المصحف (mushaf-regions)

يولّد `src/data/quran/ayahBounds.json` من صور المصحف نفسها (`public/quran-pages/*.webp`)، بدل بيانات من مصدر آخر لا تطابق الصور.

- يبحث عن علامات نهاية الآية في كل صفحة، ويتحقق أن عددها = عدد آيات الصفحة (من `PageRepository.ts`).
- يرسم لكل آية مستطيلاً لكل سطر: من بعد علامة الآية السابقة إلى علامتها، ويتخطى أسطر عنوان السورة والبسملة.
- يكتب `report.json` (العدد لكل صفحة ومواضع العلامات)، وتستعمله الاختبارات.

أداة تطوير فقط (Python)، لا تُشحن مع التطبيق. التشغيل من جذر المستودع:

```bash
python3 -m venv .venv-mushaf && .venv-mushaf/bin/pip install -r scripts/mushaf-regions/requirements.txt
.venv-mushaf/bin/python scripts/mushaf-regions/build_ayah_bounds.py
```

- `--overlays out/` يرسم صورة تحقق لكل صفحة.
- `--pages 1 2 50` يفحص صفحات محددة فقط ولا يكتب شيئاً.
- إذا فشلت أي صفحة في الفحص، يتوقف دون كتابة الملف.

إذا تغيّرت صور المصحف، أعد تشغيله ثم شغّل `node --import tsx --test tests/mushaf-ayah-bounds.test.ts`.

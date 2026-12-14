/**
 * Pure Islamic occasions, Hijri calendar conversion, and 1-day-before reminder generator.
 * Shared by both the client (src/services/IslamicOccasionsService.ts) and the server cron
 * (api/_lib/cronOccasions.ts) so occasion IDs, dates, titles, and virtues stay 100% aligned.
 */

export interface HijriDateInfo {
  day: number;
  month: number;
  year: number;
  dayName: string;
  monthName: string;
  formatted: string;
}

export interface IslamicOccasion {
  id: string;
  title: string;
  categoryLabel: string;
  timingBadge: string;
  daysRemaining: number;
  hijriDateText: string;
  gregorianDateText: string;
  shortDescription: string;
  virtue: string;
  hadith: string;
  hadithSource: string;
  hadithExplanation?: string;
  recommendedActs: string[];
  type: 'fasting' | 'friday' | 'white_days' | 'eid' | 'annual_season' | 'dhikr';
  iconType: 'moon' | 'sunrise' | 'calendar' | 'sparkles' | 'heart';
}

export interface OccasionReminderPayload {
  occasionId: string;
  title: string;
  body: string;
  targetUrl: string;
  daysRemaining: number;
}

export const HIJRI_MONTHS_AR = [
  'المحرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

/**
 * Normalizes any Date into a UTC-noon date representing its calendar day, avoiding timezone
 * midnight shifts when doing day-by-day arithmetic.
 */
function toUtcNoonDay(year: number, monthIndexZero: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndexZero, day, 12, 0, 0));
}

/**
 * Extracts a Makkah (Asia/Riyadh, UTC+3) calendar Date normalized to UTC noon for server crons.
 */
export function getMakkahReferenceDate(now: Date = new Date()): Date {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(now);
    const y = parseInt(parts.find((p) => p.type === 'year')?.value || '', 10);
    const m = parseInt(parts.find((p) => p.type === 'month')?.value || '', 10);
    const d = parseInt(parts.find((p) => p.type === 'day')?.value || '', 10);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
      return toUtcNoonDay(y, m - 1, d);
    }
  } catch {
    // Fallback below
  }
  const makkahMs = now.getTime() + 3 * 60 * 60 * 1000;
  const shifted = new Date(makkahMs);
  return toUtcNoonDay(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

function getHijriDateOnUtcNoon(utcNoonDate: Date): HijriDateInfo {
  try {
    const formatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    });
    const parts = formatter.formatToParts(utcNoonDate);
    const day = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
    const month = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10);
    const year = parseInt(parts.find((p) => p.type === 'year')?.value || '1448', 10);

    const dayName = utcNoonDate.toLocaleDateString('ar-SA', { timeZone: 'UTC', weekday: 'long' });
    const monthName = HIJRI_MONTHS_AR[month - 1] || 'شهر هجري';
    const formatted = `${day} ${monthName} ${year} هـ`;

    return { day, month, year, dayName, monthName, formatted };
  } catch {
    const dayName = utcNoonDate.toLocaleDateString('ar-SA', { timeZone: 'UTC', weekday: 'long' });
    return {
      day: 1,
      month: 1,
      year: 1448,
      dayName,
      monthName: 'المحرم',
      formatted: '1 المحرم 1448 هـ',
    };
  }
}

function formatGregorianAr(utcNoonDate: Date): string {
  return utcNoonDate.toLocaleDateString('ar-SA', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function normalizeStartUtcNoon(date: Date = new Date()): Date {
  return toUtcNoonDay(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Standard Umm al-Qura Hijri conversion
 */
export function getHijriDate(date: Date = new Date()): HijriDateInfo {
  return getHijriDateOnUtcNoon(normalizeStartUtcNoon(date));
}

function formatBadge(days: number): string {
  if (days === 0) return 'اليوم';
  if (days === 1) return 'غداً';
  if (days === 2) return 'بعد يومين';
  if (days >= 3 && days <= 10) return `بعد ${days} أيام`;
  return `بعد ${days} يوماً`;
}

function findNextHijriDate(
  targetMonth: number,
  targetDay: number,
  baseUtcNoon: Date
): { date: Date; daysRemaining: number; hijri: HijriDateInfo } | null {
  for (let i = 0; i < 366; i++) {
    const cur = new Date(baseUtcNoon.getTime() + i * 86_400_000);
    const h = getHijriDateOnUtcNoon(cur);
    if (h.month === targetMonth && h.day === targetDay) {
      return { date: cur, daysRemaining: i, hijri: h };
    }
  }
  return null;
}

function findNextWeekday(
  targetDayOfWeek: number,
  baseUtcNoon: Date
): { date: Date; daysRemaining: number; hijri: HijriDateInfo } {
  for (let i = 0; i < 7; i++) {
    const cur = new Date(baseUtcNoon.getTime() + i * 86_400_000);
    if (cur.getUTCDay() === targetDayOfWeek) {
      return { date: cur, daysRemaining: i, hijri: getHijriDateOnUtcNoon(cur) };
    }
  }
  return { date: baseUtcNoon, daysRemaining: 0, hijri: getHijriDateOnUtcNoon(baseUtcNoon) };
}

function buildUpcomingOccasionsFromBase(limit: number, baseUtcNoon: Date): IslamicOccasion[] {
  const occasions: IslamicOccasion[] = [];
  const currentHijri = getHijriDateOnUtcNoon(baseUtcNoon);

  // 1. صيام الإثنين القادم
  const nextMon = findNextWeekday(1, baseUtcNoon);
  occasions.push({
    id: `monday-${nextMon.date.toISOString().split('T')[0]}`,
    title: 'صيام يوم الإثنين',
    categoryLabel: 'سُنّة أسبوعية مؤكدة',
    timingBadge: formatBadge(nextMon.daysRemaining),
    daysRemaining: nextMon.daysRemaining,
    hijriDateText: nextMon.hijri.formatted,
    gregorianDateText: formatGregorianAr(nextMon.date),
    shortDescription: 'تُعرض فيه الأعمال على الله، ويوم وُلد فيه النبي ﷺ',
    virtue: 'كان النبي ﷺ يتحرى صيام الإثنين ويقول: «تُعرَضُ الأعمالُ يومَ الإثنين والخميسِ، فأُحِبُّ أن يُعرَضَ عملي وأنا صائمٌ».',
    hadith: '«ذاكَ يَوْمٌ وُلِدْتُ فِيهِ، وَيَوْمٌ بُعِثْتُ، أَوْ أُنْزِلَ عَلَيَّ فِيهِ»',
    hadithSource: 'صحيح مسلم (1162)',
    hadithExplanation: 'شكر الله تعالى على نعمة بعثة النبي ﷺ ونزول القرآن، وعرض الطاعات وهو صائم.',
    recommendedActs: [
      'تبييت نية صيام الإثنين تطوعاً وتقرباً إلى الله',
      'الحرص على أكلة السحور لبركتها',
      'صلاة الضحى والتبكير للصلوات المكتوبة',
      'الدعاء عند الفطر فإن للصائم دعوة لا تُرد',
    ],
    type: 'fasting',
    iconType: 'sunrise',
  });

  // 2. صيام الخميس القادم
  const nextThu = findNextWeekday(4, baseUtcNoon);
  occasions.push({
    id: `thursday-${nextThu.date.toISOString().split('T')[0]}`,
    title: 'صيام يوم الخميس',
    categoryLabel: 'سُنّة أسبوعية مؤكدة',
    timingBadge: formatBadge(nextThu.daysRemaining),
    daysRemaining: nextThu.daysRemaining,
    hijriDateText: nextThu.hijri.formatted,
    gregorianDateText: formatGregorianAr(nextThu.date),
    shortDescription: 'يوم تُعرض فيه الأعمال على الله تعالى ويُستحب صيامه',
    virtue: 'يوم مبارك تُرفع فيه صحائف الأعمال الأسبوعية إلى رب العالمين، والصيام خير ما تُختم به الأعمال وتُعرض به.',
    hadith: '«تُعْرَضُ الأَعْمَالُ يَوْمَ الإِثْنَيْنِ وَالخَمِيسِ، فَأُحِبُّ أَنْ يُعْرَضَ عَمَلِي وَأَنَا صَائِمٌ»',
    hadithSource: 'سنن الترمذي (747) وقال حديث حسن',
    recommendedActs: [
      'تبييت نية صوم نافلة الخميس من الليل',
      'ملازمة الاستغفار والذكر طيلة نهار الصيام',
      'الصدقة وتفقد المحتاجين والأقارب',
      'الدعاء للمسلمين والوالدين عند الإفطار',
    ],
    type: 'fasting',
    iconType: 'sunrise',
  });

  // 3. سُنن وفضائل يوم الجمعة
  const nextFri = findNextWeekday(5, baseUtcNoon);
  occasions.push({
    id: `friday-${nextFri.date.toISOString().split('T')[0]}`,
    title: 'سُنن وفضائل يوم الجمعة',
    categoryLabel: 'عيد الأسبوع وسيد الأيام',
    timingBadge: formatBadge(nextFri.daysRemaining),
    daysRemaining: nextFri.daysRemaining,
    hijriDateText: nextFri.hijri.formatted,
    gregorianDateText: formatGregorianAr(nextFri.date),
    shortDescription: 'قراءة سورة الكهف، كثرة الصلاة على النبي ﷺ، وساعة الاستجابة',
    virtue: 'خير يوم طلعت عليه الشمس؛ فيه خُلق آدم وفيه أُدخل الجنة وفيه أُخرج منها، وفيه ساعة لا يوافقها عبد مسلم يسأل الله خيراً إلا أعطاه إياه.',
    hadith: '«مَن قَرَأَ سُورَةَ الكَهْفِ في يَومِ الجُمُعَةِ، أَضَاءَ له مِنَ النُّورِ ما بيْنَ الجُمُعَتَيْنِ»',
    hadithSource: 'المستدرك للحاكم وصححه الألباني',
    hadithExplanation: 'النور يكون نوراً معنوياً في القلب وهداية في البصيرة، ونوراً يوم القيامة يسعى بين يديه.',
    recommendedActs: [
      'قراءة سورة الكهف كاملة في يومها أو ليلتها',
      'الإكثار من الصلاة والسلام على رسول الله ﷺ',
      'الغسل والتطيب ولبس أحسن الثياب والتبكير لصلاة الجمعة',
      'تحري ساعة الإجابة (آخر ساعة من عصر الجمعة)',
    ],
    type: 'friday',
    iconType: 'heart',
  });

  // 4. صيام الأيام البيض (13، 14، 15)
  let whiteDaysTarget: { date: Date; daysRemaining: number; hijri: HijriDateInfo } | null = null;
  const isCurrentlyWhiteDays =
    currentHijri.day >= 13 &&
    currentHijri.day <= 15 &&
    !(currentHijri.month === 12 && currentHijri.day === 13);

  if (isCurrentlyWhiteDays) {
    whiteDaysTarget = { date: baseUtcNoon, daysRemaining: 0, hijri: currentHijri };
  } else if (currentHijri.day < 13) {
    whiteDaysTarget = findNextHijriDate(currentHijri.month, 13, baseUtcNoon);
  } else {
    const nextHijriMonth = currentHijri.month === 12 ? 1 : currentHijri.month + 1;
    whiteDaysTarget = findNextHijriDate(nextHijriMonth, 13, baseUtcNoon);
  }

  if (whiteDaysTarget) {
    const monthName = whiteDaysTarget.hijri.monthName;
    const isOngoing = whiteDaysTarget.daysRemaining === 0;
    occasions.push({
      id: `white-days-${whiteDaysTarget.hijri.year}-${whiteDaysTarget.hijri.month}`,
      title: 'صيام الأيام البيض',
      categoryLabel: 'سُنّة شهرية مباركة',
      timingBadge: isOngoing ? 'اليوم' : formatBadge(whiteDaysTarget.daysRemaining),
      daysRemaining: whiteDaysTarget.daysRemaining,
      hijriDateText: `13 و 14 و 15 ${monthName} ${whiteDaysTarget.hijri.year} هـ`,
      gregorianDateText: isOngoing
        ? `الأيام البيض جارية الآن (${monthName})`
        : `تبدأ ${formatGregorianAr(whiteDaysTarget.date)}`,
      shortDescription: `صيام 13 و 14 و 15 ${monthName} كصيام الدهر كله`,
      virtue: 'وصية رسول الله ﷺ لأصحابه، والحسنة بعشر أمثالها؛ فصيام ثلاثة أيام من كل شهر يعادل صيام الشهر كله (30 يوماً)، فمن داوم عليها فكأنما صام الدهر كله.',
      hadith: '«صِيَامُ ثَلَاثَةِ أَيَّامٍ مِنْ كُلِّ شَهْرٍ صِيَامُ الدَّهْرِ، وَهِيَ أَيَّامُ الْبِيضِ: صَبِيحَةُ ثَلَاثَ عَشْرَةَ، وَأَرْبَعَ عَشْرَةَ، وَخَمْسَ عَشْرَةَ»',
      hadithSource: 'سنن النسائي (2420) بإسناد حسن، وصحيح البخاري (1975)',
      hadithExplanation: 'سُميت بيضاً لابيضاض لياليها بنور القمر حين يكتمل بدراً في السماء.',
      recommendedActs: [
        'تبييت نية صيام الأيام البيض كاملة (13 و 14 و 15)',
        'استغلال ساعات الصيام بالدعاء والذكر وتلاوة القرآن',
        'الحرص على السحور وتعجيل الفطر',
        'تذكير الأهل والإخوان بصيامها لنيل مثل أجرهم',
      ],
      type: 'white_days',
      iconType: 'moon',
    });
  }

  // 5. شهر رمضان المبارك (1 رمضان)
  const nextRamadan = findNextHijriDate(9, 1, baseUtcNoon);
  if (nextRamadan) {
    occasions.push({
      id: `ramadan-start-${nextRamadan.hijri.year}`,
      title: 'شهر رمضان المبارك',
      categoryLabel: 'سيد الشهور وفريضة الصيام',
      timingBadge: formatBadge(nextRamadan.daysRemaining),
      daysRemaining: nextRamadan.daysRemaining,
      hijriDateText: `1 رمضان ${nextRamadan.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextRamadan.date),
      shortDescription: 'شهر الصيام والقرآن والرحمة والمغفرة والعتق من النيران',
      virtue: 'تُفتح فيه أبواب الجنان، وتُغلق أبواب النيران، وتُصفد الشياطين، وفيه ليلة القدر التي هي خير من ألف شهر.',
      hadith: '«مَن صامَ رَمَضانَ إيمانًا واحْتِسابًا، غُفِرَ له ما تَقَدَّمَ مِن ذَنْبِهِ»',
      hadithSource: 'صحيح البخاري (38) ومسلم (760)',
      recommendedActs: [
        'الاستعداد النفسي والروحي بالتوبة الصادقة',
        'وضع خطة لختم القرآن ومدارسته في رمضان',
        'المحافظة على صلاة التراويح وقيام الليل',
        'الجود والصدقة وإفطار الصائمين',
      ],
      type: 'annual_season',
      iconType: 'moon',
    });
  }

  // 6. العشر الأواخر من رمضان وليلة القدر (21 رمضان)
  const nextLastTen = findNextHijriDate(9, 21, baseUtcNoon);
  if (nextLastTen) {
    occasions.push({
      id: `laylat-qadr-${nextLastTen.hijri.year}`,
      title: 'العشر الأواخر وليلة القدر',
      categoryLabel: 'أعظم ليالي العام',
      timingBadge: formatBadge(nextLastTen.daysRemaining),
      daysRemaining: nextLastTen.daysRemaining,
      hijriDateText: `21 رمضان ${nextLastTen.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextLastTen.date),
      shortDescription: 'ليالٍ مباركات فيها ليلة القدر خير من ألف شهر (83 سنة)',
      virtue: 'كان النبي ﷺ إذا دخلت العشر شد مئزره وأحيا ليله وأيقظ أهله طلباً لليلة القدر وغفراناً للذنوب.',
      hadith: '«تَحَرَّوْا لَيْلَةَ القَدْرِ في العَشْرِ الأَوَاخِرِ مِن رَمَضَانَ»',
      hadithSource: 'صحيح البخاري (2020)',
      recommendedActs: [
        'إحياء الليالي الوترية بالصلاة والقرآن',
        'الإكثار من دعاء: «اللهم إنك عفو تحب العفو فاعف عني»',
        'الاعتكاف لمن تيسر له والاعتكاف الجزئي بالمسجد',
        'الصدقة في كل ليلة من ليالي العشر',
      ],
      type: 'annual_season',
      iconType: 'sparkles',
    });
  }

  // 7. عيد الفطر المبارك (1 شوال)
  const nextEidFitr = findNextHijriDate(10, 1, baseUtcNoon);
  if (nextEidFitr) {
    occasions.push({
      id: `eid-fitr-${nextEidFitr.hijri.year}`,
      title: 'عيد الفطر المبارك',
      categoryLabel: 'عيد المسلمين وفرحة الصائمين',
      timingBadge: formatBadge(nextEidFitr.daysRemaining),
      daysRemaining: nextEidFitr.daysRemaining,
      hijriDateText: `1 شوال ${nextEidFitr.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextEidFitr.date),
      shortDescription: 'يوم الجائزة والفرح بتمام صيام شهر رمضان (يحرم صيامه)',
      virtue: 'يوم شكره تعالى وإظهار الفرح بالهداية وإتمام الصيام: ﴿وَلِتُكْمِلُوا الْعِدَّةَ وَلِتُكَبِّرُوا اللَّهَ عَلَىٰ مَا هَدَاكُمْ﴾.',
      hadith: '«إنَّ لِكُلِّ قَوْمٍ عِيدًا وهذا عِيدُنا»',
      hadithSource: 'صحيح البخاري (952) ومسلم (892)',
      recommendedActs: [
        'إخراج زكاة الفطر قبل صلاة العيد طُهرةً للصائم',
        'التكبير من غروب شمس آخر يوم من رمضان حتى صلاة العيد',
        'الاغتسال ولبس أحسن الثياب والتطيب للرجال',
        'أداء صلاة العيد وصلة الأرحام وإفشاء السلام',
      ],
      type: 'eid',
      iconType: 'sparkles',
    });
  }

  // 8. صيام الست من شوال (2 شوال)
  const nextShawwalSix = findNextHijriDate(10, 2, baseUtcNoon);
  if (nextShawwalSix) {
    occasions.push({
      id: `shawwal-six-${nextShawwalSix.hijri.year}`,
      title: 'صيام الست من شوال',
      categoryLabel: 'سُنّة نبوية مباركة',
      timingBadge: formatBadge(nextShawwalSix.daysRemaining),
      daysRemaining: nextShawwalSix.daysRemaining,
      hijriDateText: `شهر شوال ${nextShawwalSix.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextShawwalSix.date),
      shortDescription: 'من صام رمضان ثم أتبعه ستاً من شوال كان كصيام الدهر',
      virtue: 'رمضان بعشرة أشهر، وصيام ستة أيام بشهرين، فذلك صيام سنة كاملة، فمن حافظ عليها كُتب له صيام الدهر.',
      hadith: '«مَن صامَ رَمَضانَ ثُمَّ أتْبَعَهُ سِتًّا مِن شَوَّالٍ، كانَ كَصِيامِ الدَّهْرِ»',
      hadithSource: 'صحيح مسلم (1164)',
      recommendedActs: [
        'المبادرة بالصيام بعد يوم العيد مباشرة أو متفرقة خلال شوال',
        'قضاء ما فات من رمضان أولاً لمن عليه قضاء',
        'تبييت النية من الليل لكل يوم',
        'تذكير الأهل بالفضل العظيم',
      ],
      type: 'fasting',
      iconType: 'sunrise',
    });
  }

  // 9. عشر ذي الحجة (1 ذو الحجة)
  const nextDhulHijjahTen = findNextHijriDate(12, 1, baseUtcNoon);
  if (nextDhulHijjahTen) {
    occasions.push({
      id: `dhul-hijjah-${nextDhulHijjahTen.hijri.year}`,
      title: 'عشر ذي الحجة',
      categoryLabel: 'أفضل أيام الدنيا على الإطلاق',
      timingBadge: formatBadge(nextDhulHijjahTen.daysRemaining),
      daysRemaining: nextDhulHijjahTen.daysRemaining,
      hijriDateText: `1 ذو الحجة ${nextDhulHijjahTen.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextDhulHijjahTen.date),
      shortDescription: 'العمل الصالح فيها أحب إلى الله من أي أيام أخرى في الدنيا',
      virtue: 'أقسم الله تعالى بها في سورة الفجر، والعمل فيها أعظم عند الله من الجهاد إلا من استُشهد ونفد ماله.',
      hadith: '«ما مِن أيَّامٍ العَمَلُ الصَّالِحُ فيها أحَبُّ إلى اللهِ مِن هذِه الأيَّامِ -يَعْنِي أيَّامَ العَشْرِ-»',
      hadithSource: 'صحيح البخاري (969)',
      recommendedActs: [
        'صيام التسع الأوائل من ذي الحجة وخاصة يوم عرفة',
        'الإكثار من التكبير والتهليل والتحميد المطلق في الأسواق والبيوت',
        'قراءة القرآن والصدقة وقيام الليل',
        'الإمساك عن الأخذ من الشعر والأظفار للمضحي مع دخول العشر',
      ],
      type: 'annual_season',
      iconType: 'sunrise',
    });
  }

  // 10. صيام يوم عرفة (9 ذو الحجة)
  const nextArafah = findNextHijriDate(12, 9, baseUtcNoon);
  if (nextArafah) {
    occasions.push({
      id: `arafah-${nextArafah.hijri.year}`,
      title: 'صيام يوم عرفة',
      categoryLabel: 'أعظم أيام الدهر لغير الحاج',
      timingBadge: formatBadge(nextArafah.daysRemaining),
      daysRemaining: nextArafah.daysRemaining,
      hijriDateText: `9 ذو الحجة ${nextArafah.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextArafah.date),
      shortDescription: 'صيامه يُكفّر سنتين: سنة ماضية وسنة مقبلة',
      virtue: 'يوم مغفرة الذنوب والعتق من النيران وإجابة الدعاء؛ صيامه لغير الحاج يكفر خطايا عامين كاملين.',
      hadith: '«صِيَامُ يَوْمِ عَرَفَةَ، أَحْتَسِبُ عَلَى اللهِ أَنْ يُكَفِّرَ السَّنَةَ الَّتِي قَبْلَهُ، وَالسَّنَةَ الَّتِي بَعْدَهُ»',
      hadithSource: 'صحيح مسلم (1162)',
      hadithExplanation: 'خير الدعاء دعاء يوم عرفة، وخير ما قال النبيون: «لا إله إلا الله وحده لا شريك له».',
      recommendedActs: [
        'عقد نية صوم عرفة احتساباً للأجر العظيم',
        'الإكثار من الدعاء والتضرع طيلة يوم عرفة وخصوصاً بعد العصر',
        'كثرة التهليل والتكبير والتسبيح والاستغفار',
        'الاجتهاد في التوبة ورد المظالم',
      ],
      type: 'annual_season',
      iconType: 'sparkles',
    });
  }

  // 11. عيد الأضحى المبارك (10 ذو الحجة)
  const nextEidAdha = findNextHijriDate(12, 10, baseUtcNoon);
  if (nextEidAdha) {
    occasions.push({
      id: `eid-adha-${nextEidAdha.hijri.year}`,
      title: 'عيد الأضحى المبارك (يوم النحر)',
      categoryLabel: 'أعظم الأيام عند الله',
      timingBadge: formatBadge(nextEidAdha.daysRemaining),
      daysRemaining: nextEidAdha.daysRemaining,
      hijriDateText: `10 ذو الحجة ${nextEidAdha.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextEidAdha.date),
      shortDescription: 'يوم الحج الأكبر وذبح الأضاحي وصلاة العيد والتكبير (يحرم صيامه)',
      virtue: 'أعظم الأيام عند الله تعالى، فيه تُذبح الهدايا والأضاحي تقرباً إلى الله اقتداءً بسيدنا إبراهيم ومحمد عليهما الصلاة والسلام.',
      hadith: '«إِنَّ أَعْظَمَ الأَيَّامِ عِنْدَ اللَّهِ تَبَارَكَ وَتَعَالَى يَوْمُ النَّحْرِ، ثُمَّ يَوْمُ القَرِّ»',
      hadithSource: 'سنن أبي داود (1765) وصححه الألباني',
      recommendedActs: [
        'أداء صلاة العيد مع المسلمين والاستماع للخطبة',
        'ذبح الأضحية بعد صلاة العيد وتوزيعها على الفقراء والأقارب',
        'التكبير المقيد بعد الصلوات المفروضة والتكبير المطلق',
        'صلة الأرحام وإشاعة الفرح والسرور بين المسلمين',
      ],
      type: 'eid',
      iconType: 'sparkles',
    });
  }

  // 12. أيام التشريق (11 ذو الحجة)
  const nextTashreeq = findNextHijriDate(12, 11, baseUtcNoon);
  if (nextTashreeq) {
    occasions.push({
      id: `tashreeq-${nextTashreeq.hijri.year}`,
      title: 'أيام التشريق والذكر',
      categoryLabel: 'أيام أكل وشرب وذكر لله',
      timingBadge: formatBadge(nextTashreeq.daysRemaining),
      daysRemaining: nextTashreeq.daysRemaining,
      hijriDateText: `11 - 13 ذو الحجة ${nextTashreeq.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextTashreeq.date),
      shortDescription: 'أيام ينهى عن صيامها وتُعمر بذكر الله والتكبير المقيد بعد الصلوات',
      virtue: 'أيام أكل وشرب وذكر لله تعالى؛ وهي الأيام المعدودات المذكورة في القرآن: ﴿وَاذْكُرُوا اللَّهَ فِي أَيَّامٍ مَّعْدُودَاتٍ﴾.',
      hadith: '«أيَّامُ التَّشريقِ أيَّامُ أَكْلٍ وشُربٍ وذِكْرٍ للهِ»',
      hadithSource: 'صحيح مسلم (1141)',
      recommendedActs: [
        'الاستمرار بالتكبير المقيد دبر كل صلاة مكتوبة حتى عصر اليوم الثالث عشر',
        'ذكر الله بالتسمية والتحميد عند الأكل والشرب',
        'النهي عن صيامها إلا لمتمتع أو قارن لم يجد الهدي',
        'الاجتهاد في الذكر والدعاء',
      ],
      type: 'annual_season',
      iconType: 'heart',
    });
  }

  // 13. صيام عاشوراء وتاسوعاء (10 محرم)
  const nextAshura = findNextHijriDate(1, 10, baseUtcNoon);
  if (nextAshura) {
    occasions.push({
      id: `ashura-${nextAshura.hijri.year}`,
      title: 'صيام يوم عاشوراء وتاسوعاء',
      categoryLabel: 'مواسم الطاعات الكبرى',
      timingBadge: formatBadge(nextAshura.daysRemaining),
      daysRemaining: nextAshura.daysRemaining,
      hijriDateText: `9 و 10 محرم ${nextAshura.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextAshura.date),
      shortDescription: 'يوم نجّى الله فيه موسى، وصيامه يُكفّر ذنوب سنة ماضية',
      virtue: 'يوم عظيم ونافلة جليلة، يكفّر الله بصيامه ذنوب السنة الماضية كلها فضلاً منه وكرماً، ويُسن صيام تاسوعاء معه لمخالفة أهل الكتاب.',
      hadith: '«صِيَامُ يَوْمِ عَاشُورَاءَ، أَحْتَسِبُ عَلَى اللهِ أَنْ يُكَفِّرَ السَّنَةَ الَّتِي قَبْلَهُ»',
      hadithSource: 'صحيح مسلم (1162)',
      hadithExplanation: 'الصيام يكفر صغائر الذنوب ويزيد في الحسنات، وينبغي مع الصيام التوبة والاستغفار.',
      recommendedActs: [
        'صيام يوم عاشوراء احتساباً لتكفير ذنوب سنة كاملة',
        'صيام اليوم التاسع (تاسوعاء) معه لموافقة سُنّة النبي ﷺ',
        'كثرة الدعاء عند الإفطار فإن للصائم دعوة لا تُرد',
        'الإكثار من الصيام في شهر الله المحرم',
      ],
      type: 'annual_season',
      iconType: 'sparkles',
    });
  }

  // 14. شهر شعبان ورفع الأعمال (1 شعبان)
  const nextShaban = findNextHijriDate(8, 1, baseUtcNoon);
  if (nextShaban) {
    occasions.push({
      id: `shaban-${nextShaban.hijri.year}`,
      title: 'شهر شعبان ورفع الأعمال',
      categoryLabel: 'سُنّة الإكثار من الصيام',
      timingBadge: formatBadge(nextShaban.daysRemaining),
      daysRemaining: nextShaban.daysRemaining,
      hijriDateText: `1 شعبان ${nextShaban.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextShaban.date),
      shortDescription: 'تُرفع فيه الأعمال إلى رب العالمين، والاستعداد لرمضان',
      virtue: 'كان النبي ﷺ يكثر من صيام شعبان حتى قيل لا يفطر، وسُئل فقال: «ذاك شهر يغفل الناس عنه... وأحب أن يُرفع عملي وأنا صائم».',
      hadith: '«ذاكَ شَهْرٌ يَغْفُلُ النَّاسُ عَنْهُ بَيْنَ رَجَبٍ وَرَمَضَانَ، وَهُوَ شَهْرٌ تُرْفَعُ فِيهِ الأَعْمَالُ إِلَى رَبِّ العَالَمِينَ، فَأُحِبُّ أَنْ يُرْفَعَ عَمَلِي وَأَنَا صَائِمٌ»',
      hadithSource: 'سنن النسائي (2357) وحسنه الألباني',
      recommendedActs: [
        'الإكثار من صيام التطوع في شعبان اقتداءً بالنبي ﷺ',
        'قضاء ما فات من صيام رمضان الماضي قبل حلول رمضان الجديد',
        'الإقبال على تلاوة القرآن وتهيئة النفس للعبادة',
        'إصلاح القلوب ونبذ الشحناء والخصومة',
      ],
      type: 'annual_season',
      iconType: 'moon',
    });
  }

  // 15. شهر الله المحرم (1 محرم)
  const nextMuharram = findNextHijriDate(1, 1, baseUtcNoon);
  if (nextMuharram) {
    occasions.push({
      id: `muharram-${nextMuharram.hijri.year}`,
      title: 'شهر الله المحرم وبداية العام الهجري',
      categoryLabel: 'أفضل الصيام بعد رمضان',
      timingBadge: formatBadge(nextMuharram.daysRemaining),
      daysRemaining: nextMuharram.daysRemaining,
      hijriDateText: `1 محرم ${nextMuharram.hijri.year} هـ`,
      gregorianDateText: formatGregorianAr(nextMuharram.date),
      shortDescription: 'أول الأشهر الحرم وأفضل شهر لصيام التطوع بعد رمضان',
      virtue: 'شهر عظيم نسبه النبي ﷺ إلى الله تشريفاً له، وأخبر أن صيام التطوع فيه أفضل الصيام بعد شهر رمضان المبارك.',
      hadith: '«أَفْضَلُ الصِّيَامِ بَعْدَ رَمَضَانَ، شَهْرُ اللهِ الْمُحَرَّمُ، وَأَفْضَلُ الصَّلَاةِ بَعْدَ الْفَرِيضَةِ، صَلَاةُ اللَّيْلِ»',
      hadithSource: 'صحيح مسلم (1163)',
      recommendedActs: [
        'الإكثار من صيام التطوع خلال شهر الله المحرم',
        'تعظيم الشهر الحرام باجتناب الظلم والمعاصي',
        'الإقبال على قيام الليل والقرآن مع مطلع العام الهجري',
        'الاستعداد لصيام يومي تاسوعاء وعاشوراء',
      ],
      type: 'annual_season',
      iconType: 'moon',
    });
  }

  occasions.sort((a, b) => a.daysRemaining - b.daysRemaining);
  return occasions.slice(0, limit);
}

/**
 * Generates all upcoming occasions sorted chronologically (nearest first).
 */
export function getUpcomingOccasions(limit: number = 10, startDate: Date = new Date()): IslamicOccasion[] {
  return buildUpcomingOccasionsFromBase(limit, normalizeStartUtcNoon(startDate));
}

/**
 * Generates upcoming occasions using Makkah (UTC+3) calendar day (used by server crons).
 */
export function getUpcomingOccasionsMakkah(limit: number = 15, now: Date = new Date()): IslamicOccasion[] {
  return buildUpcomingOccasionsFromBase(limit, getMakkahReferenceDate(now));
}

/**
 * Returns the single nearest occasion for the Home Card.
 */
export function getNearestOccasion(startDate: Date = new Date()): IslamicOccasion {
  const list = getUpcomingOccasions(1, startDate);
  if (list.length > 0) return list[0];

  const hijri = getHijriDate(startDate);
  return {
    id: 'default-dhikr',
    title: 'سُنن اليوم والأذكار',
    categoryLabel: 'مواسم الطاعات',
    timingBadge: 'اليوم',
    daysRemaining: 0,
    hijriDateText: hijri.formatted,
    gregorianDateText: formatGregorianAr(normalizeStartUtcNoon(startDate)),
    shortDescription: 'تعاهد أذكار الصباح والمساء والسنن الرواتب',
    virtue: 'الدوام على الطاعة وإن قلّت أحب الأعمال إلى الله تعالى.',
    hadith: '«أَحَبُّ الأعمالِ إلى اللهِ أدْوَمُها وإنْ قَلَّ»',
    hadithSource: 'صحيح البخاري ومسلم',
    recommendedActs: [
      'المحافظة على الصلوات في أوقاتها',
      'صلاة ركعتي الضحى والسنن الرواتب',
      'قراءة ورد من القرآن الكريم',
      'كثرة الاستغفار والصلاة على النبي ﷺ',
    ],
    type: 'dhikr',
    iconType: 'sparkles',
  };
}

/**
 * Finds an occasion in a list by exact ID or by season key prefix (e.g. 'thursday' matches 'thursday-2026-12-17').
 */
export function findOccasionByIdOrKey(
  occasions: ReadonlyArray<IslamicOccasion>,
  idOrKey?: string | null
): IslamicOccasion | undefined {
  if (!idOrKey || typeof idOrKey !== 'string') return occasions[0];
  const clean = idOrKey.trim().toLowerCase();
  if (!clean) return occasions[0];

  const exact = occasions.find((o) => o.id.toLowerCase() === clean);
  if (exact) return exact;

  const prefix = clean.replace(/-\d{4}.*$/, '');
  return (
    occasions.find((o) => o.id.toLowerCase().startsWith(`${prefix}-`) || o.id.toLowerCase() === prefix) ||
    occasions[0]
  );
}

/**
 * Returns every occasion that occurs exactly `daysBefore` days from the Makkah reference date
 * (default 1 = tomorrow, so sent the evening before e.g. Wednesday night for Thursday fasting).
 */
export function getOccasionsForReminder(
  daysBefore: number = 1,
  now: Date = new Date()
): IslamicOccasion[] {
  const list = getUpcomingOccasionsMakkah(15, now);
  return list.filter((occ) => occ.daysRemaining === daysBefore);
}

/**
 * Formats the notification title, body (virtue & reward), and deep-link URL for an occasion.
 */
export function formatOccasionReminderNotification(occ: IslamicOccasion): OccasionReminderPayload {
  const prefix = occ.daysRemaining === 0 ? 'اليوم' : occ.daysRemaining === 1 ? 'غداً' : occ.timingBadge;
  return {
    occasionId: occ.id,
    title: `${prefix}: ${occ.title}`,
    body: occ.virtue,
    targetUrl: `/occasions?id=${encodeURIComponent(occ.id)}`,
    daysRemaining: occ.daysRemaining,
  };
}

export const DEFAULT_APP_PUBLIC_URL = 'https://mateen-quran.vercel.app';

/**
 * Formats a complete, structured Arabic share message for any Islamic occasion:
 * Title -> Short description -> Hadith -> Virtue & reward -> Recommended acts -> App link.
 */
export function formatOccasionShareMessage(
  occ: IslamicOccasion,
  appBaseUrl: string = DEFAULT_APP_PUBLIC_URL
): string {
  const cleanBase = String(appBaseUrl || DEFAULT_APP_PUBLIC_URL).trim().replace(/\/+$/, '') || DEFAULT_APP_PUBLIC_URL;
  const occasionUrl = `${cleanBase}/occasions?id=${encodeURIComponent(occ.id)}`;

  const parts: string[] = [
    occ.title,
    occ.shortDescription,
    `الموعد: ${occ.timingBadge} (${occ.hijriDateText})`,
    '',
    `الدليل من السنة (${occ.hadithSource}):`,
    occ.hadith,
  ];

  if (occ.hadithExplanation) {
    parts.push(`الفائدة: ${occ.hadithExplanation}`);
  }

  parts.push('', 'فضل هذه المناسبة وثوابها:', occ.virtue);

  if (Array.isArray(occ.recommendedActs) && occ.recommendedActs.length > 0) {
    parts.push('', 'كيف تغتنم هذا اليوم؟');
    for (const act of occ.recommendedActs) {
      parts.push(`• ${act}`);
    }
  }

  parts.push(
    '',
    '«مَن دَلَّ على خيرٍ فله مثلُ أجرِ فاعله»',
    '',
    'تطبيق متين — مواسم الطاعات وسنن الأيام:',
    occasionUrl
  );

  return parts.join('\n');
}

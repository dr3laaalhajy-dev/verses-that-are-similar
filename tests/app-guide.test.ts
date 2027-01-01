/**
 * "دليل متين": the topics (src/content/guide/), the shared window
 * (src/components/guide/GuideModal.tsx) and the old import path of the group guide.
 *   node --import tsx --experimental-test-module-mocks --test tests/app-guide.test.ts
 */
import { countChoices } from '../src/services/completionBank';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_GUIDE_TITLE, GUIDE_TOPICS, findGuideTopic } from '../src/content/guide/index.ts';
import { GROUP_GUIDE, GROUP_GUIDE_SECTIONS, GROUP_GUIDE_TITLE } from '../src/content/guide/group.ts';
import * as oldPath from '../src/content/groupGuide.ts';
import { START_GUIDE } from '../src/content/guide/start.ts';
import { ACCOUNT_GUIDE } from '../src/content/guide/account.ts';
import { FRIENDS_GUIDE } from '../src/content/guide/friends.ts';
import { GOOGLE_PLAY_GUIDE } from '../src/content/guide/googlePlay.ts';
import { AVATAR_COUNT } from '../api/_lib/avatars.ts';
import { challengesGuide } from '../src/content/guide/challenges.ts';
import { CITY_GUIDE } from '../src/content/guide/city.ts';
import { DAILY_GUIDE } from '../src/content/guide/daily.ts';
import { READING_GUIDE } from '../src/content/guide/reading.ts';
import { SOLO_GUIDE } from '../src/content/guide/solo.ts';
import { POINTS_GUIDE } from '../src/content/guide/points.ts';
import { ACHIEVEMENTS_GUIDE } from '../src/content/guide/achievements.ts';
import { HOME_GUIDE } from '../src/content/guide/home.ts';
import { LIBRARY_GUIDE } from '../src/content/guide/library.ts';
import { MILESTONES_CONFIG } from '../src/services/milestoneProgressService.ts';
import { getSpeedQuestionDuration } from '../src/utils/challengeHelpers.ts';
import {
  ROOM_BONUS_MIN_PLAYERS, ROOM_CUP_MIN_PLAYERS, ROOM_MIN_ACCURACY_FOR_CUP, ROOM_MIN_QUESTIONS_FOR_REWARDS, ROOM_RANK_BONUS,
} from '../api/_lib/roomRanking.ts';
import { STREAK_WEIGHT, TROPHY_WEIGHT } from '../api/_lib/ranking.ts';
import { STREAK_BADGE_DAYS, STREAK_UTC_OFFSET_HOURS } from '../api/_lib/streakDay.ts';
import {
  KHATMA_DAILY_CAP, PAGE_READ_SECONDS, SHORT_PAGE_READ_SECONDS, SHORT_PAGES, TOTAL_PAGES,
} from '../api/_lib/khatma.ts';
import {
  DAILY_CHEST_PRESETS, MAX_POINTS, MIN_POINTS, PENALTY_PER_RETRY,
} from '../src/utils/dailyChestChallenge.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}\u{200D}]/u;

describe('guide topics', () => {
  test('the group topic is listed, with its sections', () => {
    assert.equal(APP_GUIDE_TITLE, 'دليل متين');
    assert.ok(GUIDE_TOPICS.includes(GROUP_GUIDE));
    assert.equal(findGuideTopic('group'), GROUP_GUIDE);
    assert.equal(GROUP_GUIDE.title, GROUP_GUIDE_TITLE);
    assert.equal(GROUP_GUIDE.sections, GROUP_GUIDE_SECTIONS);
    assert.equal(findGuideTopic('nope'), null);
    assert.equal(findGuideTopic(undefined), null);
  });

  test('unique ids, text everywhere, no emoji', () => {
    const ids = GUIDE_TOPICS.map((t) => t.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const t of GUIDE_TOPICS) {
      assert.ok(t.title.trim() && t.subtitle.trim() && t.sections.length > 0, t.id);
      const sIds = t.sections.map((s) => s.id);
      assert.equal(new Set(sIds).size, sIds.length, t.id);
      const text = [t.title, t.subtitle, ...t.sections.flatMap((s) => [s.title, ...s.items])].join('\n');
      assert.doesNotMatch(text, emoji, t.id);
    }
  });

  test('every icon used has a lucide icon in the window', () => {
    const modal = read('src/components/guide/GuideModal.tsx');
    const used = new Set(GUIDE_TOPICS.flatMap((t) => [t.icon, ...t.sections.map((s) => s.icon)]));
    for (const icon of used) assert.match(modal, new RegExp(`\\b${icon}: [A-Z]`), icon);
    assert.match(modal, /from 'lucide-react'/);
    assert.doesNotMatch(modal, emoji);
  });

  test('the old import path still gives the group guide', () => {
    assert.equal(oldPath.GROUP_GUIDE_SECTIONS, GROUP_GUIDE_SECTIONS);
    assert.equal(oldPath.GROUP_GUIDE_TITLE, GROUP_GUIDE_TITLE);
  });
});

const topicText = (t: { sections: { items: string[] }[] }) => t.sections.flatMap((s) => s.items).join('\n');

describe('phase 2 topics: start, friends, account', () => {
  test('listed in reading order', () => {
    assert.deepEqual(GUIDE_TOPICS.map((t) => t.id), ['start', 'home', 'reading', 'library', 'daily', 'solo', 'group', 'city', 'points', 'achievements', 'friends', 'matin-chat', 'account', 'google-play']);
    assert.deepEqual(START_GUIDE.sections.map((s) => s.id), ['register', 'navigation', 'device']);
    assert.deepEqual(FRIENDS_GUIDE.sections.map((s) => s.id), ['add', 'requests', 'list', 'invite', 'images']);
    assert.deepEqual(ACCOUNT_GUIDE.sections.map((s) => s.id), ['name', 'password', 'blocked', 'avatar', 'frames', 'display', 'play-privacy', 'chat-privacy', 'notifications', 'app-tools', 'privacy', 'delete']);
    assert.deepEqual(GOOGLE_PLAY_GUIDE.sections.map((s) => s.id), ['why', 'request', 'install']);
  });

  test('password length is the server rule', () => {
    const m = read('api/_lib/playerSecurity.ts').match(/export const MIN_NEW_PASSWORD_LENGTH = (\d+);/);
    assert.ok(m);
    for (const t of [START_GUIDE, ACCOUNT_GUIDE]) {
      assert.ok(topicText(t).includes(`${m![1]} أحرف على الأقل`), t.id);
    }
    // registration and the password change both use it
    const reg = read('api/player-register.ts');
    assert.match(reg, /userPass\.length < MIN_NEW_PASSWORD_LENGTH/);
    assert.match(reg, /newPass\.length < MIN_NEW_PASSWORD_LENGTH/);
  });

  test('one device per account is the server rule', () => {
    assert.match(read('api/_lib/playerSession.ts'), /export const MAX_ACTIVE_PLAYER_SESSIONS = 1;/);
    assert.match(topicText(START_GUIDE), /من جهاز آخر، يُسجَّل خروجك من الجهاز الأول/);
  });

  test('username change every 30 days, as the server', () => {
    const reg = read('api/player-register.ts');
    assert.match(reg, /const thirtyDaysMs = 30 \* 24 \* 60 \* 60 \* 1000;/);
    assert.match(topicText(ACCOUNT_GUIDE), /مرة كل 30 يوماً/);
  });

  test('pictures count comes from the server list', () => {
    assert.ok(topicText(ACCOUNT_GUIDE).includes(`من ${AVATAR_COUNT} صورة`));
    const src = read('src/content/guide/account.ts');
    assert.match(src, /import \{ AVATAR_COUNT \} from '\.\.\/\.\.\/\.\.\/api\/_lib\/avatars'/);
    assert.ok(!src.includes('24 صورة'));
  });

  test('the bottom bar in the guide is the real one', () => {
    const nav = START_GUIDE.sections.find((s) => s.id === 'navigation')!.items[0];
    const layout = read('src/components/layout/MainLayout.tsx');
    for (const tab of ['الرئيسية', 'التحديات', 'المتصدرين', 'المكتبة', 'الإعدادات']) {
      assert.ok(nav.includes(tab), tab);
      assert.ok(layout.includes(tab), tab);
    }
  });
});

describe('the 3D walk', () => {
  const text = topicText(CITY_GUIDE);

  test('the buttons it names are the real ones', () => {
    const app = ['src/components/hub/MainCards.tsx', 'src/components/city/CityScenePicker.tsx', 'src/lib/cityScenes.ts'].map(read).join();
    const city = ['Play.html', 'js/scenes/settings.js', 'js/scenes/overview.js', 'js/scenes/flight.js'].map((f) => read(`public/durub-al-fajr/${f}`)).join();
    for (const name of ['التجوال ثلاثي الأبعاد', 'انطلق', 'مدينة متين', 'قبة الصخرة والمسجد الأقصى']) assert.ok(text.includes(name) && app.includes(name), name);
    for (const name of ['افتح الباب', 'قفز', 'انضم للحلقة', 'الخيارات', 'وقت اليوم', 'منخفضة', 'متوسطة', 'عالية', 'صوت المدينة', 'أصوات المشهد', 'سرعة الالتفات', 'العودة إلى مدخل المدينة', 'العودة إلى نقطة البداية', 'العودة إلى تطبيق متين', 'المنظر العلوي', 'العودة إلى الأرض', 'حلّق كحمامة', 'العودة إلى المشي']) {
      assert.ok(text.includes(name) && city.includes(name), name);
    }
  });

  test('the stick sets the speed in both scenes: no button to run', () => {
    assert.ok(!text.includes('«ركض»'));
    assert.match(read('public/durub-al-fajr/css/style.css'), /\.analog-stick #btn-sprint \{ display: none; \}/);
    assert.match(read('public/durub-al-fajr/js/scenes/settings.js'), /reach: REACH,\n  pace,/);
  });

  test('question times, counts and points of the halaqah', () => {
    const modal = read('src/components/challenge/HalaqahChallengeModal.tsx');
    assert.match(modal, /complete: 20,/);
    assert.match(modal, /surah: 30,/);
    assert.equal(modal.match(/points: 1 }/g)!.length, 2);
    assert.deepEqual(countChoices(), [5, 10, 15, 20]);
    assert.match(read('src/components/challenge/HalaqahSetup.tsx'), /items=\{COUNT_CHOICES\.map\([^\n]*locked: !countChoices\(available\)\.includes\(n\)/);
    assert.ok(text.includes('20 ثانية في «أكمل الآية»، و30 ثانية في «المتشابهات»'));
  });
});

describe('phase 3 topics: reading, daily', () => {
  test('sections', () => {
    assert.deepEqual(READING_GUIDE.sections.map((s) => s.id), ['mushaf', 'khatma', 'finish']);
    assert.deepEqual(DAILY_GUIDE.sections.map((s) => s.id), ['daily-challenge', 'streak', 'streak-badge', 'gift']);
  });

  test('khatma numbers are the server rules, imported', () => {
    const text = topicText(READING_GUIDE);
    assert.ok(text.includes(`من ${TOTAL_PAGES} صفحة`));
    assert.ok(text.includes(`${PAGE_READ_SECONDS} ثانية (${SHORT_PAGE_READ_SECONDS} ثانية لأول صفحتين)`));
    assert.equal(SHORT_PAGES.length, 2);
    assert.ok(text.includes(`الحد ${KHATMA_DAILY_CAP} صفحة جديدة في اليوم`));
    const src = read('src/content/guide/reading.ts');
    assert.match(src, /from '\.\.\/\.\.\/\.\.\/api\/_lib\/khatma'/);
    for (const literal of ['604', '45 ثانية', '300 صفحة']) assert.ok(!src.includes(literal), literal);
  });

  test('a finished khatma starts a new one (the SQL does it)', () => {
    const sql = read('supabase/hotfix/04-player-khatma.sql');
    assert.match(sql, /r\.completed_count := r\.completed_count \+ 1;/);
    assert.match(sql, /r\.cycle := r\.cycle \+ 1;/);
  });

  test('streak: Makkah days, badge from the best streak', () => {
    assert.equal(STREAK_UTC_OFFSET_HOURS, 3);
    const text = topicText(DAILY_GUIDE);
    assert.ok(text.includes('عند منتصف الليل بتوقيت مكة'));
    assert.ok(!text.includes('العالمي'));
    assert.ok(text.includes(`${STREAK_BADGE_DAYS} يوماً متتالية`));
    assert.match(read('api/_lib/playerStreak.ts'), /export function badgeStreak/);
    assert.match(read('src/content/guide/daily.ts'), /import \{ STREAK_BADGE_DAYS, STREAK_RESTORE_COST \} from '\.\.\/\.\.\/\.\.\/api\/_lib\/streakDay'/);
  });

  test('daily challenge: a wrong answer swaps the question, a right one counts the day', () => {
    const ctx = read('src/contexts/AppContext.tsx');
    assert.match(ctx, /setDailyChallengeOffset\(prev => prev \+ 1\);\s*toast\.error\('إجابة غير صحيحة! تم استبدال السؤال/);
    assert.match(ctx, /if \(challengeMode === 'daily' && !room\?\.id && view !== 'group_game'\) \{\s*\/\/[^\n]*\n\s*incrementStreak\(\);/);
  });

  test('gift numbers come from the gift rules', () => {
    const text = topicText(DAILY_GUIDE);
    assert.ok(text.includes(`${MAX_POINTS} نقطة، وتنقص ${PENALTY_PER_RETRY} مع كل محاولة جديدة حتى ${MIN_POINTS} نقطة`));
    assert.ok(DAILY_CHEST_PRESETS.every((p) => p.maxLives === DAILY_CHEST_PRESETS[0].maxLives), 'same lives for every task');
    assert.ok(text.includes(`لديك ${DAILY_CHEST_PRESETS[0].maxLives} أرواح`));
    assert.ok(text.includes(DAILY_CHEST_PRESETS[0].title));
  });
});

describe('phase 4 topics: solo challenges, points', () => {
  const one = read('api/1v1.ts');

  test('sections', () => {
    assert.deepEqual(SOLO_GUIDE.sections.map((s) => s.id), ['skills', 'speed', 'quiz', 'powerups']);
    assert.deepEqual(POINTS_GUIDE.sections.map((s) => s.id), ['earn', 'spend', 'cups', 'leaderboard']);
  });

  test('no audio challenge (the founder can hide it); the app shows it unless the setting says otherwise', () => {
    const text = [SOLO_GUIDE, POINTS_GUIDE].map(topicText).join('\n');
    for (const word of ['الصوتي', 'صوت', 'تلاوة']) assert.ok(!text.includes(word), word);
    assert.match(read('src/contexts/AppContext.tsx'), /hideAudioChallenge: false, \/\/ Visible until the founder hides it/);
  });

  test('surah points: 1 per surah, capped by the server per question, no solo bonus', () => {
    const text = topicText(SOLO_GUIDE);
    const cap = read('api/player-score.ts').match(/export const MAX_POINTS_PER_REQUEST = (\d+);/);
    assert.ok(cap);
    assert.ok(text.includes(`حتى ${cap![1]} نقاط في السؤال الواحد`));
    assert.match(read('src/contexts/AppContext.tsx'), /const bonusPoints = away \? 0 : \(isMultiplayer \? newlyDiscoveredBonusCount \* 2 : 0\);/);
  });

  test('speed times are the game times', () => {
    const text = topicText(SOLO_GUIDE);
    for (const level of ['easy', 'medium', 'hard']) {
      assert.ok(text.includes(`${getSpeedQuestionDuration({ level })} ث`), level);
    }
    assert.match(read('src/content/guide/solo.ts'), /import \{ getSpeedQuestionDuration \}/);
  });

  test('power-up prices, freeze time and room limit are the server numbers', () => {
    const text = topicText(SOLO_GUIDE);
    assert.match(one, /const cost = powerupType === 'freeze' \? 30 : 50/);
    assert.match(read('src/contexts/AppContext.tsx'), /const cost = type === 'freeze' \? 30 : 50/);
    assert.ok(text.includes('تجميد الوقت بـ 30 نقطة، وحذف إجابتين بـ 50 نقطة'));
    assert.match(one, /export const FREEZE_EXTRA_MS = 10_000/);
    assert.match(read('src/contexts/AppContext.tsx'), /setFreezeSecondsLeft\(10\);/);
    assert.ok(text.includes('يوقف العدّاد 10 ثوانٍ'));
    assert.match(one, /export const FREEZE_LIMIT_PER_ROOM = 3/);
    assert.ok(text.includes('في الغرفة الجماعية 3 مرات على الأكثر'));
  });

  test('Islamic quiz adds no points (the server ignores the score it sends)', () => {
    assert.ok(topicText(SOLO_GUIDE).includes('لا يضيف نقاطاً إلى رصيدك'));
    assert.match(read('api/player-score.ts'), /ignored\s+totalPoints, score, cups/);
    assert.doesNotMatch(read('src/components/IslamicQuiz.tsx'), /addPoint|points:/);
  });

  test('room rewards: answer points, place bonus and (same condition) speed / finish / mastery reach the balance', () => {
    const text = topicText(POINTS_GUIDE);
    const ctx = read('src/contexts/AppContext.tsx');
    const score = read('api/player-score.ts');
    // Answer points: sent per answer by addPoint without roomId, so player-score adds them.
    assert.ok(text.includes('نقاط إجاباتك الصحيحة تُضاف إلى رصيدك أثناء اللعب'));
    assert.match(ctx, /addPoint\(\{ challengeId: currentQuestion\?\.id, roomId: room\?\.id, mode: 'complete' \}\);/);
    assert.match(ctx, /addPoint\(\{ challengeId: currentQuestion\?\.id, roomId: room\?\.id, points: questionScore, mode: 'surah' \}\);/);
    assert.match(ctx, /fetch\('\/api\/player-score', \{[\s\S]{0,200}?points: pts,[\s\S]{0,400}?challengeId: metadata\?\.roomId \? undefined : metadata\?\.challengeId,\s*mode: metadata\?\.mode\s*\}\)/);
    assert.doesNotMatch(ctx.slice(ctx.indexOf('const addPoint = useCallback'), ctx.indexOf('const addPoint = useCallback') + 1500), /roomId: metadata/);
    assert.match(score, /if \(roomId\) \{[\s\S]{0,300}?Room scores are saved by \/api\/1v1/);
    assert.match(score, /updateData\.points = Number\(player\.points \|\| 0\) \+ award;/);
    // Place bonus: written to players.points by the server.
    for (const b of ROOM_RANK_BONUS) assert.ok(text.includes(`+${b}`), String(b));
    assert.ok(text.includes('تُضاف إلى رصيدك إذا أنهى'));
    assert.match(one, /grantRoomReward\(targetId, earnedTrophy, bonusPoints\)/);
    assert.match(one, /const bonusPoints = player\.rankBonus \+ player\.balanceBonus;/);
    assert.match(one, /if \(points > 0\) updateData\.points = \(p\.points \|\| 0\) \+ points;/);
    // Speed / first finish / mastery: in finalTotalScore (unchanged) and, with the place bonus
    // condition, in players.points through balanceBonus (same write as the place bonus).
    assert.match(one, /pData\.finalTotalScore = basePts \+ bonusPts \+ \(pData\.speedBonusCount \|\| 0\) \+ \(pData\.accuracyBonus \|\| 0\) \+ \(pData\.completionBonus \|\| 0\)/);
    // The only writes of players.points in 1v1: the room reward and the power-up price.
    assert.deepEqual(one.match(/updateData\.points = [^;]+;/g), ['updateData.points = (p.points || 0) + points;']);
    assert.deepEqual(one.match(/\.update\(\{[^}]*\bpoints\b[^}]*\}\)/g), ['.update({ points: remainingPoints })']);
    assert.doesNotMatch(ctx, /addPoint\([^)]*(speedBonus|accuracyBonus|completionBonus)/);
    assert.match(read('api/_lib/roomRanking.ts'), /balanceBonus: isEligibleForBonus \? p\.extra : 0,/);
    assert.ok(text.includes(`تُضاف إلى رصيدك أيضاً مع مكافأة المراكز وبشرطها: أن يُنهي ${ROOM_BONUS_MIN_PLAYERS} لاعبين أو أكثر، وأن يكون في الغرفة ${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة أو أكثر`));
    assert.ok(!text.includes('ولا تُضاف إلى رصيدك'));
    assert.ok(topicText(GROUP_GUIDE).includes('هذه البونصات الثلاثة تُضاف إلى رصيدك'));
  });

  test('cup conditions come from the room rules', () => {
    const text = topicText(POINTS_GUIDE);
    assert.ok(text.includes(`${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة أو أكثر`));
    assert.ok(text.includes(`عن ${ROOM_CUP_MIN_PLAYERS}`));
    assert.ok(text.includes(`${Math.round(ROOM_MIN_ACCURACY_FOR_CUP * 100)}%`));
    const src = read('src/content/guide/points.ts');
    for (const literal of ['80%', '+30', '10 أسئلة']) assert.ok(!src.includes(literal), literal);
  });

  test('leaderboard: what the order depends on, never the weights or the hidden score', () => {
    assert.ok(TROPHY_WEIGHT > 1 && STREAK_WEIGHT > 1);
    const text = topicText(POINTS_GUIDE);
    assert.ok(text.includes('الترتيب يعتمد على نقاطك وكؤوسك وسلسلتك.'));
    assert.ok(!text.includes('وزن'));
    assert.ok(text.includes('عند التساوي يتقدّم الأكثر كؤوساً، ثم الأطول سلسلة، ثم الأكثر نقاطاً.'));
    assert.ok(!text.includes(`${TROPHY_WEIGHT} نقطة`) && !text.includes(`× ${STREAK_WEIGHT}`));
    assert.ok(text.includes('أفضل 10 لاعبين'));
    assert.match(read('api/player-score.ts'), /allSorted\.slice\(0, 10\)/);
  });
});

describe('phase 5 topic: achievements', () => {
  const quiz = read('src/components/IslamicQuiz.tsx');

  test('sections', () => {
    assert.deepEqual(ACHIEVEMENTS_GUIDE.sections.map((s) => s.id), ['certificates', 'quiz-certificates', 'frames']);
  });

  test('the certificates count and examples come from the list', () => {
    const text = topicText(ACHIEVEMENTS_GUIDE);
    assert.ok(text.includes(`فيها ${MILESTONES_CONFIG.length} شهادة`));
    for (const id of ['ayah_100', 'surah_50', 'daily_streak_30']) {
      assert.ok(text.includes(MILESTONES_CONFIG.find((m) => m.id === id)!.title), id);
    }
    assert.ok(text.includes('يُحفظ على جهازك'), 'says that some progress is local');
  });

  test('seerah / general certificates: where they come from and that they stay, no pass rule', () => {
    const section = ACHIEVEMENTS_GUIDE.sections.find((s) => s.id === 'quiz-certificates')!;
    assert.deepEqual(section.items, [
      'تُكسبان من «تحدي معلومات إسلامية».',
      'الشهادة لا تُسحب منك بعد الحصول عليها.',
    ]);
    const text = topicText(ACHIEVEMENTS_GUIDE);
    for (const word of ['12 إجابة', 'المجموعات الثلاث', 'المجموعات الخمس', 'تنجح فيها']) assert.ok(!text.includes(word), word);
    // "never taken away": the server only turns the flags on.
    assert.match(read('api/player-score.ts'), /seerah\/general\s+false -> true only/);
    assert.ok(quiz.length > 0);
  });

  test('frames: the names shown in settings, and only a certificate the player has', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    for (const name of ['السيرة النبوية الذهبي', 'الأسئلة العامة الملكي', 'بدون إطار']) {
      assert.ok(view.includes(name) && topicText(ACHIEVEMENTS_GUIDE).includes(name), name);
    }
    assert.match(read('api/player-score.ts'), /frame === 'seerah' && \(player\.seerahCompleted \|\| updateData\.seerahCompleted\)/);
  });
});

describe('phase 6 topics: home, library', () => {
  test('sections', () => {
    assert.deepEqual(HOME_GUIDE.sections.map((s) => s.id), ['daily-ayah', 'prayer', 'tasbih', 'occasions', 'cards']);
    assert.deepEqual(LIBRARY_GUIDE.sections.map((s) => s.id), ['mushaf', 'adhkar', 'hadith', 'book', 'encyclopedia']);
  });

  test('no visual library anywhere in the guide (its videos do not play)', () => {
    const text = GUIDE_TOPICS.map((t) => [t.title, t.subtitle, topicText(t)].join('\n')).join('\n');
    for (const word of ['المرئية', 'فيديو', 'مقاطع', 'المرئيات']) assert.ok(!text.includes(word), word);
  });

  test('the names in the guide are the names on the screens', () => {
    const hub = read('src/pages/LibraryHubPage.tsx');
    for (const name of ['المصحف الشريف', 'حصن المسلم', 'الأربعون النووية', 'كتاب المتشابهات', 'الموسوعة']) {
      assert.ok(hub.includes(name), name);
      assert.ok(LIBRARY_GUIDE.sections.some((s) => s.title === name), name);
    }
    const adhkar = read('src/pages/AdhkarPage.tsx');
    for (const cat of ['أذكار اليوم', 'الصلاة والمساجد', 'التحصين والأدعية']) assert.ok(adhkar.includes(cat), cat);
    assert.match(read('src/components/Encyclopedia.tsx'), /QuranPedia/);
    const ayah = read('src/components/DailyAyah.tsx');
    for (const label of ['آية أخرى', 'إخفاء لهذا اليوم', 'عرض آية اليوم']) assert.ok(ayah.includes(label), label);
    const dash = read('src/components/Dashboard.tsx');
    for (const label of ['اختيار الدولة والمدينة', 'استعادة أوقات المدينة الافتراضية', 'اتجاه القبلة المشرفة']) assert.ok(dash.includes(label), label);
    assert.ok(read('src/components/home/TasbihCard.tsx').includes('/ ١٠٠'));
  });
});

describe('entry points', () => {
  test('library page: a "دليل" button in the header', () => {
    assert.match(read('src/pages/LibraryHubPage.tsx'), /<HubHeader[\s\S]{0,300}<GuideButton topicId="library" \/>\s*<\/HubHeader>/);
  });

  test('every topic has a page button or is reached from the full guide', () => {
    // achievements: no chip on its page; the settings row «دليل متين» opens the full guide, which lists it. solo and city: the challenges page (below).
    assert.ok(GUIDE_TOPICS.some((t) => t.id === 'achievements'));
    assert.match(read('src/components/Settings/SettingsView.tsx'), /<GuideModal isOpen=\{isGuideOpen\} topicId=\{guideTopic\} onClose=\{\(\) => \{ setIsGuideOpen\(false\); setGuideTopic\(undefined\); \}\} \/>/);
    const files = ['src/pages/HomePage.tsx', 'src/pages/ChallengesHubPage.tsx', 'src/pages/LeaderboardPage.tsx',
      'src/pages/LibraryHubPage.tsx', 'src/pages/MushafPage.tsx', 'src/components/StreakModal.tsx',
      'src/components/Settings/SettingsView.tsx', 'src/components/GroupGuideModal.tsx'];
    const all = files.map(read).join('\n');
    const withButton = new Set([...all.matchAll(/topicId="([a-z-]+)"/g)].map((m) => m[1]));
    for (const id of ['reading', 'library', 'daily', 'group', 'points']) {
      assert.ok(withButton.has(id), id);
    }
  });

  test('settings achievements page: no "دليل" chip (the guide is the «دليل متين» row)', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    assert.doesNotMatch(view, /<GuideButton/);
    assert.match(view, /<SettingsSubPage page="certificates"[\s\S]{0,60}? bare>\s*\{\/\*[^*]*\*\/\}\s*<AchievementsMilestoneTracker/);
  });

  test('challenges page: one topic of its own, like the library, without what the founder hid; leaderboard: its topic', () => {
    const hub = read('src/pages/ChallengesHubPage.tsx');
    assert.ok(hub.includes('<GuideButton topic={challengesGuide({ group: !systemSettings.hideGroupChallenge, city: !systemSettings.hideCity })} />'));
    const all = challengesGuide({ group: true, city: true });
    assert.equal(all.title, 'التحديات');
    const ids = all.sections.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids, ['group', ...CITY_GUIDE.sections.map((s) => s.id), ...SOLO_GUIDE.sections.map((s) => s.id)]);
    const bare = challengesGuide({ group: false, city: false });
    assert.deepEqual(bare.sections, SOLO_GUIDE.sections);
    assert.doesNotMatch(bare.subtitle, /الجماعي|التجوال/);
    assert.ok(!GUIDE_TOPICS.some((topic) => topic.id === all.id), 'the full guide lists its parts');
    assert.match(read('src/pages/GroupCreatePage.tsx'), /<GroupGuideButton \/>/);
    const board = read('src/pages/LeaderboardPage.tsx');
    assert.match(board, /لوحة المتصدرين[\s\S]{0,400}<GuideButton topicId="points" \/>/);
  });

  test('streak window: "اعرف المزيد" opens the daily topic', () => {
    const modal = read('src/components/StreakModal.tsx');
    assert.match(modal, /<GuideButton topicId="daily" text="اعرف المزيد" \/>/);
  });

  test('mushaf: the guide button is in the features window, not the crowded header', () => {
    const page = read('src/pages/MushafPage.tsx');
    const btn = page.indexOf('<GuideButton topicId="reading"');
    assert.ok(btn > page.indexOf('{/* نافذة مميزات وخصائص المصحف الشريف العالمية */}'));
    assert.ok(btn > page.indexOf('{/* أزرار أسفل النافذة */}'));
    assert.equal(page.split('<GuideButton').length, 2);
  });

  test('about modal: a "دليل متين" button opening the full guide (moved from home)', () => {
    const home = read('src/pages/HomePage.tsx');
    assert.doesNotMatch(home, /<GuideButton\b/);
    const overlays = read('src/components/common/GlobalOverlays.tsx');
    assert.match(overlays, /import \{ GuideButton \} from '\.\.\/guide\/GuideModal'/);
    const aboutSection = overlays.slice(overlays.indexOf('{app.showAboutModal && ('), overlays.indexOf('{/* 4. Selected Hadith Modal */}'));
    const btn = aboutSection.match(/<GuideButton[\s\S]*?\/>/g) ?? [];
    assert.equal(btn.length, 1);
    assert.match(btn[0], /text="دليل متين"/);
    assert.doesNotMatch(btn[0], /topicId/);
  });

  test('settings: the help row in the app group opens "المساعدة", and the address of the guide still opens it', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    const menu = read('src/components/Settings/SettingsMenu.tsx');
    const app = menu.indexOf('<GroupLabel>التطبيق</GroupLabel>');
    const row = menu.search(/text="المساعدة" sub="[^"]*دليل متين" onClick=\{p\.onOpenGuide\}/);
    const legal = menu.indexOf('<GroupLabel>القانونية</GroupLabel>');
    assert.ok(app > 0 && app < row && row < legal);
    assert.match(view, /onOpenGuide=\{\(\) => helpStore\.open\(\)\}/);
    assert.match(view, /<GuideModal isOpen=\{isGuideOpen\} topicId=\{guideTopic\} onClose=\{\(\) => \{ setIsGuideOpen\(false\); setGuideTopic\(undefined\); \}\} \/>/);
  });

  test('settings guide topic: the names it gives are the row names', () => {
    const menu = read('src/components/Settings/SettingsMenu.tsx');
    const text = topicText(ACCOUNT_GUIDE) + topicText(ACHIEVEMENTS_GUIDE);
    for (const name of [
      'البيانات الشخصية', 'كلمة المرور', 'المحظورون', 'إطارات الصورة', 'إنجازاتي',
      'الوضع الليلي', 'حجم الخط', 'آية اليوم',
      'استقبال دعوات الأصدقاء', 'إظهار حالة متصل الآن',
      'إشعارات أذكار الصباح والمساء', 'إشعارات مواسم الطاعات',
      'تثبيت التطبيق', 'تقييم التطبيق', 'حذف الحساب نهائياً', 'تسجيل الخروج', 'القانونية'
    ]) {
      assert.ok(menu.includes(name) && text.includes(name), name);
    }
    const gpModal = read('src/components/GooglePlayTesterModal.tsx');
    const gpText = topicText(GOOGLE_PLAY_GUIDE);
    for (const phrase of ['Become a tester', 'Download it on Google Play', 'Gmail']) {
      assert.ok(gpModal.includes(phrase) && gpText.includes(phrase), phrase);
    }
  });
});

describe('guide window', () => {
  test('one topic directly, or the full guide with a way back to the list', () => {
    const modal = read('src/components/guide/GuideModal.tsx');
    assert.match(modal, /topicId\?: string/);
    assert.match(modal, /findGuideTopic\(topicId\)/);
    // The list is all topics, or only topicIds (the visitor guide on the welcome screen).
    assert.match(modal, /listedTopics\.map/);
    assert.match(modal, /setPickedId\(null\)/);
    assert.match(modal, /aria-expanded/);
    assert.match(modal, /aria-modal="true"/);
  });
});

describe('fix-guide-text', () => {
  test('notifications: includes adhkar and occasions controls with no wird reminder', () => {
    const section = ACCOUNT_GUIDE.sections.find((s) => s.id === 'notifications')!;
    const joined = section.items.join(' ');
    assert.ok(joined.includes('إشعارات أذكار الصباح والمساء'));
    assert.ok(joined.includes('إشعارات مواسم الطاعات'));
    assert.ok(!joined.includes('الورد'));
  });

  test('the start topic lists the library without the visual library', () => {
    const nav = START_GUIDE.sections.find((s) => s.id === 'navigation')!.items.join(' ');
    assert.ok(nav.includes('المكتبة: المصحف، حصن المسلم، الأربعون النووية، كتاب المتشابهات، الموسوعة.'));
  });
});

describe('fix-guide-withdraw', () => {
  test('withdrawing: out of the room ranking, but the answer points already given stay', () => {
    const text = topicText(GROUP_GUIDE);
    assert.ok(text.includes('من ينسحب أثناء التحدي لا يدخل ترتيب الغرفة، فلا كأس له ولا مكافأة مراكز، وتبقى في رصيده نقاط إجاباته قبل الانسحاب.'));
    assert.ok(!text.includes('لا نقاط له من الغرفة'));
    // Out of the ranking (no cup, no place bonus): withdrew / left / excluded.
    assert.match(read('api/_lib/roomRanking.ts'), /p\.hasLeft === true \|\| p\.isDisqualified === true/);
    // Answer points were added during play; 1v1 never takes points back (only the power-up price).
    assert.deepEqual(read('api/1v1.ts').match(/\.update\(\{[^}]*\bpoints\b[^}]*\}\)/g), ['.update({ points: remainingPoints })']);
  });
});

describe('guide-layout', () => {
  const modal = read('src/components/guide/GuideModal.tsx');
  const list = modal.slice(modal.indexOf('{/* The topics list */}'));
  const inside = modal.slice(modal.indexOf('{/* Inside a topic'), modal.indexOf('{/* The topics list */}'));

  test('topics list: title, subtitle, hint, round close button', () => {
    assert.match(list, /text-\[19px\][^>]*>\{APP_GUIDE_TITLE\}/);
    assert.match(list, /text-xs[^>]*>\{APP_GUIDE_SUBTITLE\}/);
    assert.match(list, />اختر قسماً لتفتحه</);
    assert.match(modal, /w-\[34px\] h-\[34px\] rounded-full[\s\S]{0,400}aria-label="إغلاق"/);
  });

  test('topics list: full-width rows, 50px colored circle, 2-line description, chevron, no card', () => {
    assert.match(list, /w-\[50px\] h-\[50px\] rounded-full/);
    assert.match(list, /TOPIC_COLORS\[index % TOPIC_COLORS\.length\]/);
    for (const c of ['#d1fae5', '#065f46', '#fef3c7', '#92400e', '#dbeafe', '#1e3a8a', '#ede9fe', '#4c1d95', '#ffedd5', '#9a3412']) {
      assert.ok(modal.includes(`'${c}'`), c);
    }
    assert.match(list, /text-base font-bold[^>]*>\{t\.title\}/);
    assert.match(list, /line-clamp-2">\{t\.subtitle\}/);
    assert.match(list, /<ChevronLeft className="w-5 h-5 text-\[#a8a29e\]/);
    assert.match(list, /hover:bg-\[#faf8f2\] active:bg-\[#faf8f2\]/);
    assert.doesNotMatch(list, /\bborder\b|shadow/);
  });

  test('no two topics share an icon (البداية: rocket, الرئيسية: home)', () => {
    const icons = GUIDE_TOPICS.map((t) => t.icon);
    assert.equal(new Set(icons).size, icons.length);
    assert.equal(findGuideTopic('start')!.icon, 'rocket');
    assert.equal(findGuideTopic('home')!.icon, 'home');
    assert.match(modal, /rocket: Rocket/);
  });

  test('inside a topic: green bar with back button, title and subtitle, then the path', () => {
    assert.match(inside, /bg-\[#064e3b\] text-white/);
    assert.match(inside, /onClick=\{\(\) => setPickedId\(null\)\}\s*className="w-\[34px\] h-\[34px\] rounded-full bg-white\/\[0\.16\]/);
    assert.match(inside, /text-\[17px\][^>]*>\{topic\.title\}/);
    assert.match(inside, /text-xs text-\[#a7f3d0\][^>]*>\{topic\.subtitle\}/);
    assert.match(inside, /\{APP_GUIDE_TITLE\} \/ \{topic\.title\}/);
  });

  test('sections: plain numbered rows with plus / minus, thin dividers, all closed at first', () => {
    assert.match(modal, /useState<string \| null>\(null\)/);
    assert.ok(!modal.includes('sections[0]'), 'no section opens by itself');
    assert.match(modal, /divide-y-\[0\.5px\] divide-\[#e7e5e4\]/);
    assert.match(modal, /w-6 h-6 rounded-full bg-\[#f0efe9\]/);
    assert.match(modal, /const Sign = isOpenSection \? Minus : Plus;/);
    assert.match(modal, /text-\[15px\] font-bold \$\{isOpenSection \? 'text-\[#064e3b\]'/);
    assert.match(modal, /text-sm leading-\[1\.9\] text-\[#44403c\]/);
    assert.doesNotMatch(modal.slice(modal.indexOf('const TopicSections'), modal.indexOf('export const GuideModal')), /GUIDE_ICONS\[section\.icon\]/);
  });
});

/**
 * The difficulty of a stored question, and the ones a player chose. One rule for the app and the server:
 * a question saved without a difficulty is a medium one. Pure.
 */
export const LEVELS = [['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'صعب']] as const;
export type Level = (typeof LEVELS)[number][0];
export const ALL_LEVELS: readonly Level[] = LEVELS.map(([id]) => id);

export function levelOf(question: any): Level {
  const written = String(question?.level ?? '').trim().toLowerCase();
  return LEVELS.find(([id, label]) => id === written || label === written)?.[0] ?? 'medium';
}
export const levelLabel = (question: any): string => LEVELS.find(([id]) => id === levelOf(question))![1];

/** What was chosen, in order. Nothing valid (a room from before, a bad value) is all three. */
export function chosenLevels(value: unknown): Level[] {
  const kept = ALL_LEVELS.filter((l) => Array.isArray(value) && value.includes(l));
  return kept.length ? kept : [...ALL_LEVELS];
}
export const inLevels = (question: any, levels: unknown): boolean => chosenLevels(levels).includes(levelOf(question));

/** One press on a button. The last one chosen stays. */
export function toggleLevel(levels: readonly Level[], level: Level): Level[] {
  const next = levels.includes(level) ? levels.filter((l) => l !== level) : [...levels, level];
  return next.length ? chosenLevels(next) : [...levels];
}

export const levelsText = (levels: unknown): string => {
  const chosen = chosenLevels(levels);
  return LEVELS.filter(([id]) => chosen.includes(id)).map(([, label]) => label).join('، ');
};

/** The skills of a room that have a difficulty, as they are saved in its settings. */
const ROOM_SKILLS = [['ayahCompletion', 'إكمال الآية'], ['surahName', 'اسم السورة'], ['audio', 'التحدي الصوتي']] as const;

/** The settings a room was made with: saved inside surahFilters, a column that is there already. */
const settingsOf = (room: any): any => {
  const filters = room?.surahFilters;
  const inside = filters && typeof filters === 'object' && !Array.isArray(filters) ? filters : {};
  return { ...inside, ...(inside.roomSettings ?? {}) };
};

/** The difficulty chosen for the questions of one type in this room. */
export const roomLevels = (room: any, skill: (typeof ROOM_SKILLS)[number][0]): Level[] => chosenLevels(settingsOf(room)[skill]?.levels);

/**
 * What the players read in the waiting room: one line when every type has the same difficulty, else one for
 * each. Empty for a room without such questions ("who am I?", Islamic information) or made before this.
 */
export function roomLevelLines(room: any): string[] {
  if (String(room?.gameMode || '').toUpperCase() === 'WHO_AM_I') return [];
  const settings = settingsOf(room);
  const skills = ROOM_SKILLS.filter(([key]) => settings[key]?.isSelected && Array.isArray(settings[key]?.levels));
  const texts = skills.map(([key]) => levelsText(settings[key].levels));
  if (new Set(texts).size <= 1) return texts.slice(0, 1);
  return skills.map(([, name], i) => `${name}: ${texts[i]}`);
}

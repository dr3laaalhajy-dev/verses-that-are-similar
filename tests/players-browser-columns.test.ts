/**
 * Security sprint B (stage 2): the browser (anon key, code in src/) reads only allow-listed
 * columns of the players table.
 *
 * For every supabase.from('players') in src/ this test collects the columns the query reads:
 *   - .select('...')  (also the .select after .update / .insert)
 *   - filter columns: .eq / .neq / .in / .ilike / .like / .is / .gt / .gte / .lt / .lte / .order / .match
 *   - columns inside .or(...) strings, including strings built in a variable
 *     (orParts.push(`col.eq.${x}`), const filter = [`col.eq.${x}`, ...]).
 * Postgres needs SELECT on filter columns too, so they belong to the same list.
 *
 * Rules: every column is in BROWSER_PLAYER_COLUMNS, no '*', no password, no empty .select().
 * The list must also match the code exactly (no extra unused columns), because it becomes the
 * column-level GRANT for anon later.
 *
 * Run: node --import tsx --experimental-test-module-mocks --test tests/players-browser-columns.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** The columns 07-players-lockdown.sql grants for reading (unchanged since 07). */
export const BROWSER_PLAYER_COLUMNS_07 = [
  'id',
  'uniquePlayerId',
  'name',
  'username',
  'points',
  'cups',
  'streak',
  'completedChallengeIds',
  'seerahCompleted',
  'generalCompleted',
  'quranCompleted',
  'activeFrame',
  'equippedNameColor',
  'createdAt',
] as const;

/** Streak columns added by 08-streak-last-day.sql: the browser reads them, never writes them. */
export const BROWSER_STREAK_COLUMNS = ['lastStreakDay', 'bestStreak'] as const;

/** The preset picture column added by 09-avatar-id.sql: the browser reads it, never writes it. */
export const BROWSER_AVATAR_COLUMNS = ['avatarId'] as const;

/** The exact columns the browser reads from players (select + filter columns). */
export const BROWSER_PLAYER_COLUMNS = [...BROWSER_PLAYER_COLUMNS_07, ...BROWSER_STREAK_COLUMNS, ...BROWSER_AVATAR_COLUMNS] as const;

const FORBIDDEN = ['password'];

const ROOT = join(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listSourceFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const FROM_PLAYERS = /\.from\(\s*(['"`])players\1\s*\)/g;

/** End of the statement that starts at `start`: first ';' outside parens/brackets/braces/strings. */
function statementEnd(src: string, start: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) return i; // statement closed by an enclosing block
      depth--;
    } else if (ch === ';' && depth === 0) return i;
  }
  return src.length;
}

/** Start of the statement containing `pos`: after the previous ';', '{' or '}'. */
function statementStart(src: string, pos: number): number {
  for (let i = pos - 1; i >= 0; i--) {
    if (src[i] === ';' || src[i] === '{' || src[i] === '}') return i + 1;
  }
  return 0;
}

export interface PlayersQuery {
  file: string;
  line: number;
  index: number; // offset of .from('players') in the file
  text: string; // the statement, plus later statements that continue the same query variable
}

/** Finds every .from('players') query and the text of its whole chain. */
export function findPlayersQueries(src: string, file = '<inline>'): PlayersQuery[] {
  const out: PlayersQuery[] = [];
  for (const m of src.matchAll(FROM_PLAYERS)) {
    const at = m.index!;
    const s = statementStart(src, at);
    const e = statementEnd(src, at);
    let text = src.slice(s, e);
    // `let q = supabase.from('players')...` then `q = q.eq(...)` / `await q.select(...)` later.
    const decl = text.match(/\b(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*=/);
    if (decl) {
      const v = decl[1];
      const follow = src.slice(e, e + 1500); // the next lines of the same block
      const re = new RegExp(`(?:^|[^\\w$.])${v.replace(/\$/g, '\\$')}\\s*\\.[\\s\\S]*?(?:;|$)`, 'g');
      for (const f of follow.matchAll(re)) text += '\n' + f[0];
    }
    out.push({ file, line: src.slice(0, at).split('\n').length, index: at, text });
  }
  return out;
}

const FILTER_METHODS = 'eq|neq|in|ilike|like|is|gt|gte|lt|lte|order|match|contains|not|filter';

/** Columns referenced inside a PostgREST or() string: "a.eq.1,b.eq.x". */
function columnsInOrString(s: string): string[] {
  return [...s.matchAll(/(?:^|[,(`'"])\s*([A-Za-z_][\w]*)\.(?:eq|neq|ilike|like|is|in|gt|gte|lt|lte)\./g)].map(m => m[1]);
}

/** Resolves .or(<variable>) by finding where the variable's parts are built in the file. */
function resolveOrVariable(fileSrc: string, expr: string, at: number): string[] | null {
  const name = expr.trim().replace(/\.join\([^)]*\)$/, '').split('.').pop()!;
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
  const cols: string[] = [];
  const before = fileSrc.slice(Math.max(0, at - 4000), at);
  // orParts.push(`col.eq.${x}`)
  for (const p of before.matchAll(new RegExp(`\\b${name}\\.push\\(([^;]*?)\\);`, 'g'))) cols.push(...columnsInOrString(p[1]));
  // const name = [ `col.eq.${x}`, ... ].filter(...)
  for (const p of fileSrc.matchAll(new RegExp(`\\b(?:const|let)\\s+${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`, 'g'))) cols.push(...columnsInOrString(p[1]));
  return cols.length ? cols : null;
}

export interface ColumnScan {
  columns: string[];
  problems: string[];
}

/** Columns one players query reads, and problems (star, empty select, unresolvable or()). */
export function scanQuery(q: PlayersQuery, fileSrc: string, external: Record<string, string[]> = {}): ColumnScan {
  const columns: string[] = [];
  const problems: string[] = [];
  const where = `${q.file}:${q.line}`;

  for (const m of q.text.matchAll(/\.select\(\s*([^)]*)\)/g)) {
    const arg = m[1].trim();
    const lit = arg.match(/^(['"`])([\s\S]*)\1$/);
    if (!arg) { problems.push(`${where}: .select() without columns (= '*')`); continue; }
    if (!lit) { problems.push(`${where}: .select(${arg}) is not a string literal`); continue; }
    for (const c of lit[2].split(',').map(x => x.trim()).filter(Boolean)) {
      if (c.includes('*')) problems.push(`${where}: select '*'`);
      else if (/[():!]/.test(c)) problems.push(`${where}: embedded/renamed select '${c}'`);
      else columns.push(c);
    }
  }

  for (const m of q.text.matchAll(new RegExp(`\\.(?:${FILTER_METHODS})\\(\\s*(['"\`])([\\w]+)\\1`, 'g'))) columns.push(m[2]);

  for (const m of q.text.matchAll(/\.or\(\s*([^;]*?)\)\s*(?=[.;\n]|$)/g)) {
    const arg = m[1].trim();
    if (/^[`'"]/.test(arg)) { columns.push(...columnsInOrString(arg)); continue; }
    const ext = Object.keys(external).find(k => arg === k);
    if (ext) { columns.push(...external[ext]); continue; }
    const resolved = resolveOrVariable(fileSrc, arg, fileSrc.indexOf(q.text.slice(0, 60)));
    if (resolved) columns.push(...resolved);
    else problems.push(`${where}: cannot resolve .or(${arg})`);
  }

  return { columns: [...new Set(columns)], problems };
}

/** The only columns the browser may UPDATE (the column-level UPDATE grant for anon). */
export const BROWSER_PLAYER_UPDATE_COLUMNS = [
  'seerahCompleted',
  'generalCompleted',
  'activeFrame',
  'updatedAt',
] as const;

/** Keys of an object literal "{ a: 1, 'b': 2, c }"; null if it has a spread or computed key. */
function objectLiteralKeys(body: string): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) { cur += ch; if (ch === '\\') { cur += body[++i] ?? ''; } else if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  const keys: string[] = [];
  for (const p of parts) {
    const kv = p.match(/^\s*(['"]?)([A-Za-z_$][\w$]*)\1\s*:/);
    const shorthand = p.match(/^\s*([A-Za-z_$][\w$]*)\s*$/);
    if (kv) keys.push(kv[2]);
    else if (shorthand) keys.push(shorthand[1]);
    else return null; // spread (...x) or [computed]
  }
  return keys;
}

/** Text between the '{' at `open` and its matching '}'. */
function braceBody(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

/**
 * Keys written by `.update(name)`: the last `const/let name = { ... }` before `at`,
 * plus `name.key = ...` assignments between that declaration and `at`. null if not found.
 */
function resolveObjectVariable(fileSrc: string, name: string, at: number): string[] | null {
  const decls = [...fileSrc.slice(0, at).matchAll(new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=;]*=\\s*\\{`, 'g'))];
  if (!decls.length) return null;
  const d = decls[decls.length - 1];
  const open = d.index! + d[0].length - 1;
  const keys = objectLiteralKeys(braceBody(fileSrc, open));
  if (!keys) return null;
  const between = fileSrc.slice(open, at);
  for (const m of between.matchAll(new RegExp(`\\b${name}\\.([A-Za-z_$][\\w$]*)\\s*=(?!=)`, 'g'))) keys.push(m[1]);
  for (const m of between.matchAll(new RegExp(`\\b${name}\\[\\s*(['"])(\\w+)\\1\\s*\\]\\s*=(?!=)`, 'g'))) keys.push(m[2]);
  if (new RegExp(`\\b${name}\\[(?!\\s*['"])`).test(between)) return null; // name[variable] = ...
  return [...new Set(keys)];
}

/** Columns one players query writes with .update(...), and problems (unresolvable payload). */
export function scanUpdate(q: PlayersQuery, fileSrc: string, external: Record<string, string[]> = {}): ColumnScan {
  const columns: string[] = [];
  const problems: string[] = [];
  const where = `${q.file}:${q.line}`;
  for (const m of q.text.matchAll(/\.update\(\s*/g)) {
    const rest = q.text.slice(m.index! + m[0].length);
    if (rest.startsWith('{')) {
      const keys = objectLiteralKeys(braceBody(rest, 0));
      if (keys) columns.push(...keys); else problems.push(`${where}: .update({...}) with spread/computed key`);
      continue;
    }
    const arg = (rest.match(/^([A-Za-z_$][\w$.]*)\s*\)/) ?? [])[1];
    if (!arg) { problems.push(`${where}: .update(...) argument not understood`); continue; }
    if (arg in external) { columns.push(...external[arg]); continue; }
    const keys = arg.includes('.') ? null : resolveObjectVariable(fileSrc, arg, q.index);
    if (keys) columns.push(...keys); else problems.push(`${where}: cannot resolve .update(${arg})`);
  }
  return { columns: [...new Set(columns)], problems };
}

/**
 * .update() payloads built in another file (offlineSyncManager replays queued items):
 *   - item.payload.playerUpdate: the CERTIFICATE item; IslamicQuiz.tsx builds it (const updateData).
 *   - item.payload.updateData: the PLAYER_CHALLENGE item; nothing queues it today, adds no column.
 */
function externalUpdateSources(): Record<string, string[]> {
  const quiz = readFileSync(join(SRC, 'components/IslamicQuiz.tsx'), 'utf8');
  const at = quiz.indexOf('playerUpdate: updateData');
  const cols = resolveObjectVariable(quiz, 'updateData', at) ?? [];
  return { 'item.payload.playerUpdate': cols, 'item.payload.updateData': [] };
}

/**
 * .or() arguments built in another file (offlineSyncManager replays queued items):
 *   - item.payload.playerIdFilter: the CERTIFICATE item; IslamicQuiz.tsx builds it
 *     (const playerIdFilter = [...]).
 *   - item.payload.filter: the PLAYER_CHALLENGE item; nothing in src queues it today
 *     (checked by a test below), so it adds no column.
 */
function externalOrSources(): Record<string, string[]> {
  const quiz = readFileSync(join(SRC, 'components/IslamicQuiz.tsx'), 'utf8');
  const cols = resolveOrVariable(quiz, 'playerIdFilter', quiz.length) ?? [];
  return { 'item.payload.playerIdFilter': cols, 'item.payload.filter': [] };
}

function scanSrc() {
  const external = externalOrSources();
  const externalUpdates = externalUpdateSources();
  const perQuery: { where: string; columns: string[] }[] = [];
  const perUpdate: { where: string; columns: string[] }[] = [];
  const inserts: string[] = [];
  const problems: string[] = [];
  const updateProblems: string[] = [];
  for (const path of listSourceFiles(SRC)) {
    const src = readFileSync(path, 'utf8');
    for (const q of findPlayersQueries(src, relative(ROOT, path))) {
      const where = `${q.file}:${q.line}`;
      const r = scanQuery(q, src, external);
      perQuery.push({ where, columns: r.columns });
      problems.push(...r.problems);
      if (/\.(insert|upsert)\s*\(/.test(q.text)) inserts.push(where);
      if (/\.update\s*\(/.test(q.text)) {
        const u = scanUpdate(q, src, externalUpdates);
        perUpdate.push({ where, columns: u.columns });
        updateProblems.push(...u.problems);
      }
    }
  }
  return { perQuery, perUpdate, inserts, problems, updateProblems };
}

describe('scanner self-check (catches the bad cases)', () => {
  const scan = (code: string) => {
    const [q] = findPlayersQueries(code);
    return scanQuery(q, code);
  };

  test("select('*') is a problem", () => {
    assert.ok(scan(`const r = await supabase.from('players').select('*').eq('id', 1);`).problems.length > 0);
  });
  test('empty .select() is a problem', () => {
    assert.ok(scan(`const r = await supabase.from('players').update({a: 1}).eq('id', 1).select();`).problems.length > 0);
  });
  test('password in select is found', () => {
    assert.ok(scan(`const r = await supabase.from('players').select('id, password');`).columns.includes('password'));
  });
  test('update then select after a variable chain', () => {
    const code = `let q = supabase.from('players').update(d);
      if (a) q = q.eq('uniquePlayerId', a);
      const { data } = await q.select('id, seerahCompleted');`;
    assert.deepEqual(scan(code).columns.sort(), ['id', 'seerahCompleted', 'uniquePlayerId'].sort());
  });
  test('or() built in an array variable is resolved', () => {
    const code = `const orFilter = [a ? \`username.eq.\${a}\` : null, b ? \`id.eq.\${b}\` : null].filter(Boolean).join(',');
      const r = await supabase.from('players').select('name').or(orFilter);`;
    assert.deepEqual(scan(code).columns.sort(), ['id', 'name', 'username']);
  });
  test('or() built with push is resolved', () => {
    const code = `const orParts = []; orParts.push(\`cups.eq.\${x}\`);
      const r = await supabase.from('players').select('name').or(orParts.join(','));`;
    assert.deepEqual(scan(code).columns.sort(), ['cups', 'name']);
  });
  test('unknown or() source is a problem', () => {
    assert.ok(scan(`const r = await supabase.from('players').select('id').or(mystery);`).problems.length > 0);
  });

  const upd = (code: string) => {
    const [q] = findPlayersQueries(code);
    return scanUpdate(q, code);
  };
  test('update with an inline object: its keys', () => {
    assert.deepEqual(upd(`await supabase.from('players').update({ password: h, 'points': 1 }).eq('id', 1);`).columns, ['password', 'points']);
  });
  test('update with a variable: declared keys plus later assignments', () => {
    const code = `const d: any = { updatedAt: now };
      if (x) d.cups = 5;
      await supabase.from('players').update(d).eq('id', 1);`;
    assert.deepEqual(upd(code).columns.sort(), ['cups', 'updatedAt']);
  });
  test('update with a spread or an unknown variable is a problem', () => {
    assert.ok(upd(`const d = { ...x }; await supabase.from('players').update(d).eq('id', 1);`).problems.length > 0);
    assert.ok(upd(`await supabase.from('players').update(mystery).eq('id', 1);`).problems.length > 0);
  });
});

describe('browser reads only allow-listed players columns', () => {
  const { perQuery, perUpdate, inserts, problems, updateProblems } = scanSrc();
  const allowed = new Set<string>(BROWSER_PLAYER_COLUMNS);
  const updatable = new Set<string>(BROWSER_PLAYER_UPDATE_COLUMNS);

  test('no INSERT / UPSERT on players from the browser', () => {
    assert.deepEqual(inserts, []);
  });

  test('every .update() payload is understood (no spread, no unknown variable)', () => {
    assert.ok(perUpdate.length >= 10, `found only ${perUpdate.length} updates`);
    assert.deepEqual(updateProblems, []);
  });

  test('.update() writes only BROWSER_PLAYER_UPDATE_COLUMNS', () => {
    const bad = perUpdate
      .map(u => ({ where: u.where, extra: u.columns.filter(c => !updatable.has(c)) }))
      .filter(u => u.extra.length > 0);
    assert.deepEqual(bad, []);
  });

  test('07-players-lockdown.sql grants exactly these columns', () => {
    const sql = readFileSync(join(ROOT, 'supabase/hotfix/07-players-lockdown.sql'), 'utf8')
      .replace(/--.*$/gm, '');
    const grant = (priv: string) => {
      const m = sql.match(new RegExp(`GRANT\\s+${priv}\\s*\\(([^)]*)\\)\\s*ON\\s+public\\.players\\s+TO\\s+anon`, 'i'));
      return m ? m[1].split(',').map(c => c.trim().replace(/^"|"$/g, '')).sort() : null;
    };
    assert.deepEqual(grant('SELECT'), [...BROWSER_PLAYER_COLUMNS_07].sort());
    assert.deepEqual(grant('UPDATE'), [...BROWSER_PLAYER_UPDATE_COLUMNS].sort());
    assert.doesNotMatch(sql, /GRANT[^;]*\b(INSERT|DELETE)\b[^;]*TO\s+anon/i);
    assert.doesNotMatch(sql, /\bPOLICY\b/i);
  });

  test('08-streak-last-day.sql grants SELECT only on the streak columns, never UPDATE/INSERT', () => {
    const sql = readFileSync(join(ROOT, 'supabase/hotfix/08-streak-last-day.sql'), 'utf8')
      .replace(/--.*$/gm, '');
    const grants = [...sql.matchAll(/GRANT\s+([A-Z, ]+?)\s*\(([^)]*)\)\s*ON\s+public\.players\s+TO\s+anon/gi)]
      .map(m => ({ priv: m[1].trim().toUpperCase(), cols: m[2].split(',').map(c => c.trim().replace(/^"|"$/g, '')).sort() }));
    assert.deepEqual(grants, [{ priv: 'SELECT', cols: [...BROWSER_STREAK_COLUMNS].sort() }]);
    assert.doesNotMatch(sql, /GRANT[^;]*\b(INSERT|UPDATE|DELETE)\b[^;]*TO\s+anon/i);
    assert.doesNotMatch(sql, /\bPOLICY\b/i);
    for (const c of BROWSER_STREAK_COLUMNS) {
      assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS "${c}"`));
      assert.ok(!(BROWSER_PLAYER_UPDATE_COLUMNS as readonly string[]).includes(c), `${c} must not be writable by the browser`);
    }
    const rollback = readFileSync(join(ROOT, 'supabase/hotfix/08-streak-last-day-rollback.sql'), 'utf8');
    for (const c of BROWSER_STREAK_COLUMNS) assert.match(rollback, new RegExp(`DROP COLUMN IF EXISTS "${c}"`));
  });

  test('09-avatar-id.sql grants SELECT only on avatarId, never UPDATE/INSERT; rollback drops it', () => {
    const sql = readFileSync(join(ROOT, 'supabase/hotfix/09-avatar-id.sql'), 'utf8')
      .replace(/--.*$/gm, '');
    const grants = [...sql.matchAll(/GRANT\s+([A-Z, ]+?)\s*\(([^)]*)\)\s*ON\s+public\.players\s+TO\s+anon/gi)]
      .map(m => ({ priv: m[1].trim().toUpperCase(), cols: m[2].split(',').map(c => c.trim().replace(/^"|"$/g, '')).sort() }));
    assert.deepEqual(grants, [{ priv: 'SELECT', cols: [...BROWSER_AVATAR_COLUMNS].sort() }]);
    assert.doesNotMatch(sql, /GRANT[^;]*\b(INSERT|UPDATE|DELETE)\b[^;]*TO\s+anon/i);
    assert.doesNotMatch(sql, /\bPOLICY\b/i);
    for (const c of BROWSER_AVATAR_COLUMNS) {
      assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS "${c}" text DEFAULT NULL`));
      assert.ok(!(BROWSER_PLAYER_UPDATE_COLUMNS as readonly string[]).includes(c), `${c} must not be writable by the browser`);
    }
    assert.match(sql, /CHECK \("avatarId" IS NULL OR "avatarId" ~ '\^avatar-\[0-9\]\{2\}\$'\)/);
    const rollback = readFileSync(join(ROOT, 'supabase/hotfix/09-avatar-id-rollback.sql'), 'utf8');
    for (const c of BROWSER_AVATAR_COLUMNS) {
      assert.match(rollback, new RegExp(`DROP COLUMN IF EXISTS "${c}"`));
      assert.match(rollback, new RegExp(`REVOKE SELECT \\("${c}"\\) ON public\\.players FROM anon`));
    }
  });

  test('BROWSER_PLAYER_UPDATE_COLUMNS matches the code exactly (no unused column)', () => {
    const used = new Set(perUpdate.flatMap(u => u.columns));
    assert.deepEqual([...updatable].filter(c => !used.has(c)), []);
  });

  test('the scan found the players queries in src', () => {
    assert.ok(perQuery.length >= 17, `found only ${perQuery.length} queries`);
  });

  test("no '*', no empty .select(), every .or() resolved", () => {
    assert.deepEqual(problems, []);
  });

  test('no query reads password', () => {
    const bad = perQuery.filter(q => q.columns.some(c => FORBIDDEN.includes(c)));
    assert.deepEqual(bad, []);
  });

  test('every column is in BROWSER_PLAYER_COLUMNS', () => {
    const bad = perQuery
      .map(q => ({ where: q.where, extra: q.columns.filter(c => !allowed.has(c)) }))
      .filter(q => q.extra.length > 0);
    assert.deepEqual(bad, []);
  });

  test('nothing queues a PLAYER_CHALLENGE item (its .or(filter) source is unknown)', () => {
    const queuers = listSourceFiles(SRC).filter(p =>
      /enqueueSyncItem\(\s*['"`]PLAYER_CHALLENGE/.test(readFileSync(p, 'utf8')));
    assert.deepEqual(queuers.map(p => relative(ROOT, p)), []);
  });

  test('BROWSER_PLAYER_COLUMNS matches the code exactly (no unused column)', () => {
    const used = new Set(perQuery.flatMap(q => q.columns));
    assert.deepEqual([...allowed].filter(c => !used.has(c)), []);
  });
});

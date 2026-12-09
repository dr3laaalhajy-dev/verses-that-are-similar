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

/** The exact columns the browser reads from players (select + filter columns). */
export const BROWSER_PLAYER_COLUMNS = [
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
    out.push({ file, line: src.slice(0, at).split('\n').length, text });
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
  const perQuery: { where: string; columns: string[] }[] = [];
  const problems: string[] = [];
  for (const path of listSourceFiles(SRC)) {
    const src = readFileSync(path, 'utf8');
    for (const q of findPlayersQueries(src, relative(ROOT, path))) {
      const r = scanQuery(q, src, external);
      perQuery.push({ where: `${q.file}:${q.line}`, columns: r.columns });
      problems.push(...r.problems);
    }
  }
  return { perQuery, problems };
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
});

describe('browser reads only allow-listed players columns', () => {
  const { perQuery, problems } = scanSrc();
  const allowed = new Set<string>(BROWSER_PLAYER_COLUMNS);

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

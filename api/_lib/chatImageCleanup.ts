/**
 * The daily deletion of the images of the chat, part of cleanup-deleted (SQL: supabase/hotfix/52-chat-images.sql). It runs
 * after the accounts, the messages and the groups. The database says which files nothing needs any more (chat_images_take):
 * a new way to delete a message needs nothing here. The switch of the images does not stop it.
 *
 * A row goes only after its file: a file that B2 did not delete keeps its row, and is tried again the next night.
 * Never log the name of a file or its version.
 */
import { isNotThereYet } from './chatSwitches.js';
import { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, copyFile, deleteFile } from './b2Storage.js';

const BATCH = 50;
const AT_ONCE = 10;
const COPIES = 20;
const TIME_MS = 5000;
/** As long as the image itself: after that there is nothing to copy. */
const COPY_DAYS = 60;
/** The daily counts, to look back at. */
const USAGE_KEEP_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;

/** deleted: files and rows gone. left: files B2 did not delete, for the next night. copied: images of reports whose copy had failed. */
export interface ImageCleanup { deleted: number; left: number; copied: number; failed: string[] }

const reason = (e: any) => (e instanceof B2Error ? e.message : `code ${String(e?.message || 'unknown').slice(0, 16)}`);

/** Never throws, and one failed step or file does not stop the others. Before SQL 52 all of it is passed over in silence. */
export async function purgeChatImages(db: any, now = Date.now()): Promise<ImageCleanup> {
  const done: ImageCleanup = { deleted: 0, left: 0, copied: 0, failed: [] };
  const run = async <T = any>(query: PromiseLike<{ data?: any; error: any }>): Promise<T> => {
    const { data, error } = await query;
    if (error) throw new Error(String(error.code || 'db'));
    return data;
  };
  const daysAgo = (days: number) => new Date(now - days * DAY).toISOString();
  /** One line for each kind of failure, not for each file. */
  const failures = new Map<string, number>();
  const failedOne = (e: any) => { failures.set(reason(e), (failures.get(reason(e)) ?? 0) + 1); };
  const inTurns = async (rows: any[], until: number, work: (row: any) => Promise<void>) => {
    for (let i = 0; i < rows.length && Date.now() < until; i += AT_ONCE) {
      await Promise.all(rows.slice(i, i + AT_ONCE).map((row) => work(row).catch(failedOne)));
    }
  };

  const steps: [string, () => Promise<unknown>][] = [
    // First: a source that is copied now can be deleted now
    ['report copies', async () => {
      const waiting = await run<any[]>(db.from('chat_images').select('id, source_id').eq('kind', 'evidence').eq('dropped', false)
        .is('version_id', null).gte('created_at', daysAgo(COPY_DAYS)).order('created_at', { ascending: false }).limit(COPIES)) || [];
      if (waiting.length === 0) return;
      const sources = await run<any[]>(db.from('chat_images').select('id, version_id').in('id', waiting.map((w) => w.source_id)).eq('dropped', false)) || [];
      const versions = new Map(sources.map((s) => [s.id, s.version_id]));
      await inTurns(waiting.filter((w) => versions.get(w.source_id)), Date.now() + TIME_MS, async (row) => {
        const name = EVIDENCE_PREFIX + row.id;
        const version = await copyFile(LIVE_PREFIX + row.source_id, versions.get(row.source_id), name);
        // Not recorded: nothing would ever delete this copy
        const kept = await run(db.rpc('chat_image_kept', { p_evidence: row.id, p_version: version })).catch((e) => e);
        if (kept !== true) {
          await deleteFile(name, version);
          throw kept instanceof Error ? kept : new Error('not kept');
        }
        done.copied += 1;
      });
    }],
    ['files', async () => {
      const until = Date.now() + TIME_MS;
      for (;;) {
        // Each is given once a night
        const due = await run<any[]>(db.rpc('chat_images_take', { p_limit: BATCH })) || [];
        const before = done.deleted;
        await inTurns(due, until, async (row) => {
          if (row.version_id) await deleteFile((row.kind === 'evidence' ? EVIDENCE_PREFIX : LIVE_PREFIX) + row.id, row.version_id);
          await run(db.from('chat_images').delete().eq('id', row.id));
          done.deleted += 1;
        });
        const gone = done.deleted - before;
        done.left += due.length - gone;
        // B2 answers nothing: the rest would fail too, each after its own wait
        if (due.length < BATCH || gone === 0 || Date.now() >= until) return;
      }
    }],
    ['daily counts', () => run(db.from('chat_image_usage').delete().lt('day', daysAgo(USAGE_KEEP_DAYS).slice(0, 10)))],
  ];
  for (const [name, work] of steps) {
    failures.clear();
    try {
      await work();
    } catch (e: any) {
      if (isNotThereYet(e?.message)) continue;
      failedOne(e);
    }
    if (failures.size === 0) continue;
    done.failed.push(name);
    for (const [why, count] of failures) console.error(`[chatImages] ${name}: ${count} failed (${why})`);
  }
  return done;
}

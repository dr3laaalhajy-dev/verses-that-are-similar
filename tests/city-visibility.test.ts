/** The founder's switch that hides the 3D city. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CityCard, GroupChallengeCard } from '../src/components/hub/MainCards.tsx';

process.env.SUPABASE_URL ||= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { CITY_SETTINGS_ROW_ID, readHideCity, writeHideCity } = await import('../api/_lib/cityVisibility.ts');

/** One table of rows by id; `columns` are the JSON columns this database has. */
function database(columns = ['version_control', 'versionControl']) {
  const rows = new Map<number, any>();
  return {
    rows,
    from(table: string) {
      assert.equal(table, 'system_settings');
      let id = 0;
      const query: any = {
        select: () => query,
        eq: (_: string, value: number) => { id = value; return query; },
        maybeSingle: async () => ({ data: rows.get(id) ?? null, error: null }),
        upsert: async (row: any) => {
          const unknown = Object.keys(row).find((k) => /version/i.test(k) && !columns.includes(k));
          if (unknown) return { error: { code: 'PGRST204', message: `no column ${unknown}` } };
          rows.set(row.id, { ...rows.get(row.id), ...row });
          return { error: null };
        },
      };
      return query;
    },
  };
}

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('hiding the city', () => {
  test('shown at first, hidden and shown again', async () => {
    const db = database();
    assert.equal(await readHideCity(db), false);
    await writeHideCity(true, db);
    assert.equal(await readHideCity(db), true);
    await writeHideCity(false, db);
    assert.equal(await readHideCity(db), false);
    assert.deepEqual([...db.rows.keys()], [CITY_SETTINGS_ROW_ID]);
  });

  test('works with either JSON column alone, and says so when nothing was saved', async () => {
    for (const column of ['version_control', 'versionControl']) {
      const db = database([column]);
      await writeHideCity(true, db);
      assert.equal(await readHideCity(db), true, column);
    }
    await assert.rejects(async () => writeHideCity(true, database([])));
  });

  test('its row belongs to no other feature', () => {
    const taken = readdirSync(new URL('../api/_lib/', import.meta.url))
      .filter((file) => file !== 'cityVisibility.ts')
      .flatMap((file) => [...read(`api/_lib/${file}`).matchAll(/ROW_ID\s*=\s*(\d+)/g)].map((m) => Number(m[1])));
    assert.ok(taken.length >= 6);
    // 8 and 9 belong to the notification settings and the group challenge switch
    assert.ok(![...taken, 1, 8, 9].includes(CITY_SETTINGS_ROW_ID));
  });

  test('only after the founder check, and only when the switch was sent', () => {
    const src = read('api/settings.ts');
    const at = src.indexOf('if (hideCity !== undefined) await writeHideCity');
    assert.ok(at > src.indexOf('if (!isFounder)') && src.indexOf('if (!isFounder)') > 0);
  });

  test('the challenges screen leaves its card out', () => {
    assert.match(read('src/pages/ChallengesHubPage.tsx'), /\{!systemSettings\.hideCity && <CityCard onOpen=\{\(\) => setView\('city'\)\}/);
  });
});

test('the daily challenge is opened from the streak and the home page, not from the challenges', () => {
  assert.ok(!read('src/pages/ChallengesHubPage.tsx').includes('id="daily"'));
  assert.match(read('src/components/common/GlobalOverlays.tsx'), /app\.handleStartDaily\(\)/);
  assert.match(read('src/pages/HomePage.tsx'), /onClick=\{handleStartDaily\}/);
});

test('the group challenge and the city are one button each, with a drawing screen readers skip', () => {
  for (const [Card, title] of [[GroupChallengeCard, 'التحدي الجماعي'], [CityCard, 'التجوال ثلاثي الأبعاد']] as const) {
    const html = renderToStaticMarkup(React.createElement(Card, { onOpen() {} }));
    assert.equal(html.match(/<button/g)?.length, 1);
    assert.ok(html.includes(title));
    assert.match(html, /<svg viewBox="0 0 200 110" aria-hidden="true"/);
  }
  assert.match(read('src/pages/ChallengesHubPage.tsx'), /<GroupChallengeCard onOpen=\{\(\) => setView\('group_join'\)\}/);
});

test('white buttons on the pictures stay white in the dark theme, which repaints .bg-white', () => {
  for (const file of ['src/components/hub/MainCards.tsx', 'src/components/city/CityScenePicker.tsx']) {
    assert.ok(!/bg-white[\s'"]/.test(read(file)), file);
  }
});

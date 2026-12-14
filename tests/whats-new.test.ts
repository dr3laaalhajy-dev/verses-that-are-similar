import { describe, it, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import bcrypt from 'bcryptjs';
import { signAdminToken } from '../api/_lib/jwt.ts';
import WhatsNewModal, { whatsNewViewKey } from '../src/components/WhatsNewModal.tsx';
import WhatsNewAdminSection, {
  parseWhatsNewCodeInput,
  WHATS_NEW_AI_PROMPT_TEMPLATE,
  WHATS_NEW_CODE_SAMPLE,
  WHATS_NEW_EMPTY_AI_TEMPLATE,
} from '../src/components/Admin/WhatsNewAdminSection.tsx';
import SettingsMenu from '../src/components/Settings/SettingsMenu.tsx';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 100;
  dropAlbumsTable = false;
  from(t: string) {
    return new Query(this, t);
  }
  rows(t: string) {
    return (this.tables[t] ||= []);
  }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private conflict = 'id';
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not() { return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: any; error: any } {
    if (this.table === 'app_update_albums' && this.db.dropAlbumsTable) {
      return { data: null, error: { code: '42P01', message: 'relation "public.app_update_albums" does not exist' } };
    }
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        const existing = this.op === 'upsert'
          ? all.find((r) => String(r[this.conflict]) === String(item[this.conflict]))
          : undefined;
        if (existing) {
          Object.assign(existing, item);
          out.push({ ...existing });
        } else {
          const row = { id: item.id ?? this.db.nextId++, ...item };
          all.push(row);
          out.push({ ...row });
        }
      }
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: r.error } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t) };
let settingsHandler: any;
let whatsNewLib: typeof import('../api/_lib/whatsNewHandler.ts');

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
  };
}

const tok = (adminId: number, role: string) => signAdminToken({ adminId, role, tv: 0 }, '1h');

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  whatsNewLib = await import('../api/_lib/whatsNewHandler.ts');
  settingsHandler = (await import('../api/settings.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  const now = new Date().toISOString();
  db.rows('admins').push(
    { id: 1, username: 'founder', name: 'المؤسس علاء', password: bcrypt.hashSync('p', 4), role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, player_id: 1, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 2, username: 'player-2', name: 'مساعد', password: bcrypt.hashSync('p', 4), role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, player_id: 2, activated_at: now, revoked_at: null, token_version: 0 },
  );
});

describe("What's New API & exclusivity", () => {
  for (const dropTable of [false, true]) {
    it(`enforces Founder-only writes, single active album rule, and public active GET (dropTable=${dropTable})`, async () => {
      db.dropAlbumsTable = dropTable;

      // 1. Public GET initially returns null
      const r0 = mockRes();
      await settingsHandler({ method: 'GET', query: { target: 'whats-new' }, headers: {} } as any, r0);
      assert.equal(r0.statusCode, 200);
      assert.equal(r0.body.activeAlbum, null);

      // 2. Non-founder rejected (401 unauth, 403 CO_FOUNDER)
      const unauth = mockRes();
      await settingsHandler({ method: 'POST', query: { target: 'whats-new' }, headers: {}, body: { title: 'x' } } as any, unauth);
      assert.equal(unauth.statusCode, 401);

      const co = mockRes();
      await settingsHandler({ method: 'POST', query: { target: 'whats-new' }, headers: { authorization: `Bearer ${tok(2, 'CO_FOUNDER')}` }, body: { title: 'x' } } as any, co);
      assert.equal(co.statusCode, 403);

      // 3. Founder creates Album A with 5 slides & isActive=true
      const slidesA = [1, 2, 3, 4, 5].map((n) => ({
        title: `ميزة ${n}`,
        tag: 'ميزة جديدة',
        subtitle: `شرح الميزة ${n}`,
        icon: 'sparkles',
        highlights: [{ title: `تفصيل ${n}`, desc: 'وصف' }],
      }));
      const createA = mockRes();
      await settingsHandler({
        method: 'POST',
        query: { target: 'whats-new' },
        headers: { authorization: `Bearer ${tok(1, 'FOUNDER')}` },
        body: { title: 'تحديث v2.6', versionLabel: 'v2.6', isActive: true, slides: slidesA },
      } as any, createA);
      assert.equal(createA.statusCode, 201);
      assert.equal(createA.body.album.slides.length, 5);
      assert.equal(createA.body.album.isActive, true);
      const idA = createA.body.album.id;

      // 4. Founder creates Album B with isActive=true -> Album A must deactivate automatically
      const createB = mockRes();
      await settingsHandler({
        method: 'POST',
        query: { target: 'whats-new' },
        headers: { authorization: `Bearer ${tok(1, 'FOUNDER')}` },
        body: {
          title: 'تحديث v2.7',
          versionLabel: 'v2.7',
          isActive: true,
          slides: [{ title: 'تحديث منفرد', tag: 'تحسين المظهر', subtitle: 'وصف', icon: 'rocket', highlights: [] }],
        },
      } as any, createB);
      assert.equal(createB.statusCode, 201);
      const idB = createB.body.album.id;

      const activeNow = createB.body.albums.filter((a: any) => a.isActive);
      assert.equal(activeNow.length, 1);
      assert.equal(activeNow[0].id, idB);

      // 5. Public GET returns only Album B
      const pubRes = mockRes();
      await settingsHandler({ method: 'GET', query: { target: 'whats-new' }, headers: {} } as any, pubRes);
      assert.equal(pubRes.statusCode, 200);
      assert.equal(pubRes.body.activeAlbum.id, idB);

      // 6. Toggle Album A back on via PUT -> deactivates B
      const toggleA = mockRes();
      await settingsHandler({
        method: 'PUT',
        query: { target: 'whats-new' },
        headers: { authorization: `Bearer ${tok(1, 'FOUNDER')}` },
        body: { id: idA, isActive: true, bumpRevision: true },
      } as any, toggleA);
      assert.equal(toggleA.statusCode, 200);
      assert.equal(toggleA.body.album.revision, 2);
      assert.equal(toggleA.body.albums.filter((a: any) => a.isActive).map((a: any) => a.id)[0], idA);

      // 7. Delete Album B
      const delB = mockRes();
      await settingsHandler({
        method: 'DELETE',
        query: { target: 'whats-new', id: idB },
        headers: { authorization: `Bearer ${tok(1, 'FOUNDER')}` },
      } as any, delB);
      assert.equal(delB.statusCode, 200);
      assert.equal(delB.body.albums.length, 1);
    });
  }

  it('sanitizes image URLs strictly against unsafe protocols', () => {
    assert.equal(whatsNewLib.sanitizeImageUrl('javascript:alert(1)'), null);
    assert.equal(whatsNewLib.sanitizeImageUrl('http://insecure.example/a.png'), null);
    assert.equal(whatsNewLib.sanitizeImageUrl('https://cdn.example.com/a.webp'), 'https://cdn.example.com/a.webp');
    assert.equal(whatsNewLib.sanitizeImageUrl('data:image/webp;base64,AAAA'), 'data:image/webp;base64,AAAA');
  });
});

describe("What's New UI, Settings & no emojis", () => {
  it('WhatsNewModal renders seamless gradient modal, next/close buttons, and view key', () => {
    const album = {
      id: 'upd-1',
      title: 'تحديث الموسوعة والأمان',
      versionLabel: 'v2.6',
      isActive: true,
      revision: 3,
      slides: [
        { id: 's1', tag: 'ميزة جديدة', title: 'شريحة 1', subtitle: 'وصف 1', icon: 'book', highlights: [{ title: 'نقطة 1' }] },
        { id: 's2', tag: 'حماية', title: 'شريحة 2', subtitle: 'وصف 2', icon: 'shield', highlights: [] },
      ],
    };
    assert.equal(whatsNewViewKey(album), 'upd-1:3');

    const h = renderToStaticMarkup(
      React.createElement(WhatsNewModal, { isOpen: true, album, onClose: () => {} })
    );
    assert.match(h, /data-whats-new-modal/);
    assert.match(h, /data-whats-new-close-x/);
    assert.match(h, /data-whats-new-next/);
    assert.match(h, /التالي/);
    assert.match(h, /radial-gradient/);

    const lastOnly = renderToStaticMarkup(
      React.createElement(WhatsNewModal, {
        isOpen: true,
        album: { ...album, slides: [album.slides[0]] },
        onClose: () => {},
      })
    );
    assert.match(lastOnly, /data-whats-new-done/);
    assert.match(lastOnly, /إغلاق/);
  });

  it('SettingsMenu shows "التحديثات الجديدة" in the التطبيق group by default and supports hiding when explicitly false', () => {
    const baseProps: any = {
      avatarId: null, name: 'لاعب', username: 'u', uniqueId: 'MT-1',
      pushGranted: false, pushLoading: false, pushHint: null, showAdminRow: false,
      onOpenPage: () => {}, onToggleNotifications: () => {}, onOpenGuide: () => {},
      onOpenAdmin: () => {}, onOpenPrivacy: () => {}, onOpenTerms: () => {},
      onLogout: () => {}, onDeleteAccount: () => {},
    };
    const defaultRendered = renderToStaticMarkup(React.createElement(SettingsMenu, baseProps));
    assert.match(defaultRendered, /data-settings-row="whatsNew"/);
    assert.match(defaultRendered, /التحديثات الجديدة/);

    const hiddenRow = renderToStaticMarkup(React.createElement(SettingsMenu, { ...baseProps, showWhatsNewRow: false }));
    assert.doesNotMatch(hiddenRow, /data-settings-row="whatsNew"/);

    const withSub = renderToStaticMarkup(
      React.createElement(SettingsMenu, { ...baseProps, showWhatsNewRow: true, whatsNewSub: 'v2.6' })
    );
    assert.match(withSub, /data-settings-row="whatsNew"/);
    assert.match(withSub, /v2\.6/);
  });

  it('Code-to-Design parser converts JSON (with or without markdown fences / trailing commas) & rejects bad inputs', () => {
    const sampleRes = parseWhatsNewCodeInput(WHATS_NEW_CODE_SAMPLE);
    assert.equal(sampleRes.ok, true);
    if (sampleRes.ok) {
      assert.equal(sampleRes.album.slides.length, 2);
      assert.equal(sampleRes.album.slides[0].highlights.length, 2);
    }

    const fenced = [
      '```json',
      '{',
      '  "title": "تحديث النسخة الذهبية",',
      '  "versionLabel": "v2.7",',
      '  "slides": [',
      '    { "title": "سجل بلاغاتي", "highlights": ["متابعة حالة البلاغ", { "title": "رد الإدارة", "desc": "يظهر مباشرة" }], },',
      '  ],',
      '}',
      '```',
    ].join('\n');
    const fencedRes = parseWhatsNewCodeInput(fenced);
    assert.equal(fencedRes.ok, true);
    if (fencedRes.ok) {
      assert.equal(fencedRes.album.title, 'تحديث النسخة الذهبية');
      assert.equal(fencedRes.album.slides[0].highlights[0].title, 'متابعة حالة البلاغ');
      assert.equal(fencedRes.album.slides[0].highlights[1].desc, 'يظهر مباشرة');
    }

    const emptyRes = parseWhatsNewCodeInput('   ');
    assert.equal(emptyRes.ok, false);

    const badJson = parseWhatsNewCodeInput('{bad json');
    assert.equal(badJson.ok, false);
  });

  it('AdminDashboard puts WhatsNewAdminSection in its own whats_new tab (separate from app_update) and renders import button', () => {
    const dash = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    assert.match(dash, /data-admin-tab="whats_new"/);
    assert.match(dash, /activeTab === 'whats_new' \? \(\s*canManageWhatsNewTab \? \(\s*<WhatsNewAdminSection/);
    const appUpdateSection = dash.slice(dash.indexOf("activeTab === 'app_update'"), dash.indexOf("activeTab === 'whats_new'"));
    assert.ok(!appUpdateSection.includes('<WhatsNewAdminSection'), 'WhatsNewAdminSection must not stay inside app_update tab');

    const sectionHtml = renderToStaticMarkup(
      React.createElement(WhatsNewAdminSection, { token: 't', askConfirm: () => {} })
    );
    assert.match(sectionHtml, /data-whats-new-import-code/);
    assert.match(sectionHtml, /استيراد من كود/);
    assert.match(sectionHtml, /data-whats-new-ai-guide/);
    assert.match(sectionHtml, /data-whats-new-copy-blank/);
    assert.match(sectionHtml, /data-whats-new-copy-ai-prompt/);
    assert.match(sectionHtml, /data-whats-new-blank-template/);

    const parsedBlank = JSON.parse(WHATS_NEW_EMPTY_AI_TEMPLATE);
    assert.equal(parsedBlank.title, '');
    assert.equal(Array.isArray(parsedBlank.slides), true);
    assert.ok(WHATS_NEW_AI_PROMPT_TEMPLATE.includes(WHATS_NEW_EMPTY_AI_TEMPLATE));
  });

  it('new What\'s New files contain zero emojis', () => {
    const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const f of [
      '../src/components/WhatsNewModal.tsx',
      '../src/components/Admin/WhatsNewAdminSection.tsx',
      '../api/_lib/whatsNewHandler.ts',
    ]) {
      assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), EMOJI, f);
    }
  });
});

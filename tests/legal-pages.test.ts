/**
 * legal-pages: the full terms / privacy page (public/privacy.html), the /terms link
 * and the "full page" link of the in-app window.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = read('public/privacy.html');
const css = page.slice(page.indexOf('<style>'), page.indexOf('</style>'));

describe('legal-pages: header', () => {
  test('thin emerald header: 56px logo, 22px title, no long badge, no dangling |', () => {
    assert.match(css, /\.header \{\s*background: var\(--primary\);/);
    assert.match(css, /--primary: #064e3b;/);
    assert.match(css, /\.logo-img \{\s*width: 56px;\s*height: 56px;/);
    assert.match(css, /\.header h1 \{\s*font-size: 22px;/);
    assert.match(page, /<h1>تطبيق متين للقرآن الكريم<\/h1>/);
    assert.ok(!page.includes('class="badge"'));
    assert.ok(!page.includes('معتمد لجميع الأعمار'));
    const header = page.slice(page.indexOf('<header'), page.indexOf('</header>'));
    assert.ok(!header.includes('|'));
    const footer = page.slice(page.indexOf('<footer'), page.indexOf('</footer>'));
    assert.ok(!/[|]\s*Mateen/.test(footer));
  });

  test('cream page, white cards', () => {
    assert.match(css, /--bg: #f7f3e8;/);
    assert.match(css, /--card-bg: #ffffff;/);
  });
});

describe('legal-pages: tabs', () => {
  test('the bar is not pulled under the header and nothing scrolls sideways', () => {
    assert.doesNotMatch(css, /margin: -\d+px auto/);
    assert.doesNotMatch(css, /overflow-x: auto/);
    assert.match(css, /grid-template-columns: repeat\(4, 1fr\)/);
    assert.match(css, /@media \(max-width: 640px\) \{\s*\.nav-tabs \{\s*grid-template-columns: repeat\(2, 1fr\);/);
  });

  test('tab roles, aria-selected, panels', () => {
    assert.match(page, /<div class="nav-tabs" role="tablist"/);
    assert.equal((page.match(/role="tab" /g) ?? []).length, 4);
    assert.equal((page.match(/role="tabpanel"/g) ?? []).length, 4);
    assert.equal((page.match(/aria-selected="true"/g) ?? []).length, 1);
    assert.match(page, /btn\.setAttribute\('aria-selected', on \? 'true' : 'false'\)/);
    assert.match(page, /e\.key === 'ArrowLeft'/);
  });

  test('opens on the tab of the link (#terms or /terms)', () => {
    assert.match(page, /if \(hash === '#terms' \|\| path === '\/terms'\) return 'ar-terms';/);
    assert.match(page, /window\.addEventListener\('hashchange'/);
  });
});

describe('legal-pages: contact', () => {
  test('no card inside a card', () => {
    assert.ok(!page.includes('class="contact-card"'));
    assert.match(page, /<div class="contact-section">/);
  });

  test('no emoji', () => {
    assert.doesNotMatch(page, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });
});

describe('legal-pages: links', () => {
  test('/terms redirects to the terms tab', () => {
    const vercel = JSON.parse(read('vercel.json'));
    assert.deepEqual(vercel.redirects.find((r: { source: string }) => r.source === '/terms'),
      { source: '/terms', destination: '/privacy.html#terms', permanent: false });
    assert.ok(!vercel.rewrites.some((r: { source: string }) => r.source === '/terms'));
    assert.ok(vercel.rewrites.some((r: { source: string; destination: string }) => r.source === '/privacy' && r.destination === '/privacy.html'));
  });

  test('the window opens the full page on the tab it shows', () => {
    const modal = read('src/components/PrivacyModal.tsx');
    assert.match(modal, /href=\{activeTab === 'terms' \? '\/privacy\.html#terms' : '\/privacy\.html#privacy'\}/);
  });
});

describe('legal-pages: boxes', () => {
  test('bold words inside a box text stay inline (only the box heading is a block)', () => {
    assert.match(css, /\.highlight-box > strong:first-child \{\s*color: var\(--primary\);\s*display: block;/);
    assert.doesNotMatch(css, /\.highlight-box strong \{/);
  });
});

/**
 * The edit button of a question in the admin panel brings the form, which is above the list, into view.
 *   node --import tsx --test tests/admin-edit-scroll.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');

test('every edit press scrolls to the form, also a second press on the same question', () => {
  const edit = page.slice(page.indexOf('const startEdit ='), page.indexOf('const openReportedQuestion ='));
  assert.match(edit, /setIsAdding\(true\);\s+setEditPresses\(\(n\) => n \+ 1\);/);
  assert.match(page, /if \(editPresses\) formRef\.current\?\.scrollIntoView\(\{ block: 'start' \}\);\s+\}, \[editPresses\]\);/);
  assert.match(page, /ref=\{formRef\}\s+data-question-form/);
});

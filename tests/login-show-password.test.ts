/**
 * Player login/register form: eye button to show/hide the password (UI only).
 * Run with:
 *   node --import tsx --test tests/login-show-password.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
// The form moved from MainLayout to WelcomeGate (welcome-screen).
const LAYOUT = read('../src/components/auth/WelcomeGate.tsx');

describe('show/hide password in the player login form', () => {
  test('the field switches between password and text', () => {
    assert.match(LAYOUT, /type=\{showLoginPassword \? 'text' : 'password'\}/);
    assert.doesNotMatch(LAYOUT, /type="password"/, 'no fixed password-only field left');
  });

  test('the eye button does not submit the form and has Arabic labels', () => {
    const btn = LAYOUT.slice(LAYOUT.indexOf('setShowLoginPassword((v) => !v)') - 200, LAYOUT.indexOf('<EyeOff'));
    assert.match(btn, /type="button"/);
    assert.match(btn, /'إخفاء كلمة المرور' : 'إظهار كلمة المرور'/);
    assert.match(LAYOUT, /\{showLoginPassword \? <EyeOff [^>]*\/> : <Eye [^>]*\/>\}/);
  });

  test('the button sits on the left (end in RTL) and the text leaves room for it', () => {
    assert.match(LAYOUT, /className="absolute left-2 top-1\/2/);
    assert.match(LAYOUT, /className="w-full pr-5 pl-12 py-3\.5 rounded-2xl bg-slate-50/);
  });

  test('hidden again on submit and when the form opens again', () => {
    // The form's onSubmit handler hides it before sending (login-cleanup).
    assert.match(LAYOUT, /onSubmit=\{onSubmit\}/);
    assert.match(LAYOUT, /const onSubmit = [\s\S]*?setShowLoginPassword\(false\);[\s\S]*?await app\.handlePlayerAuth\(e\);/);
    assert.match(LAYOUT, /useEffect\(\(\) => \{\s*setShowLoginPassword\(false\);[\s\S]*?\}, \[isAuthModalOpen, app\.playerAuthMode\]\)/);
  });

  test('the password is never logged', () => {
    assert.doesNotMatch(LAYOUT, /console\.\w+\([^)]*passwordInput/);
  });
});

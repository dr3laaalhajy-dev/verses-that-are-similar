/**
 * Login / register form cleanup (login-cleanup): texts, the terms check, the busy
 * button, Enter and autocomplete.
 *   node --import tsx --experimental-test-module-mocks --test tests/login-form-cleanup.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const GATE = readFileSync(new URL('../src/components/auth/WelcomeGate.tsx', import.meta.url), 'utf8');
const formStart = GATE.indexOf('<form');
const FORM = GATE.slice(formStart, GATE.indexOf('</form>', formStart));
const ON_SUBMIT = GATE.slice(GATE.indexOf('const onSubmit'), GATE.indexOf('  };', GATE.indexOf('const onSubmit')));

describe('login form: removed texts', () => {
  test('no default password line', () => {
    assert.ok(!GATE.includes('كلمة المرور الافتراضية'));
    assert.ok(!GATE.includes('1234'));
  });
  test('no "starts with @" badge; the @ sign in the field stays', () => {
    assert.ok(!GATE.includes('تبدأ بـ @ تلقائياً'));
    assert.match(FORM, />\s*@\s*</);
  });
});

describe('login form: terms not ticked', () => {
  test('nothing is sent and the message shows under the box', () => {
    assert.match(GATE, /TERMS_REQUIRED_MESSAGE = 'وافق على الشروط وسياسة الخصوصية للمتابعة'/);
    const guard = ON_SUBMIT.indexOf('if (!app.hasAgreedToPrivacy)');
    const send = ON_SUBMIT.indexOf('app.handlePlayerAuth(e)');
    assert.ok(guard > 0 && send > guard, 'checked before sending');
    assert.match(ON_SUBMIT.slice(guard, send), /setTermsError\(true\);\s*return;/);
    assert.match(FORM, /\{termsError && \(\s*<p id="terms-required-error" role="alert"[^>]*>\s*\{TERMS_REQUIRED_MESSAGE\}/);
  });
  test('the box gets a frame while the message shows, and ticking clears it', () => {
    assert.match(FORM, /termsError \? 'border-red-400 bg-red-50' : 'border-transparent'/);
    assert.match(FORM, /aria-invalid=\{termsError\}/);
    assert.match(FORM, /if \(e\.target\.checked\) setTermsError\(false\);/);
  });
  test('the message is cleared when the form opens again or switches mode', () => {
    assert.match(GATE, /setTermsError\(false\);\s*\}, \[isAuthModalOpen, app\.playerAuthMode\]\);/);
  });
});

describe('login form: sending', () => {
  test('the form uses onSubmit (Enter sends it) with a submit button', () => {
    assert.match(FORM, /<form\s+onSubmit=\{onSubmit\}/);
    assert.match(FORM, /type="submit"/);
    assert.match(ON_SUBMIT, /e\.preventDefault\(\);/);
  });
  test('the button is disabled and shows Loader2 while sending', () => {
    assert.match(GATE, /Loader2/);
    // Disabled while sending and while locked after a 429 (login-throttle countdown).
    assert.match(FORM, /disabled=\{isSending \|\| isLoginLocked\}/);
    assert.match(FORM, /\{isLoginLocked && \([\s\S]*?\{loginLockedText\(lockSecondsLeft\)\}/);
    assert.match(FORM, /aria-busy=\{isSending\}/);
    assert.match(FORM, /<Loader2 className="w-5 h-5 animate-spin"/);
  });
  test('a second send before the reply is ignored', () => {
    assert.match(ON_SUBMIT, /if \(sendingRef\.current \|\| isSending\) return;/);
    assert.match(ON_SUBMIT, /sendingRef\.current = true;[\s\S]*finally \{\s*sendingRef\.current = false;/);
  });
});

describe('login form: autocomplete', () => {
  test('name, username, and the password by mode', () => {
    assert.match(FORM, /autoComplete="name"/);
    assert.match(FORM, /autoComplete="username"/);
    assert.match(FORM, /autoComplete=\{isRegisterMode \? 'new-password' : 'current-password'\}/);
  });
});

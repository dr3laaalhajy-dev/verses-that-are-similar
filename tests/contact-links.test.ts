/**
 * "تواصل معنا" links on the welcome screen (welcome-fullscreen).
 *   node --import tsx --experimental-test-module-mocks --test tests/contact-links.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_CONTACT, contactLinks } from '../src/constants/contact.ts';

describe('contactLinks', () => {
  test('empty by default: the button is hidden', () => {
    assert.deepEqual(ADMIN_CONTACT, { whatsapp: '', telegram: '', email: '' });
    assert.deepEqual(contactLinks(), []);
  });

  test('builds WhatsApp, Telegram and email links in that order', () => {
    assert.deepEqual(contactLinks({ whatsapp: '+966 50 000 0000', telegram: '@matin_app', email: 'contact@example.com' }), [
      { id: 'whatsapp', label: 'واتساب', href: 'https://wa.me/966500000000' },
      { id: 'telegram', label: 'تلغرام', href: 'https://t.me/matin_app' },
      { id: 'email', label: 'البريد', href: 'mailto:contact@example.com' },
    ]);
  });

  test('a value with the wrong shape is ignored', () => {
    assert.deepEqual(contactLinks({ whatsapp: '12ab', telegram: 'a b', email: 'not-an-email' }), []);
    assert.deepEqual(contactLinks({ telegram: 'abc' }), [], 'too short for a Telegram username');
    assert.deepEqual(contactLinks({ email: 'x@y.com?bcc=z@w.com' }), [], 'no extra mail fields');
    assert.deepEqual(contactLinks({ whatsapp: 'https://evil.example/966500000000' }), []);
  });
});

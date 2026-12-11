/**
 * "تواصل معنا" on the welcome screen: the founder's contact links.
 * Leave a value empty to hide it; with every value empty the button is hidden.
 *   whatsapp  the number with the country code, digits only (e.g. 9665XXXXXXXX)
 *   telegram  the username without @ (e.g. matin_app)
 *   email     the address (e.g. contact@example.com)
 * A value that does not have this shape is ignored.
 */
export const ADMIN_CONTACT = {
  whatsapp: '',
  telegram: '',
  email: '',
};

export type ContactLinkId = 'whatsapp' | 'telegram' | 'email';

export interface ContactLink {
  id: ContactLinkId;
  label: string;
  href: string;
}

const WHATSAPP_RE = /^\d{8,15}$/;
const TELEGRAM_RE = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/;

/** The configured contact links, in this order: WhatsApp, Telegram, email. */
export function contactLinks(contact: Partial<Record<ContactLinkId, string>> = ADMIN_CONTACT): ContactLink[] {
  const links: ContactLink[] = [];
  const whatsapp = String(contact.whatsapp ?? '').replace(/[\s+-]/g, '');
  if (WHATSAPP_RE.test(whatsapp)) links.push({ id: 'whatsapp', label: 'واتساب', href: `https://wa.me/${whatsapp}` });
  const telegram = String(contact.telegram ?? '').trim().replace(/^@/, '');
  if (TELEGRAM_RE.test(telegram)) links.push({ id: 'telegram', label: 'تلغرام', href: `https://t.me/${telegram}` });
  const email = String(contact.email ?? '').trim();
  if (EMAIL_RE.test(email)) links.push({ id: 'email', label: 'البريد', href: `mailto:${email}` });
  return links;
}

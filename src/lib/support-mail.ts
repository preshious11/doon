// Contact us: a mail to the address kept in app_flags (support_email), with the app version and an anonymous id for this install.
// The id is random, made on the phone, and has nothing to do with the account, so no personal data goes into the message.
export const SUPPORT_FLAG = 'support_email';

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

/** The address from the flag, or null when it is missing or not an email address (then the row is hidden). */
export function supportEmail(flags: readonly { key: string; value: string }[]): string | null {
  const value = flags.find((flag) => flag.key === SUPPORT_FLAG)?.value?.trim();
  return value && EMAIL.test(value) ? value : null;
}

/** A random id for this install: sixteen hex characters. */
export function newInstanceId(random: () => number = Math.random): string {
  let id = '';
  for (let i = 0; i < 16; i += 1) id += Math.floor(random() * 16).toString(16);
  return id;
}

export function supportMailUrl(email: string, details: { version: string; instanceId: string; subject: string; intro: string }): string {
  const body = `${details.intro}\n\nApp version: ${details.version}\nApp instance: ${details.instanceId}\n`;
  return `mailto:${email}?subject=${encodeURIComponent(details.subject)}&body=${encodeURIComponent(body)}`;
}

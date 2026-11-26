const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function maskEmail(value: string): string {
  const [name, domain] = value.trim().split('@');
  if (!name || !domain) return value;
  if (name.length <= 6) return `${name[0]}******@${domain}`;
  return `${name.slice(0, 3)}******${name.slice(-3)}@${domain}`;
}

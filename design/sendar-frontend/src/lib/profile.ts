export function profileInitials(name = '', email = ''): string {
  const normalized = String(name || '').trim().replace(/\s+/g, ' ');
  const source = normalized || String(email || '').split('@')[0].replace(/[._+-]+/g, ' ');
  const words = source.split(/[\s-]+/).filter(Boolean);
  const initials = words.slice(0, 2).map(word => Array.from(word)[0] || '').join('');
  return initials.toLocaleUpperCase() || 'S';
}

const token = /\{\{\s*(name|store|email)\s*\}\}|(?<!\{)\{\s*(name|store|email)\s*\}(?!\})/gi;

export function personalizationFields(text) {
  return [...new Set([...String(text ?? '').matchAll(token)].map(match => (match[1] || match[2]).toLowerCase()))];
}

export function personalizeMail(text, contact) {
  return String(text ?? '').replace(token, (_, legacy, field) => contact[(legacy || field).toLowerCase()] || '');
}


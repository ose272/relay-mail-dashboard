export class AccountAuthError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function submitAccountAuth(path: '/api/auth/signin' | '/api/auth/signup' | '/api/auth/forgot-password' | '/api/auth/reset-password' | '/api/auth/resend-verification' | '/api/auth/verify-email', body: Record<string, string>) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AccountAuthError(typeof result?.error === 'string' ? result.error : 'Account request failed. Try again.', result?.code);
  }
  return result;
}

export function signInToWorkspace(email: string, password: string) {
  return submitAccountAuth('/api/auth/signin', { email, password });
}

export function createWorkspaceAccount(name: string, email: string, password: string) {
  return submitAccountAuth('/api/auth/signup', { name, email, password });
}

export function verifyEmail(token: string) {
  return submitAccountAuth('/api/auth/verify-email', {token});
}

export function resendVerification(email: string) {
  return submitAccountAuth('/api/auth/resend-verification', {email});
}

export function requestPasswordReset(email: string) {
  return submitAccountAuth('/api/auth/forgot-password', {email});
}

export function completePasswordReset(token: string, password: string) {
  return submitAccountAuth('/api/auth/reset-password', {token, password});
}


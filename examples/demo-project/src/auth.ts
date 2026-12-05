export interface TokenResult {
  valid: boolean;
  userId?: string;
}

export function verifySessionToken(token: string): TokenResult {
  if (!token.startsWith("sess_")) {
    return { valid: false };
  }
  return { valid: true, userId: token.slice(5) };
}

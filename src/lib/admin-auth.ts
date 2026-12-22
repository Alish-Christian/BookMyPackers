import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

const cookieName = 'prowider_admin';
const ttlSeconds = 8 * 60 * 60;
function signature(value: string) { const secret = process.env.SESSION_SECRET; if (!secret) throw new Error('SESSION_SECRET is not configured'); return createHmac('sha256', secret).update(value).digest('hex'); }
export function validAdminPassword(password: string) { return Boolean(process.env.ADMIN_PASSWORD) && password === process.env.ADMIN_PASSWORD; }
export async function setAdminSession() { const expires = Math.floor(Date.now() / 1000) + ttlSeconds; const value = `${expires}.${signature(String(expires))}`; (await cookies()).set(cookieName, value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: ttlSeconds }); }
export async function hasAdminSession() {
  const value = (await cookies()).get(cookieName)?.value; if (!value) return false;
  const [expiresText, supplied, extra] = value.split('.'); if (!expiresText || !supplied || extra) return false;
  const expires = Number(expiresText); if (!Number.isInteger(expires) || expires < Math.floor(Date.now() / 1000)) return false;
  const expected = signature(expiresText); const a = Buffer.from(supplied, 'hex'); const b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function clearAdminSession() { (await cookies()).delete(cookieName); }

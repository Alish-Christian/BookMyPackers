import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setAdminSession, validAdminPassword } from '@/lib/admin-auth';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  const body = z.object({ password: z.string().min(1) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: 'Password is required.' }, { status: 400 });
  if (!process.env.ADMIN_PASSWORD || !process.env.SESSION_SECRET) {
    console.error('Test-tools login failed: ADMIN_PASSWORD or SESSION_SECRET is not configured');
    return NextResponse.json({ error: 'Admin login is not configured.' }, { status: 503 });
  }
  if (!validAdminPassword(body.data.password)) return NextResponse.json({ error: 'Invalid password.' }, { status: 401 });
  try {
    await setAdminSession();
    return NextResponse.json({ authenticated: true });
  } catch (error) {
    console.error('Test-tools session creation failed', error);
    return NextResponse.json({ error: 'Unable to start admin session.' }, { status: 500 });
  }
}

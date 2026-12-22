import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setAdminSession, validAdminPassword } from '@/lib/admin-auth';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  const body = z.object({ password: z.string().min(1) }).safeParse(await request.json().catch(() => null));
  if (!body.success || !validAdminPassword(body.data.password)) return NextResponse.json({ error: 'Invalid password.' }, { status: 401 });
  await setAdminSession(); return NextResponse.json({ authenticated: true });
}

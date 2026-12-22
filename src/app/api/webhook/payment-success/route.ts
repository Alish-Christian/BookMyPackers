import { NextResponse } from 'next/server';
import { processPaymentWebhook } from '@/services/payments';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const raw = await request.text();
  const supplied = request.headers.get('x-signature') ?? '';
  const result = await processPaymentWebhook(raw, supplied);
  return NextResponse.json(result.body, { status: result.status });
}

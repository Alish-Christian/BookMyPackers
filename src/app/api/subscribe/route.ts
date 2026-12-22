import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/mongodb';
import { Payment, Provider } from '@/models';

export const runtime = 'nodejs';
const schema = z.object({ providerId: z.string().regex(/^[a-f\d]{24}$/i) });
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'A valid providerId is required.' }, { status: 400 });
  await connectToDatabase();
  const provider = await Provider.findById(parsed.data.providerId);
  if (!provider) return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
  const payment = await Payment.create({ providerId: new mongoose.Types.ObjectId(parsed.data.providerId), status: 'pending', amount: 1 });
  return NextResponse.json({ paymentId: payment._id, status: payment.status, amount: payment.amount }, { status: 201 });
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/mongodb';
import { Lead } from '@/models';
import { allocateLead } from '@/services/allocation';
import { sendLeadNotifications } from '@/services/notifications';

export const runtime = 'nodejs';
const schema = z.object({ name: z.string().trim().min(1).max(120), mobile: z.string().transform((value) => value.replace(/\D/g, '')).refine((value) => /^\d{10}$/.test(value), 'Enter a valid 10-digit mobile number.'), city: z.string().trim().min(1).max(100), serviceCode: z.coerce.number().int().min(1).max(3), description: z.string().trim().min(1).max(2000) });

export async function POST(request: Request) {
  let input;
  try { input = schema.parse(await request.json()); }
  catch (error) { return NextResponse.json({ error: error instanceof z.ZodError ? error.issues[0]?.message : 'Invalid JSON request.' }, { status: 400 }); }
  try {
    await connectToDatabase();
    const lead = await Lead.create({ ...input, status: 'pending' });
    const allocation = await allocateLead(lead._id);
    if (allocation.status === 'allocated') await sendLeadNotifications(String(lead._id));
    return NextResponse.json({ leadId: lead._id, status: allocation.status, reason: allocation.reason, providerCodes: allocation.providerCodes }, { status: 201 });
  } catch (error: unknown) {
    if ((error as { code?: number })?.code === 11000) return NextResponse.json({ error: 'An enquiry for this mobile number and service already exists.' }, { status: 409 });
    console.error('Lead submission failed', error);
    return NextResponse.json({ error: 'Unable to save the enquiry. Please try again.' }, { status: 500 });
  }
}

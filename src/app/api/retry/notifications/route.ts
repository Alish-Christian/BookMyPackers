import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import { Notification } from '@/models';
import { sendNotification } from '@/services/notifications';
export const runtime = 'nodejs';
export async function POST() {
  await connectToDatabase();
  const stale = new Date(Date.now() - 60_000);
  const items = await Notification.find({ $or: [{ status: 'failed' }, { status: 'pending' }, { status: 'sending', updatedAt: { $lt: stale } }] }).select('_id').limit(100).lean();
  const results = await Promise.all(items.map((item) => sendNotification(String(item._id))));
  return NextResponse.json({ attempted: items.length, sent: results.filter(Boolean).length, failed: results.filter((sent) => !sent).length });
}

import { connectToDatabase } from '@/lib/mongodb';
import { Lead, Notification, Setting } from '@/models';

export async function sendNotification(notificationId: string) {
  await connectToDatabase();
  const stale = new Date(Date.now() - 60_000);
  const item = await Notification.findOneAndUpdate({ _id: notificationId, $or: [{ status: 'pending' }, { status: 'failed' }, { status: 'sending', updatedAt: { $lt: stale } }] }, { $set: { status: 'sending', lastError: null }, $inc: { attempts: 1 } }, { new: true });
  if (!item) return false;
  try {
    const setting = await Setting.findOne({ key: 'global' });
    if (setting?.simulateEmailFailure) throw new Error('Simulated email delivery failure');
    const lead = await Lead.findById(item.leadId);
    if (!lead) throw new Error('Lead not found');
    await Notification.updateOne({ _id: item._id, status: 'sending' }, { $set: { status: 'sent' }, $unset: { lastError: 1 } });
    return true;
  } catch (error) {
    await Notification.updateOne({ _id: item._id, status: 'sending' }, { $set: { status: 'failed', lastError: error instanceof Error ? error.message : 'Delivery failed' } });
    return false;
  }
}

export async function sendLeadNotifications(leadId: string) {
  await connectToDatabase();
  const pending = await Notification.find({ leadId, status: 'pending' }).select('_id').lean();
  return Promise.all(pending.map((item) => sendNotification(String(item._id))));
}

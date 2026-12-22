import { randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasAdminSession } from '@/lib/admin-auth';
import { connectToDatabase } from '@/lib/mongodb';
import {
  AllocationLock,
  Lead,
  LeadAssignment,
  Notification,
  Payment,
  PaymentEvent,
  Provider,
  RotationState,
  Setting,
  WebhookRejection,
} from '@/models';
import { allocateLead } from '@/services/allocation';
import { sendLeadNotifications, sendNotification } from '@/services/notifications';
import { dispatchSignedWebhook } from '@/services/payments';

export const runtime = 'nodejs';

const schema = z.object({
  action: z.enum([
    'lead',
    'bulk10',
    'bulk20',
    'payment-success',
    'payment-failed',
    'duplicate-webhook',
    'invalid-signature',
    'quotas',
    'pending',
    'retry-allocations',
    'retry-notifications',
    'email-failure',
    'toggle-provider',
    'reset',
  ]),
  providerCode: z.number().int().min(1).max(8).optional(),
  enabled: z.boolean().optional(),
  confirm: z.literal(true).optional(),
});

async function resolveProvider(providerCode?: number) {
  const provider = await Provider.findOne({ code: providerCode ?? 1 });
  if (!provider) throw new Error('Provider not found.');
  return provider;
}

async function latestPendingPayment(providerId: unknown) {
  return Payment.findOne({ providerId, status: 'pending' }).sort({ createdAt: -1 });
}

export async function POST(request: Request) {
  if (!(await hasAdminSession())) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });

  try {
    await connectToDatabase();
    const input = body.data;

    if (input.action === 'lead' || input.action === 'bulk10' || input.action === 'bulk20') {
      const count = input.action === 'lead' ? 1 : input.action === 'bulk10' ? 10 : 20;
      const jobs = Array.from({ length: count }, async () => {
        const mobile = String(1000000000 + randomInt(9000000000));
        try {
          const lead = await Lead.create({
            name: 'Test Customer',
            mobile,
            city: 'Test City',
            serviceCode: 1,
            description: 'Generated from protected test tools.',
            status: 'pending',
          });
          const result = await allocateLead(lead._id);
          if (result.status === 'allocated') await sendLeadNotifications(String(lead._id));
          return result.status;
        } catch (error) {
          if ((error as { code?: number }).code === 11000) return 'duplicate';
          throw error;
        }
      });
      const results = await Promise.all(jobs);
      return NextResponse.json({
        created: results.length,
        allocated: results.filter((item) => item === 'allocated').length,
        pending: results.filter((item) => item === 'pending').length,
        duplicate: results.filter((item) => item === 'duplicate').length,
        errors: 0,
      });
    }

    if (input.action === 'payment-success' || input.action === 'payment-failed') {
      const provider = await resolveProvider(input.providerCode);
      const payment = await latestPendingPayment(provider._id);
      if (!payment) {
        return NextResponse.json(
          {
            error: `No pending payment for Provider ${provider.code}. Click Subscribe on the dashboard first.`,
          },
          { status: 400 },
        );
      }
      const status = input.action === 'payment-failed' ? 'failed' : 'success';
      const eventId = `test-${Date.now()}-${randomInt(1_000_000)}`;
      const webhook = await dispatchSignedWebhook({ paymentId: String(payment._id), status, eventId });
      const refreshed = (await Provider.findById(provider._id)
        .select('code subscriptionStatus monthlyQuota usedInCycle')
        .lean()) as { code: number; subscriptionStatus: string; monthlyQuota: number; usedInCycle: number } | null;
      return NextResponse.json({
        webhook,
        paymentId: payment._id,
        provider: refreshed,
        remainingQuota: refreshed ? Math.max(0, refreshed.monthlyQuota - refreshed.usedInCycle) : null,
      });
    }

    if (input.action === 'duplicate-webhook') {
      const provider = await resolveProvider(input.providerCode);
      const payment = await Payment.findOne({ providerId: provider._id, status: 'success' }).sort({ createdAt: -1 });
      if (!payment) {
        return NextResponse.json(
          { error: `No successful payment found for Provider ${provider.code}. Complete a successful payment first.` },
          { status: 400 },
        );
      }
      const previous = await PaymentEvent.findOne({ paymentId: payment._id }).sort({ receivedAt: -1 });
      if (!previous) {
        return NextResponse.json({ error: 'No previous payment event to replay.' }, { status: 400 });
      }
      type QuotaSnapshot = { usedInCycle: number; monthlyQuota: number; subscriptionStatus: string };
      const before = (await Provider.findById(provider._id)
        .select('usedInCycle monthlyQuota subscriptionStatus')
        .lean()) as QuotaSnapshot | null;
      const webhook = await dispatchSignedWebhook({
        paymentId: String(payment._id),
        status: 'success',
        eventId: previous.eventId,
      });
      const after = (await Provider.findById(provider._id)
        .select('usedInCycle monthlyQuota subscriptionStatus')
        .lean()) as QuotaSnapshot | null;
      return NextResponse.json({
        webhook,
        message: 'Replayed the previous successful eventId through the real webhook path.',
        quotaBefore: before,
        quotaAfter: after,
        quotaUnchanged: before?.usedInCycle === after?.usedInCycle,
      });
    }

    if (input.action === 'invalid-signature') {
      const provider = await resolveProvider(input.providerCode);
      const payment = await Payment.create({ providerId: provider._id, status: 'pending', amount: 1 });
      const webhook = await dispatchSignedWebhook({
        paymentId: String(payment._id),
        status: 'success',
        eventId: `invalid-${Date.now()}-${randomInt(1_000_000)}`,
        validSignature: false,
      });
      return NextResponse.json({ webhook });
    }

    if (input.action === 'quotas') {
      return NextResponse.json({
        providers: await Provider.find()
          .sort({ code: 1 })
          .select('code name active monthlyQuota usedInCycle cycleMonth subscriptionStatus')
          .lean(),
      });
    }

    if (input.action === 'pending') {
      return NextResponse.json({
        leads: await Lead.find({ status: 'pending' })
          .sort({ createdAt: 1 })
          .select('name mobile serviceCode pendingReason createdAt')
          .lean(),
      });
    }

    if (input.action === 'retry-allocations') {
      const leads = await Lead.find({ status: 'pending' }).sort({ createdAt: 1 }).limit(100).select('_id').lean();
      const results = await Promise.all(
        leads.map(async ({ _id }) => {
          const result = await allocateLead(String(_id));
          if (result.status === 'allocated') await sendLeadNotifications(String(_id));
          return result.status;
        }),
      );
      return NextResponse.json({
        attempted: results.length,
        allocated: results.filter((item) => item === 'allocated').length,
        pending: results.filter((item) => item === 'pending').length,
      });
    }

    if (input.action === 'retry-notifications') {
      const stale = new Date(Date.now() - 60_000);
      const items = await Notification.find({
        $or: [{ status: 'failed' }, { status: 'pending' }, { status: 'sending', updatedAt: { $lt: stale } }],
      })
        .select('_id')
        .limit(100)
        .lean();
      const sent = await Promise.all(items.map((item) => sendNotification(String(item._id))));
      return NextResponse.json({
        attempted: items.length,
        sent: sent.filter(Boolean).length,
        failed: sent.filter((item) => !item).length,
      });
    }

    if (input.action === 'email-failure') {
      const setting = await Setting.findOneAndUpdate(
        { key: 'global' },
        { $set: { simulateEmailFailure: input.enabled ?? false } },
        { upsert: true, new: true },
      );
      return NextResponse.json({ simulateEmailFailure: setting.simulateEmailFailure });
    }

    if (input.action === 'toggle-provider') {
      if (!input.providerCode) return NextResponse.json({ error: 'providerCode required.' }, { status: 400 });
      const provider = await Provider.findOneAndUpdate(
        { code: input.providerCode },
        { $set: { active: input.enabled ?? false } },
        { new: true },
      );
      return provider
        ? NextResponse.json({ code: provider.code, active: provider.active })
        : NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    }

    if (input.action === 'reset') {
      if (input.confirm !== true) return NextResponse.json({ error: 'Confirmation required.' }, { status: 400 });
      await Promise.all([
        Lead.deleteMany({}),
        LeadAssignment.deleteMany({}),
        Notification.deleteMany({}),
        Payment.deleteMany({}),
        PaymentEvent.deleteMany({}),
        WebhookRejection.deleteMany({}),
        Provider.updateMany({}, { $set: { usedInCycle: 0, monthlyQuota: 10, subscriptionStatus: 'inactive' } }),
        RotationState.updateMany({}, { $set: { cursor: 0 } }),
        AllocationLock.updateOne({ key: 'allocation' }, { $set: { version: 0 } }),
        Setting.updateOne({ key: 'global' }, { $set: { simulateEmailFailure: false } }, { upsert: true }),
      ]);
      return NextResponse.json({
        reset: true,
        deletedCollections: ['leads', 'assignments', 'notifications', 'payments', 'payment events', 'webhook rejections'],
        quotasAndCursorsReset: true,
      });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error) {
    console.error('Test tool action failed', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Action failed.' }, { status: 500 });
  }
}

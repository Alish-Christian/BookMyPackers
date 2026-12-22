import { createHmac, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/mongodb';
import { Payment, PaymentEvent, Provider, WebhookRejection } from '@/models';

const schema = z.object({
  eventId: z.string().min(1).max(200),
  paymentId: z.string().regex(/^[a-f\d]{24}$/i),
  status: z.enum(['success', 'failed']),
  timestamp: z.number().int().positive(),
});

function signatureMatches(raw: string, supplied: string, secret: string) {
  const expected = createHmac('sha256', secret).update(raw).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(supplied.replace(/^sha256=/, ''), 'hex');
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function cycleMonth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
}

export function signWebhookBody(raw: string) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) throw new Error('WEBHOOK_SECRET is not configured');
  return createHmac('sha256', secret).update(raw).digest('hex');
}

export async function processPaymentWebhook(raw: string, suppliedSignature: string) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || !signatureMatches(raw, suppliedSignature, secret)) {
    await connectToDatabase();
    await WebhookRejection.create({ reason: 'Invalid signature', receivedAt: new Date() });
    return { status: 401 as const, body: { error: 'Invalid signature.' } };
  }

  let payload: z.infer<typeof schema>;
  try {
    payload = schema.parse(JSON.parse(raw));
  } catch {
    await connectToDatabase();
    await WebhookRejection.create({ reason: 'Invalid payload', receivedAt: new Date() });
    return { status: 400 as const, body: { error: 'Invalid webhook payload.' } };
  }

  if (Math.abs(Date.now() - payload.timestamp) > 5 * 60 * 1000) {
    await connectToDatabase();
    await WebhookRejection.create({ reason: 'Timestamp outside allowed window', receivedAt: new Date() });
    return { status: 401 as const, body: { error: 'Webhook timestamp expired.' } };
  }

  await connectToDatabase();
  const session = await mongoose.startSession();
  let duplicate = false;
  try {
    await session.withTransaction(async () => {
      if (await PaymentEvent.exists({ eventId: payload.eventId }).session(session)) {
        duplicate = true;
        return;
      }
      const payment = await Payment.findById(payload.paymentId).session(session);
      if (!payment) throw new Error('Payment not found');
      const outcome = payment.status === 'pending' ? payload.status : `ignored:${payment.status}`;
      await PaymentEvent.create(
        [{ eventId: payload.eventId, paymentId: payment._id, type: 'payment.status', outcome, payload, receivedAt: new Date() }],
        { session },
      );
      if (payment.status === 'pending') {
        payment.status = payload.status;
        await payment.save({ session });
        if (payload.status === 'success') {
          await Provider.updateOne(
            { _id: payment.providerId },
            { $set: { subscriptionStatus: 'active', monthlyQuota: 10, usedInCycle: 0, cycleMonth: cycleMonth() } },
            { session },
          );
        }
      }
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) duplicate = true;
    else {
      console.error('Payment webhook failed', error);
      return { status: 500 as const, body: { error: 'Unable to process payment event.' } };
    }
  } finally {
    await session.endSession();
  }

  return { status: 200 as const, body: { message: duplicate ? 'already processed' : 'processed' } };
}

export async function dispatchSignedWebhook(input: {
  paymentId: string;
  status: 'success' | 'failed';
  eventId: string;
  validSignature?: boolean;
  timestamp?: number;
}) {
  const payload = {
    eventId: input.eventId,
    paymentId: input.paymentId,
    status: input.status,
    timestamp: input.timestamp ?? Date.now(),
  };
  const raw = JSON.stringify(payload);
  const signature = input.validSignature === false ? '00'.repeat(32) : signWebhookBody(raw);
  return processPaymentWebhook(raw, signature);
}

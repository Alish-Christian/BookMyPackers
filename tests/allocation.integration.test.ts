import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

let replica: MongoMemoryReplSet;
let uri: string;

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  uri = replica.getUri('prowider_test');
  process.env.MONGODB_URI = uri;
  process.env.WEBHOOK_SECRET = 'test-webhook-secret';
  const { connectToDatabase } = await import('../src/lib/mongodb');
  await connectToDatabase();
  const { Service, Provider, RotationState, AllocationLock } = await import('../src/models');
  await Promise.all([Service, Provider, RotationState, AllocationLock].map((model) => model.createCollection().catch(() => undefined)));
  await Promise.all([Service, Provider, RotationState, AllocationLock].map((model) => model.createIndexes()));
  await Service.create([
    { code: 1, name: 'Service 1', mandatoryProviderCodes: [1], poolProviderCodes: [2, 3, 4] },
    { code: 2, name: 'Service 2', mandatoryProviderCodes: [5], poolProviderCodes: [6, 7, 8] },
    { code: 3, name: 'Service 3', mandatoryProviderCodes: [1, 4], poolProviderCodes: [2, 3, 5, 6, 7, 8] },
  ]);
  const cycleMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
  await Provider.create(Array.from({ length: 8 }, (_, i) => ({ code: i + 1, name: `Provider ${i + 1}`, serviceCodes: i < 4 ? [1, 3] : [2, 3], active: true, monthlyQuota: 10, usedInCycle: 0, cycleMonth })));
  await RotationState.create([1, 2, 3].map((serviceCode) => ({ serviceCode, cursor: 0 })));
  await AllocationLock.create({ key: 'allocation', version: 0 });
}, 120_000);

beforeEach(async () => {
  const { Lead, LeadAssignment, Notification, Payment, PaymentEvent, WebhookRejection } = await import('../src/models');
  await Promise.all([Lead, LeadAssignment, Notification, Payment, PaymentEvent, WebhookRejection].map((model) => model.deleteMany({})));
  const { Provider, RotationState, AllocationLock } = await import('../src/models');
  await Provider.updateMany({}, { $set: { active: true, monthlyQuota: 10, usedInCycle: 0, subscriptionStatus: 'inactive' } });
  await RotationState.updateMany({}, { $set: { cursor: 0 } });
  await AllocationLock.updateOne({ key: 'allocation' }, { $set: { version: 0 } });
});

afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); });

describe('allocation against a MongoDB replica set', () => {
  it('enforces duplicate mobile/service uniqueness and permits another service', async () => {
    const { Lead } = await import('../src/models');
    await Lead.create({ name: 'A', mobile: '9999999999', city: 'Pune', serviceCode: 1, description: 'Move' });
    await expect(Lead.create({ name: 'B', mobile: '9999999999', city: 'Pune', serviceCode: 1, description: 'Move' })).rejects.toMatchObject({ code: 11000 });
    await expect(Lead.create({ name: 'B', mobile: '9999999999', city: 'Pune', serviceCode: 2, description: 'Move' })).resolves.toBeTruthy();
  });

  it('allocates mandatory providers plus two distinct rotation providers', async () => {
    const { Lead, LeadAssignment, Provider } = await import('../src/models');
    const { allocateLead } = await import('../src/services/allocation');
    const lead = await Lead.create({ name: 'A', mobile: '9999999999', city: 'Pune', serviceCode: 1, description: 'Move' });
    expect((await allocateLead(lead._id)).status).toBe('allocated');
    const assigned = await LeadAssignment.find({ leadId: lead._id }).populate('providerId');
    expect(assigned).toHaveLength(3);
    const codes = assigned.map((item) => (item.providerId as unknown as { code: number }).code);
    expect(codes).toContain(1); expect(new Set(codes).size).toBe(3); expect(codes.every((code) => [1, 2, 3, 4].includes(code))).toBe(true);
    expect(await Provider.findOne({ code: 1 }).then((item) => item?.usedInCycle)).toBe(1);
  });

  it('keeps leads pending without partial assignments when mandatory provider is inactive', async () => {
    const { Lead, LeadAssignment, Provider } = await import('../src/models');
    const { allocateLead } = await import('../src/services/allocation');
    await Provider.updateOne({ code: 1 }, { $set: { active: false } });
    const lead = await Lead.create({ name: 'A', mobile: '9999999999', city: 'Pune', serviceCode: 1, description: 'Move' });
    expect((await allocateLead(lead._id)).status).toBe('pending');
    expect(await LeadAssignment.countDocuments({ leadId: lead._id })).toBe(0);
    expect((await Lead.findById(lead._id))?.pendingReason).toMatch(/Mandatory Provider 1/);
  });

  it('does not exceed quota under simultaneous allocation', async () => {
    const { Lead, LeadAssignment, Provider } = await import('../src/models');
    const { allocateLead } = await import('../src/services/allocation');
    const leads = await Lead.insertMany(Array.from({ length: 20 }, (_, i) => ({ name: `A${i}`, mobile: String(1000000000 + i), city: 'Pune', serviceCode: 1, description: 'Move' })));
    await Promise.all(leads.map((lead) => allocateLead(lead._id)));
    const providers = await Provider.find({ code: { $in: [1, 2, 3, 4] } });
    expect(providers.every((provider) => provider.usedInCycle <= 10)).toBe(true);
    const allocated = await Lead.find({ status: 'allocated' });
    for (const lead of allocated) expect(await LeadAssignment.countDocuments({ leadId: lead._id })).toBe(3);
    const pending = await Lead.find({ status: 'pending' });
    for (const lead of pending) expect(await LeadAssignment.countDocuments({ leadId: lead._id })).toBe(0);
  });
});

import { connectToDatabase } from '../src/lib/mongodb';
import { AllocationLock, Lead, LeadAssignment, Notification, Payment, PaymentEvent, Provider, RotationState, Service, Setting, WebhookRejection } from '../src/models';

async function seed() {
  await connectToDatabase();
  await Promise.all([Service, Provider, Lead, LeadAssignment, RotationState, AllocationLock, Notification, Payment, PaymentEvent, WebhookRejection, Setting].map((model) => model.createCollection().catch((error: { code?: number }) => { if (error.code !== 48) throw error; })));
  await Promise.all([Service, Provider, Lead, LeadAssignment, RotationState, AllocationLock, Notification, Payment, PaymentEvent, WebhookRejection, Setting].map((model) => model.createIndexes()));

  const services = [
    { code: 1, name: 'Service 1', mandatoryProviderCodes: [1], poolProviderCodes: [2, 3, 4] },
    { code: 2, name: 'Service 2', mandatoryProviderCodes: [5], poolProviderCodes: [6, 7, 8] },
    { code: 3, name: 'Service 3', mandatoryProviderCodes: [1, 4], poolProviderCodes: [2, 3, 5, 6, 7, 8] },
  ];
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
  await Promise.all(services.map((service) => Service.updateOne({ code: service.code }, { $setOnInsert: service }, { upsert: true })));
  await Promise.all(Array.from({ length: 8 }, (_, index) => {
    const code = index + 1;
    const serviceCodes = code <= 4 ? [1, 3] : [2, 3];
    return Provider.updateOne({ code }, { $setOnInsert: { code, name: `Provider ${code}`, serviceCodes, active: true, monthlyQuota: 10, usedInCycle: 0, cycleMonth: month, subscriptionStatus: 'inactive' } }, { upsert: true });
  }));
  await Promise.all(services.map(({ code }) => RotationState.updateOne({ serviceCode: code }, { $setOnInsert: { serviceCode: code, cursor: 0 } }, { upsert: true })));
  await AllocationLock.updateOne({ key: 'allocation' }, { $setOnInsert: { key: 'allocation', version: 0 } }, { upsert: true });
  await Setting.updateOne({ key: 'global' }, { $setOnInsert: { key: 'global', simulateEmailFailure: false } }, { upsert: true });
  console.log('Seed complete: services, providers, indexes and rotation states are ready.');
}

seed().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });

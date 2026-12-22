import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/mongodb';
import { AllocationLock, Lead, LeadAssignment, Notification, Provider, RotationState, Service } from '@/models';

function currentCycle() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
}

export async function allocateLead(leadId: mongoose.Types.ObjectId | string) {
  await connectToDatabase();
  let result: { status: 'allocated' | 'pending' | 'already-allocated'; reason?: string; providerCodes?: number[] } = {
    status: 'pending',
    reason: 'Allocation did not complete; retry is available.',
  };
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await AllocationLock.updateOne({ key: 'allocation' }, { $inc: { version: 1 } }, { session });
      const lead = await Lead.findById(leadId).session(session);
      if (!lead) throw new Error('Lead not found');
      if (lead.status === 'allocated') {
        result = { status: 'already-allocated' };
        return;
      }
      const service = await Service.findOne({ code: lead.serviceCode }).session(session);
      if (!service) throw new Error(`Service ${lead.serviceCode} is not configured`);
      const cycleMonth = currentCycle();
      const providers = await Provider.find({ code: { $in: [...service.mandatoryProviderCodes, ...service.poolProviderCodes] } }).session(session);
      for (const provider of providers) {
        if (provider.cycleMonth !== cycleMonth) {
          provider.cycleMonth = cycleMonth;
          provider.usedInCycle = 0;
          await provider.save({ session });
        }
      }
      const byCode = new Map(providers.map((provider) => [provider.code, provider]));
      const mandatory = service.mandatoryProviderCodes.map((code: number) => byCode.get(code));
      const unavailableIndex = mandatory.findIndex(
        (provider: (typeof providers)[number] | undefined) =>
          !provider || !provider.active || provider.usedInCycle >= provider.monthlyQuota,
      );
      if (unavailableIndex >= 0) {
        const code = mandatory[unavailableIndex]?.code ?? service.mandatoryProviderCodes[unavailableIndex];
        const reason = `Mandatory Provider ${code} is inactive or has reached its monthly quota.`;
        await Lead.updateOne({ _id: lead._id }, { $set: { status: 'pending', pendingReason: reason } }, { session });
        result = { status: 'pending', reason };
        return;
      }
      const rotation = await RotationState.findOne({ serviceCode: lead.serviceCode }).session(session);
      if (!rotation) throw new Error(`Rotation state for service ${lead.serviceCode} is missing`);
      const poolCodes: number[] = service.poolProviderCodes;
      const needed = 3 - service.mandatoryProviderCodes.length;
      const chosen: number[] = [];
      let lastPickedIndex = rotation.cursor;
      for (let offset = 0; offset < poolCodes.length && chosen.length < needed; offset++) {
        const index = (rotation.cursor + offset) % poolCodes.length;
        const provider = byCode.get(poolCodes[index]);
        if (provider?.active && provider.usedInCycle < provider.monthlyQuota) {
          chosen.push(poolCodes[index]);
          lastPickedIndex = index;
        }
      }
      if (chosen.length !== needed) {
        const reason = 'The eligible rotation pool cannot fill all remaining provider places.';
        await Lead.updateOne({ _id: lead._id }, { $set: { status: 'pending', pendingReason: reason } }, { session });
        result = { status: 'pending', reason };
        return;
      }
      const selectedCodes = [...service.mandatoryProviderCodes, ...chosen];
      const selected = selectedCodes.map((code) => byCode.get(code)!);
      for (const provider of selected) {
        const update = await Provider.updateOne(
          { _id: provider._id, active: true, usedInCycle: { $lt: provider.monthlyQuota }, cycleMonth },
          { $inc: { usedInCycle: 1 } },
          { session },
        );
        if (update.modifiedCount !== 1) throw new Error(`Provider ${provider.code} quota changed during allocation`);
      }
      await LeadAssignment.insertMany(
        selected.map((provider) => ({ leadId: lead._id, providerId: provider._id })),
        { session },
      );
      await Notification.insertMany(
        selected.map((provider) => ({ leadId: lead._id, providerId: provider._id, status: 'pending', attempts: 0 })),
        { session },
      );
      rotation.cursor = (lastPickedIndex + 1) % poolCodes.length;
      await rotation.save({ session });
      await Lead.updateOne({ _id: lead._id }, { $set: { status: 'allocated' }, $unset: { pendingReason: 1 } }, { session });
      result = { status: 'allocated', providerCodes: selectedCodes };
    });
  } finally {
    await session.endSession();
  }
  return result;
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/mongodb';
import { Lead, LeadAssignment, Provider } from '@/models';

export const runtime = 'nodejs';
const querySchema = z.object({ search: z.string().max(120).default(''), service: z.coerce.number().int().min(1).max(3).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(20).default(5) });

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ search: url.searchParams.get('search') ?? '', service: url.searchParams.get('service') || undefined, page: url.searchParams.get('page') ?? '1', pageSize: url.searchParams.get('pageSize') ?? '5' });
  if (!parsed.success) return NextResponse.json({ error: 'Invalid dashboard query.' }, { status: 400 });
  try {
    await connectToDatabase();
    const { search, service, page, pageSize } = parsed.data;
    const providers = await Provider.find(service ? { serviceCodes: service } : {}).sort({ code: 1 }).lean();
    const items = await Promise.all(providers.map(async (provider) => {
      const matchingAssignments = await LeadAssignment.find({ providerId: provider._id }).select('leadId').lean();
      const leadIds = matchingAssignments.map((item) => item.leadId);
      const filter: Record<string, unknown> = { _id: { $in: leadIds } };
      if (service) filter.serviceCode = service;
      if (search) filter.$or = [{ name: { $regex: search, $options: 'i' } }, { mobile: { $regex: search, $options: 'i' } }, { city: { $regex: search, $options: 'i' } }, { description: { $regex: search, $options: 'i' } }];
      const [totalLeads, totalMatching, leads] = await Promise.all([
        LeadAssignment.countDocuments({ providerId: provider._id }),
        Lead.countDocuments(filter),
        Lead.find(filter).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      ]);
      return { id: String(provider._id), code: provider.code, name: provider.name, serviceCodes: provider.serviceCodes, active: provider.active, monthlyQuota: provider.monthlyQuota, usedInCycle: provider.usedInCycle, remainingQuota: Math.max(0, provider.monthlyQuota - provider.usedInCycle), subscriptionStatus: provider.subscriptionStatus, totalLeads, totalMatching, page, pageSize, leads: leads.map((lead) => ({ id: String(lead._id), name: lead.name, mobile: lead.mobile, city: lead.city, serviceCode: lead.serviceCode, description: lead.description, createdAt: lead.createdAt })) };
    }));
    return NextResponse.json({ providers: items, updatedAt: new Date().toISOString() }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('Dashboard data failed', error);
    return NextResponse.json({ error: 'Unable to load dashboard data.' }, { status: 500 });
  }
}

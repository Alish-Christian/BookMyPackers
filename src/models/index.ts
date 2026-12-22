import { Schema, model, models } from 'mongoose';

const serviceSchema = new Schema({ code: { type: Number, required: true, min: 1, max: 3, unique: true }, name: { type: String, required: true }, mandatoryProviderCodes: { type: [Number], required: true }, poolProviderCodes: { type: [Number], required: true } }, { timestamps: true });
const providerSchema = new Schema({ code: { type: Number, required: true, min: 1, max: 8, unique: true }, name: { type: String, required: true }, serviceCodes: { type: [Number], required: true }, active: { type: Boolean, default: true }, monthlyQuota: { type: Number, default: 10, min: 0 }, usedInCycle: { type: Number, default: 0, min: 0 }, cycleMonth: { type: String, required: true }, subscriptionStatus: { type: String, enum: ['inactive', 'active'], default: 'inactive' } }, { timestamps: true });
const leadSchema = new Schema({ name: { type: String, required: true }, mobile: { type: String, required: true, match: /^\d{10}$/ }, city: { type: String, required: true }, serviceCode: { type: Number, required: true, min: 1, max: 3 }, description: { type: String, required: true }, status: { type: String, enum: ['pending', 'allocated'], default: 'pending' }, pendingReason: String }, { timestamps: true });
leadSchema.index({ mobile: 1, serviceCode: 1 }, { unique: true });
const assignmentSchema = new Schema({ leadId: { type: Schema.Types.ObjectId, required: true, ref: 'Lead' }, providerId: { type: Schema.Types.ObjectId, required: true, ref: 'Provider' } }, { timestamps: true });
assignmentSchema.index({ leadId: 1, providerId: 1 }, { unique: true });
const rotationSchema = new Schema({ serviceCode: { type: Number, required: true, unique: true }, cursor: { type: Number, default: 0, min: 0 } }, { timestamps: true });
const lockSchema = new Schema({ key: { type: String, required: true, unique: true }, version: { type: Number, default: 0 } }, { timestamps: true });
const notificationSchema = new Schema({ leadId: { type: Schema.Types.ObjectId, required: true, ref: 'Lead' }, providerId: { type: Schema.Types.ObjectId, required: true, ref: 'Provider' }, status: { type: String, enum: ['pending', 'sending', 'sent', 'failed'], default: 'pending' }, attempts: { type: Number, default: 0 }, lastError: String }, { timestamps: true });
notificationSchema.index({ leadId: 1, providerId: 1 }, { unique: true });
const paymentSchema = new Schema({ providerId: { type: Schema.Types.ObjectId, required: true, ref: 'Provider' }, status: { type: String, enum: ['pending', 'success', 'failed'], default: 'pending' }, amount: { type: Number, required: true, min: 0 } }, { timestamps: true });
const paymentEventSchema = new Schema({ eventId: { type: String, required: true, unique: true }, paymentId: { type: Schema.Types.ObjectId, required: true, ref: 'Payment' }, type: { type: String, required: true }, outcome: { type: String, required: true }, payload: { type: Schema.Types.Mixed, required: true }, receivedAt: { type: Date, required: true } }, { timestamps: true });
const rejectionSchema = new Schema({ reason: { type: String, required: true }, receivedAt: { type: Date, required: true } });
const settingsSchema = new Schema({ key: { type: String, required: true, unique: true }, simulateEmailFailure: { type: Boolean, default: false } }, { timestamps: true });

export const Service = models.Service || model('Service', serviceSchema);
export const Provider = models.Provider || model('Provider', providerSchema);
export const Lead = models.Lead || model('Lead', leadSchema);
export const LeadAssignment = models.LeadAssignment || model('LeadAssignment', assignmentSchema);
export const RotationState = models.RotationState || model('RotationState', rotationSchema);
export const AllocationLock = models.AllocationLock || model('AllocationLock', lockSchema);
export const Notification = models.Notification || model('Notification', notificationSchema);
export const Payment = models.Payment || model('Payment', paymentSchema);
export const PaymentEvent = models.PaymentEvent || model('PaymentEvent', paymentEventSchema);
export const WebhookRejection = models.WebhookRejection || model('WebhookRejection', rejectionSchema);
export const Setting = models.Setting || model('Setting', settingsSchema);

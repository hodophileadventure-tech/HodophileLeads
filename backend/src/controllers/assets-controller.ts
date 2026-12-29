import { Response, NextFunction } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { ASSET_CONDITIONS, AssetError, FREE_STATUSES, createAsset, giveAsset, listAssets, setAssetStatus, takeBackAsset, updateAsset } from '../services/asset-service';
import { addClaim, decideClaim, myAssets, removeClaim, waitingClaims } from '../services/asset-claim-service';
import { logActivity } from '../utils/activity-log';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const day = (label: string) => Joi.string().custom((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error('is not a valid date');
  if (value > today()) throw new Error('cannot be in the future');
  return value;
}).messages({ 'any.custom': '{{#label}} {{#error.message}}' }).label(label);
const condition = Joi.string().valid(...ASSET_CONDITIONS).label('Condition');
const note = Joi.string().trim().allow('').max(1000).default('').label('Note');

const detailsSchema = Joi.object({
  name: Joi.string().trim().max(160).required().label('Name'),
  assetType: Joi.string().trim().max(60).required().label('Type'),
  serialNumber: Joi.string().trim().allow('').max(120).default('').label('Serial number'),
  purchaseDate: day('Purchase date').empty('').allow(null).default(null),
  price: Joi.number().min(0).max(999999999).empty('').allow(null).default(null).label('Price'),
  condition: condition.default('good'),
  notes: Joi.string().trim().allow('').max(2000).default('').label('Notes')
});
const giveSchema = Joi.object({ employeeId: Joi.string().uuid().required().label('Employee'), date: day('Date').required(), condition: condition.required(), note });
const takeBackSchema = Joi.object({
  date: day('Date').required(), note, status: Joi.string().valid(...FREE_STATUSES).required().label('Status'),
  condition: Joi.when('status', { is: 'lost', then: Joi.any().strip(), otherwise: condition.required() })
});
const claimSchema = Joi.object({
  name: Joi.string().trim().max(160).required().label('Name'),
  assetType: Joi.string().trim().max(60).required().label('Type'),
  serialNumber: Joi.string().trim().allow('').max(120).default('').label('Serial number'),
  condition: condition.required(), date: day('Date').required(), note
});
const rejectSchema = Joi.object({ answer: Joi.string().trim().max(500).required().label('Reason') });
const statusSchema = Joi.object({ status: Joi.string().valid(...FREE_STATUSES).required().label('Status') });

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Checks what was sent, does the work, and writes who did it to the activity log. */
const handler = (action: string, schema: Joi.ObjectSchema, work: (id: string, value: any, userId: string) => Promise<any>, entityType = 'company_asset') =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id;
      if (id !== undefined && !UUID.test(id)) return res.status(404).json({ message: 'Asset not found.' });
      const { error, value } = schema.validate(req.body || {}, { stripUnknown: true });
      if (error) return res.status(400).json({ message: error.message.replace(/"/g, '') });
      const result = await work(id, value, req.user.id);
      await logActivity({ userId: req.user.id, entityType, entityId: id || result.id, action, changes: value }).catch(() => undefined);
      res.status(action === 'create' ? 201 : 200).json(result || { success: true });
    } catch (error) {
      if (error instanceof AssetError) return res.status(error.status).json({ message: error.message });
      next(error);
    }
  };

export const assetsController = {
  async list(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const [records, claims] = await Promise.all([listAssets(), waitingClaims()]);
      res.json({ ...records, claims });
    } catch (error) {
      next(error);
    }
  },
  /** Every employee sees only their own. */
  async mine(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      res.json(await myAssets(req.user.id));
    } catch (error) {
      next(error);
    }
  },
  addMine: handler('create', claimSchema, (_id, value, userId) => addClaim(userId, value), 'asset_claim'),
  removeMine: handler('remove', Joi.object({}), (id, _value, userId) => removeClaim(id, userId), 'asset_claim'),
  approveClaim: handler('approve', Joi.object({}), (id, _value, adminId) => decideClaim(id, true, '', adminId), 'asset_claim'),
  rejectClaim: handler('reject', rejectSchema, (id, value, adminId) => decideClaim(id, false, value.answer, adminId), 'asset_claim'),
  create: handler('create', detailsSchema, (_id, value, adminId) => createAsset(value, adminId)),
  update: handler('update', detailsSchema, (id, value) => updateAsset(id, value)),
  give: handler('give', giveSchema, giveAsset),
  takeBack: handler('take_back', takeBackSchema, takeBackAsset),
  setStatus: handler('status', statusSchema, (id, value) => setAssetStatus(id, value.status))
};

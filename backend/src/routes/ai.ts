import { NextFunction, Response, Router } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest, authMiddleware, roleMiddleware, validateUserExists } from '../middleware/auth';
import * as ai from '../services/ai-reply-service';
import { AI_MODELS } from '../services/ai-reply-rules';
import { logActivity } from '../utils/activity-log';

export const aiRouter = Router();
aiRouter.use(authMiddleware, validateUserExists, roleMiddleware(['admin', 'manager', 'agent']));

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
aiRouter.param('id', (_req, res, next, id) => (UUID.test(id) ? next() : res.status(404).json({ message: 'This was not found.' })));

const handle = (work: (req: AuthenticatedRequest) => Promise<unknown>) => async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await work(req));
  } catch (error) {
    if (error instanceof ai.AiError) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};
const check = <T>(schema: Joi.ObjectSchema<T>, body: unknown): T => {
  const { value, error } = schema.validate(body ?? {}, { stripUnknown: true });
  if (error) throw new ai.AiError(400, error.message);
  return value;
};
const text = (max: number, label: string) => Joi.string().trim().max(max).label(label);

// A mistake or a stuck button must not use up the budget.
const recent = new Map<string, number[]>();
const slowDown = (userId: string) => {
  const now = Date.now();
  const times = (recent.get(userId) || []).filter((time) => time > now - 60_000);
  if (times.length >= 15) throw new ai.AiError(429, 'That is a lot of replies in one minute. Please wait a little.');
  recent.set(userId, [...times, now]);
};

aiRouter.get('/status', handle(async () => ({ notReady: ai.whyNotReady(await ai.loadAiSettings(), (await ai.monthUsage()).cost) })));

aiRouter.get('/chats', handle((req) => ai.listChats(req.user)));
aiRouter.post('/chats', handle(async (req) => {
  const input = check(Joi.object({
    phone: text(30, 'Customer number').pattern(/^[+\d][\d\s()-]{6,}$/).allow('').default('').messages({ 'string.pattern.base': 'Please check the customer number.' }),
    customerName: text(255, 'Customer name').allow('').default('')
  }), req.body);
  if (!input.phone && !input.customerName) throw new ai.AiError(400, "Write the customer's number or name.");
  return { id: await ai.startChat(input, req.user) };
}));
aiRouter.get('/chats/:id', handle((req) => ai.getChat(req.params.id, req.user)));
aiRouter.delete('/chats/:id', handle(async (req) => {
  await ai.deleteChat(req.params.id, req.user);
  await logActivity({ userId: req.user.id, entityType: 'ai_chat', entityId: req.params.id, action: 'delete' });
  return { ok: true };
}));
aiRouter.post('/chats/:id/reply', handle(async (req) => {
  const input = check(Joi.object({
    message: text(6000, 'Customer message').allow('').default(''),
    note: text(500, 'Your note').allow('').default('')
  }), req.body);
  slowDown(String(req.user.id));
  await ai.writeReply(req.params.id, input, req.user);
  return ai.getChat(req.params.id, req.user);
}));
aiRouter.post('/chats/:id/sent', handle(async (req) => {
  const { text: body } = check(Joi.object({ text: text(6000, 'Reply').required() }), req.body);
  await ai.recordSent(req.params.id, body, req.user);
  return ai.getChat(req.params.id, req.user);
}));

const editors = roleMiddleware(['admin', 'manager']);
const knowledgeSchema = Joi.object({
  title: text(200, 'Name').required(),
  category: Joi.string().valid('package', 'price', 'policy', 'question', 'other').default('other'),
  details: text(8000, 'Details').required(),
  source: text(300, 'Source').allow('').default(''),
  expiresOn: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow('', null).default(null).label('Last day')
});
const saveKnowledge = async (id: string | null, req: AuthenticatedRequest) => {
  const saved = await ai.saveKnowledge(id, check(knowledgeSchema, req.body), req.user.id);
  await logActivity({ userId: req.user.id, entityType: 'ai_knowledge', entityId: saved, action: id ? 'update' : 'create', changes: { title: req.body?.title } });
  return { id: saved };
};
aiRouter.get('/knowledge', handle(() => ai.listKnowledge()));
aiRouter.post('/knowledge', editors, handle((req) => saveKnowledge(null, req)));
aiRouter.put('/knowledge/:id', editors, handle((req) => saveKnowledge(req.params.id, req)));
aiRouter.delete('/knowledge/:id', editors, handle(async (req) => {
  const title = await ai.deleteKnowledge(req.params.id);
  await logActivity({ userId: req.user.id, entityType: 'ai_knowledge', entityId: req.params.id, action: 'delete', changes: { title } });
  return { ok: true };
}));

const adminOnly = roleMiddleware(['admin']);
const settingsPage = async () => ({
  ...(await ai.loadAiSettings()),
  usage: await ai.monthUsage(),
  connected: Boolean(process.env.ANTHROPIC_API_KEY),
  models: Object.entries(AI_MODELS).map(([id, model]) => ({ id, name: model.name }))
});
aiRouter.get('/settings', adminOnly, handle(settingsPage));
aiRouter.put('/settings', adminOnly, handle(async (req) => {
  const settings = check(Joi.object({
    enabled: Joi.boolean().required(),
    model: Joi.string().valid(...Object.keys(AI_MODELS)).required(),
    monthlyLimit: Joi.number().min(0).max(1000).required().label('Monthly budget')
  }), req.body);
  await ai.saveAiSettings(settings, req.user.id);
  await logActivity({ userId: req.user.id, entityType: 'ai_settings', entityId: req.user.id, action: 'update', changes: settings });
  return settingsPage();
}));

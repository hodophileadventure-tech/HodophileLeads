import { Router } from 'express';
import axios from 'axios';
import nodemailer from 'nodemailer';
import { authMiddleware } from '../middleware/auth';
import { leadsModel } from '../models/Lead';
import { notificationsModel } from '../models/Notification';
import { sendToUser } from '../utils/wsServer';

export const whatsappRouter = Router();
whatsappRouter.use(authMiddleware);

whatsappRouter.post('/send-quotation', async (req: any, res, next) => {
  try {
    if (req.body?.consent !== true) {
      return res.status(400).json({ message: 'Customer WhatsApp consent is required' });
    }
    const lead = await leadsModel.findById(String(req.body?.leadId || ''));
    if (!lead) return res.status(404).json({ message: 'Lead not found' });

    const phone = String(req.body?.phone || lead.phone || '').replace(/[^\d]/g, '');
    const pdfUrl = String(req.body?.pdfUrl || '').trim();
    if (!phone || !pdfUrl) {
      return res.status(400).json({ message: 'Phone number and PDF URL are required' });
    }

    const token = process.env.META_WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID;
    const template = process.env.META_WHATSAPP_TEMPLATE || 'hodophile_quotation';
    if (!token || !phoneNumberId) {
      return res.status(503).json({ message: 'WhatsApp delivery is not configured' });
    }

    try {
      await axios.post(
        `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
        {
          messaging_product: 'whatsapp',
          to: phone,
          type: 'template',
          template: {
            name: template,
            language: { code: 'en' },
            components: [{
              type: 'document',
              parameters: [{
                type: 'text',
                text: pdfUrl
              }]
            }]
          }
        },
        {
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          timeout: 10000
        }
      );
      return res.json({ delivered: true, channel: 'whatsapp' });
    } catch (deliveryError) {
      const smtpHost = process.env.SMTP_HOST;
      if (smtpHost && lead.email) {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: Number(process.env.SMTP_PORT || 587),
          secure: process.env.SMTP_SECURE === 'true',
          auth: process.env.SMTP_USER ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
          } : undefined
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: lead.email,
          subject: 'Your Hodophile quotation',
          text: `Please open the quotation using this secure link: ${pdfUrl}`,
        });
      }

      const notification = await notificationsModel.create({
        userId: req.user.id,
        leadId: lead.id,
        type: 'whatsapp_delivery_failed',
        message: 'WhatsApp quotation delivery failed. Email fallback or agent action is required.',
        payload: { leadId: lead.id, pdfUrl },
        is_read: false
      });
      sendToUser(req.user.id, 'notification', notification);
      return res.status(502).json({
        delivered: false,
        fallbackEmail: Boolean(smtpHost && lead.email),
        message: 'WhatsApp delivery failed; agent has been alerted'
      });
    }
  } catch (error) {
    next(error);
  }
});

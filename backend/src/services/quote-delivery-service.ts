import axios from 'axios';
import { notificationsModel } from '../models/Notification';
import { sendToUser } from '../utils/wsServer';
import { loadCustomerQuote, CustomerQuote } from './customer-quote';
import { generateQuotationPdfBuffer } from './pdf-service';
import { sendEmail } from './notifications';
import { markLatestVersionSent } from './quotation-version-service';

export type Channel = 'email' | 'whatsapp';
export type DeliveryResult = { status: number; body: Record<string, unknown> };

const GRAPH = 'https://graph.facebook.com/v21.0';

// 0300 1234567 and +92 300 1234567 both become 923001234567, as WhatsApp expects.
export const toWhatsAppNumber = (phone: string | null) => {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  return /^0\d{10}$/.test(digits) ? `92${digits.slice(1)}` : digits;
};

const emailQuote = (quote: CustomerQuote, pdf: Buffer) =>
  sendEmail(
    String(quote.clientEmail),
    `Your Hodophile Adventure ${quote.requestType} ${quote.quoteNumber}`,
    [
      `Dear ${quote.clientName},`,
      `Your ${quote.requestType} for ${quote.destination || 'your trip'} is attached.`,
      quote.agentName ? `For any changes, contact ${quote.agentName}${quote.agentPhone ? ` on ${quote.agentPhone}` : ''}.` : '',
      'Hodophile Adventure'
    ].filter(Boolean).join('\n\n'),
    [{ filename: `${quote.requestType}-${quote.quoteNumber}.pdf`, content: pdf, contentType: 'application/pdf' }]
  );

const whatsAppQuote = async (quote: CustomerQuote, pdf: Buffer, token: string, phoneId: string) => {
  const headers = { Authorization: `Bearer ${token}` };
  const filename = `${quote.requestType}-${quote.quoteNumber}.pdf`;
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), filename);
  const media = await axios.post(`${GRAPH}/${phoneId}/media`, form, { headers, timeout: 20000 });
  await axios.post(`${GRAPH}/${phoneId}/messages`, {
    messaging_product: 'whatsapp',
    to: toWhatsAppNumber(quote.clientPhone),
    type: 'template',
    template: {
      name: process.env.META_WHATSAPP_TEMPLATE || 'hodophile_quotation',
      language: { code: process.env.META_WHATSAPP_TEMPLATE_LANGUAGE || 'en' },
      components: [{
        type: 'header',
        parameters: [{ type: 'document', document: { id: media.data.id, filename } }]
      }]
    }
  }, { headers, timeout: 20000 });
};

export const deliverQuote = async (requestId: string, channel: Channel, consent: boolean, userId: string): Promise<DeliveryResult> => {
  const quote = await loadCustomerQuote(requestId);
  if (!quote) return { status: 404, body: { message: 'Quotation not found' } };
  if (!quote.approved) return { status: 409, body: { message: 'This quotation must be approved before it can be sent' } };

  if (channel === 'email') {
    if (!quote.clientEmail) return { status: 400, body: { message: 'This lead has no email address' } };
    const sent = await emailQuote(quote, await generateQuotationPdfBuffer(requestId));
    if (!sent) return { status: 503, body: { message: 'Email is not set up on the server yet' } };
    await markLatestVersionSent(requestId, 'email');
    return { status: 200, body: { delivered: true, channel: 'email' } };
  }

  if (!consent) return { status: 400, body: { message: 'Customer WhatsApp consent is required' } };
  if (toWhatsAppNumber(quote.clientPhone).length < 10) return { status: 400, body: { message: 'This lead has no valid phone number' } };
  const token = process.env.META_WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.META_WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return { status: 503, body: { message: 'WhatsApp is not set up on the server yet' } };

  const pdf = await generateQuotationPdfBuffer(requestId);
  try {
    await whatsAppQuote(quote, pdf, token, phoneId);
    await markLatestVersionSent(requestId, 'whatsapp');
    return { status: 200, body: { delivered: true, channel: 'whatsapp' } };
  } catch (error: any) {
    console.error('[WhatsApp] Quotation delivery failed', { requestId, status: error?.response?.status, code: error?.response?.data?.error?.code });
  }

  let emailed = false;
  try {
    emailed = Boolean(quote.clientEmail) && await emailQuote(quote, pdf);
    if (emailed) await markLatestVersionSent(requestId, 'email');
  } catch (error: any) {
    console.error('[WhatsApp] Email fallback failed', { requestId, code: error?.code });
  }
  const message = emailed
    ? `WhatsApp could not deliver quotation ${quote.quoteNumber}. It was emailed instead.`
    : `WhatsApp could not deliver quotation ${quote.quoteNumber}. Please contact the customer.`;
  const recipient = quote.agentId || userId;
  const notification = await notificationsModel.create({
    userId: recipient, leadId: quote.leadId, type: 'whatsapp_delivery_failed', message, payload: { leadId: quote.leadId, requestId }
  });
  sendToUser(recipient, 'notification', notification);
  return emailed
    ? { status: 200, body: { delivered: true, channel: 'email', message } }
    : { status: 502, body: { delivered: false, message } };
};

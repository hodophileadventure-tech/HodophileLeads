import cron from 'node-cron';
import { query } from '../utils/database';
import { sendEmail, sendWhatsApp, sendSMS } from '../services/notifications';
import { notificationsModel } from '../models/Notification';
import { sendToUser } from '../utils/wsServer';

export const processOverdueFollowUps = async () => {
  try {
    const res = await query(
      `SELECT fu.*
       FROM follow_ups fu
       WHERE fu.status NOT IN ('completed', 'canceled')
         AND fu.due_date < NOW()
         AND fu.created_at IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM notifications n
           WHERE n.type = 'followup_overdue'
             AND n.payload->>'followUpId' = fu.id::text
         )`
    );
    const items = res.rows || [];
    if (items.length > 0) {
      console.log(`[Worker] Overdue follow-ups found: ${items.length}`);
    }
    for (const item of items) {
      try {
        const message = `Follow-up overdue for lead ${item.lead_id} - task ${item.title || item.task_type || 'Follow up'}`;
        try {
          const created = await notificationsModel.create({
            userId: item.assigned_to,
            leadId: item.lead_id,
            type: 'followup_overdue',
            message,
            payload: { followUpId: item.id }
          });
          try {
            sendToUser(String(item.assigned_to), 'notification', created);
          } catch (e) {
            // Realtime delivery is best effort; the notification is persisted.
          }
        } catch (nerr) {
          console.error('[Worker] Failed to create in-app notification', nerr);
        }
        if (item.whatsapp_number) {
          await sendWhatsApp(item.whatsapp_number, message);
        }
        if (item.assigned_to_email) {
          await sendEmail(item.assigned_to_email, 'Overdue Follow-up', message);
        }
        if (item.assigned_to_phone) {
          await sendSMS(item.assigned_to_phone, message);
        }
      } catch (inner) {
        console.error('[Worker] Failed to notify for follow-up', item.id, inner);
      }
    }
  } catch (err) {
    console.error('[Worker] Error fetching overdue follow-ups', err);
  }
};

export const startFollowUpWorker = () => {
  cron.schedule('* * * * *', processOverdueFollowUps);
};

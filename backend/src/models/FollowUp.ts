import { query } from '../utils/database';
import type { FollowUp } from '../types';

export const followUpsModel = {
  async findOwnedActiveIds(userId: string, ids: string[]) {
    const result = await query(
      `SELECT id FROM follow_ups
       WHERE assigned_to = $1 AND id = ANY($2::uuid[])
         AND status NOT IN ('completed', 'canceled')`,
      [userId, ids]
    );
    return result.rows;
  },

  async snooze(userId: string, ids: string[], duration: '15m' | '1h' | 'tomorrow') {
    const result = await query(
      `INSERT INTO follow_up_alarm_snoozes (follow_up_id, user_id, snoozed_until)
       SELECT fu.id, $1,
         CASE $3
           WHEN '15m' THEN NOW() + INTERVAL '15 minutes'
           WHEN '1h' THEN NOW() + INTERVAL '1 hour'
           ELSE ((NOW() AT TIME ZONE 'Asia/Karachi')::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi'
         END
       FROM follow_ups fu
       WHERE fu.assigned_to = $1
         AND fu.id = ANY($2::uuid[])
         AND fu.status NOT IN ('completed', 'canceled')
       ON CONFLICT (follow_up_id, user_id)
       DO UPDATE SET snoozed_until = EXCLUDED.snoozed_until, updated_at = NOW()
       RETURNING snoozed_until`,
      [userId, ids, duration]
    );
    return result.rows;
  },

  async findById(id: string) {
    const result = await query('SELECT * FROM follow_ups WHERE id = $1 LIMIT 1', [id]);
    return result.rows[0];
  },

  async findAllByAssignee(assignedTo: string, status?: string) {
    let sql = `
      SELECT fu.*, l.client_name, l.phone, u.name AS created_by_name, s.snoozed_until
      FROM follow_ups fu
      LEFT JOIN leads l ON l.id = fu.lead_id
      LEFT JOIN users u ON u.id = fu.created_by
      LEFT JOIN follow_up_alarm_snoozes s
        ON s.follow_up_id = fu.id AND s.user_id = $1
      WHERE fu.assigned_to = $1
    `;
    const params: any[] = [assignedTo];

    if (status) {
      sql += ' AND fu.status = $2';
      params.push(status);
    }

    sql += ' ORDER BY fu.due_date ASC';
    const result = await query(sql, params);
    return result.rows;
  },

  async findAll(status?: string) {
    let sql = `
      SELECT fu.*, l.client_name, l.phone, u.name AS created_by_name, a.name AS assigned_to_name, c.name AS canceled_by_name
      FROM follow_ups fu
      LEFT JOIN leads l ON l.id = fu.lead_id
      LEFT JOIN users u ON u.id = fu.created_by
      LEFT JOIN users a ON a.id = fu.assigned_to
      LEFT JOIN users c ON c.id = fu.canceled_by
    `;
    const params: any[] = [];

    if (status) {
      sql += ' WHERE fu.status = $1';
      params.push(status);
    }

    sql += ' ORDER BY fu.due_date ASC';
    const result = await query(sql, params);
    return result.rows;
  },

  async findByLead(leadId: string) {
    const result = await query(`
      SELECT fu.*, l.client_name, l.phone, u.name AS created_by_name
      FROM follow_ups fu
      LEFT JOIN leads l ON l.id = fu.lead_id
      LEFT JOIN users u ON u.id = fu.created_by
      WHERE fu.lead_id = $1 
      ORDER BY fu.due_date ASC
    `, [leadId]);
    return result.rows;
  },

  async create(data: Partial<FollowUp>) {
    const sql = `
      INSERT INTO follow_ups (
        lead_id, type, title, description, due_date, status, priority, assigned_to, created_by, completed_at, canceled_reason, canceled_by, canceled_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *
    `;

    const params = [
      data.leadId,
      (data as any).type || 'manual',
      data.title,
      data.description || '',
      data.dueDate,
      data.status || 'upcoming',
      data.priority || 'medium',
      data.assignedTo,
      (data as any).createdBy || null,
      (data as any).completedAt || null,
      (data as any).canceledReason || null,
      (data as any).canceledBy || null,
      (data as any).canceledAt || null
    ];

    const result = await query(sql, params);
    return result.rows[0];
  },

  async update(id: string, data: Partial<FollowUp>) {
    const sql = `
      UPDATE follow_ups
      SET type = COALESCE($2, type),
          title = COALESCE($3, title),
          description = COALESCE($4, description),
          due_date = COALESCE($5, due_date),
          status = COALESCE($6, status),
          priority = COALESCE($7, priority),
          created_by = COALESCE($8, created_by),
          completed_at = COALESCE($9, completed_at),
          canceled_reason = COALESCE($10, canceled_reason),
          canceled_by = COALESCE($11, canceled_by),
          canceled_at = COALESCE($12, canceled_at)
      WHERE id = $1
      RETURNING *
    `;

    const params = [
      id,
      (data as any).type,
      data.title,
      data.description,
      data.dueDate,
      data.status,
      data.priority,
      (data as any).createdBy,
      (data as any).completedAt,
      (data as any).canceledReason,
      (data as any).canceledBy,
      (data as any).canceledAt
    ];

    const result = await query(sql, params);
    return result.rows[0];
  },

  async delete(id: string) {
    const result = await query('DELETE FROM follow_ups WHERE id = $1 RETURNING *', [id]);
    return result.rows[0];
  },

  async markDone(id: string) {
    const result = await query(
      "UPDATE follow_ups SET status = 'completed', completed_at = NOW(), completion_notes = $2 WHERE id = $1 RETURNING *",
      [id, null]
    );
    return result.rows[0];
  },

  async markDoneWithNotes(id: string, completionNotes?: string) {
    const result = await query(
      "UPDATE follow_ups SET status = 'completed', completed_at = NOW(), completion_notes = $2 WHERE id = $1 RETURNING *",
      [id, completionNotes?.trim() || null]
    );
    return result.rows[0];
  },

  async saveActionPlan(id: string, actionPlan: string) {
    const result = await query(
      'UPDATE follow_ups SET action_plan = $2 WHERE id = $1 RETURNING *',
      [id, actionPlan]
    );
    return result.rows[0];
  },

  async cancel(id: string, data: { canceledReason?: string; canceledBy?: string }) {
    const result = await query(
      "UPDATE follow_ups SET status = 'canceled', canceled_reason = $2, canceled_by = $3, canceled_at = NOW() WHERE id = $1 RETURNING *",
      [id, data.canceledReason || '', data.canceledBy || null]
    );
    return result.rows[0];
  },

  async findOverdue() {
    const result = await query(`
      SELECT fu.*, l.client_name, l.phone, u.name AS created_by_name
      FROM follow_ups fu
      LEFT JOIN leads l ON l.id = fu.lead_id
      LEFT JOIN users u ON u.id = fu.created_by
      WHERE fu.status != 'completed' AND fu.due_date < NOW() 
      ORDER BY fu.due_date ASC
    `);
    return result.rows;
  }
};

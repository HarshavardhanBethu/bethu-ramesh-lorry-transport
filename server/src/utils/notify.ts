import { query } from '../db/index.js';
import { emitRealtimeEvent } from './realtime.js';

export interface NotificationInput {
  recipientUserId?: number | null;
  type: string;
  titleEn: string;
  titleTe: string;
  messageEn: string;
  messageTe: string;
  severity?: 'info' | 'warning' | 'critical' | 'success';
  entityType?: string;
  entityId?: number;
  dedupeKey?: string;
}

export async function createNotification(input: NotificationInput): Promise<void> {
  try {
    await query(
      `INSERT INTO notifications
         (recipient_user_id, type, title_en, title_te, message_en, message_te, severity, entity_type, entity_id, dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        input.recipientUserId ?? null,
        input.type,
        input.titleEn,
        input.titleTe,
        input.messageEn,
        input.messageTe,
        input.severity || 'info',
        input.entityType ?? null,
        input.entityId ?? null,
        input.dedupeKey ?? null,
      ]
    );
    emitRealtimeEvent({
      type: 'notification:changed',
      entityId: input.entityId,
      summary: input.titleEn,
    });
  } catch (err) {
    console.warn('[Notify] Failed to create notification:', err);
  }
}

export async function scanExpiryAndMaintenanceAlerts(): Promise<number> {
  let created = 0;
  const docs = await query<{
    id: number;
    document_name: string;
    doc_type: string;
    expiry_date: string;
    registration_number: string;
    days_left: number;
  }>(
    `SELECT d.id, d.document_name, d.doc_type, d.expiry_date::text, v.registration_number,
            (d.expiry_date - CURRENT_DATE)::int AS days_left
     FROM vehicle_documents d
     JOIN vehicles v ON v.id = d.vehicle_id
     WHERE d.expiry_date IS NOT NULL
       AND (d.expiry_date - CURRENT_DATE) <= 30`
  );

  for (const doc of docs.rows) {
    const threshold =
      doc.days_left <= 0 ? 'expired' : doc.days_left <= 7 ? '7d' : doc.days_left <= 15 ? '15d' : '30d';
    const dedupeKey = `doc-expiry-${doc.id}-${doc.expiry_date}-${threshold}`;
    const severity = doc.days_left <= 0 ? 'critical' : doc.days_left <= 7 ? 'critical' : 'warning';
    const labelEn =
      doc.days_left <= 0
        ? `EXPIRED (${Math.abs(doc.days_left)}d ago)`
        : `expires in ${doc.days_left} day(s)`;
    const labelTe =
      doc.days_left <= 0
        ? `గడువు ముగిసింది (${Math.abs(doc.days_left)} రోజుల క్రితం)`
        : `${doc.days_left} రోజులలో గడువు ముగుస్తుంది`;

    await createNotification({
      type: `${doc.doc_type}_expiry`,
      titleEn: `${doc.registration_number}: ${doc.document_name} ${labelEn}`,
      titleTe: `${doc.registration_number}: ${doc.document_name} ${labelTe}`,
      messageEn: `Document ${doc.document_name} for lorry ${doc.registration_number} has expiry date ${doc.expiry_date}. Please renew promptly.`,
      messageTe: `లారీ ${doc.registration_number} యొక్క పత్రం ${doc.document_name} గడువు తేదీ ${doc.expiry_date}. దయచేసి త్వరగా నవీకరించండి.`,
      severity,
      entityType: 'vehicle_document',
      entityId: doc.id,
      dedupeKey,
    });
    created++;
  }

  const maints = await query<{
    id: number;
    work_performed: string;
    next_service_date: string;
    registration_number: string;
    days_left: number;
  }>(
    `SELECT m.id, m.work_performed, m.next_service_date::text, v.registration_number,
            (m.next_service_date - CURRENT_DATE)::int AS days_left
     FROM maintenance_records m
     JOIN vehicles v ON v.id = m.vehicle_id
     WHERE m.next_service_date IS NOT NULL
       AND (m.next_service_date - CURRENT_DATE) <= 15`
  );

  for (const m of maints.rows) {
    const threshold = m.days_left <= 0 ? 'due' : m.days_left <= 7 ? '7d' : '15d';
    const dedupeKey = `maint-due-${m.id}-${m.next_service_date}-${threshold}`;
    await createNotification({
      type: 'maintenance_due',
      titleEn: `${m.registration_number}: Service Due (${m.next_service_date})`,
      titleTe: `${m.registration_number}: సర్వీస్ గడువు (${m.next_service_date})`,
      messageEn: `Scheduled maintenance after "${m.work_performed}" for ${m.registration_number} is due on ${m.next_service_date}.`,
      messageTe: `${m.registration_number} కోసం "${m.work_performed}" తదుపరి సర్వీస్ తేదీ ${m.next_service_date}.`,
      severity: m.days_left <= 0 ? 'critical' : 'warning',
      entityType: 'maintenance_record',
      entityId: m.id,
      dedupeKey,
    });
    created++;
  }

  const pendingTrips = await query<{
    id: number;
    trip_code: string;
    customer_name: string;
    remaining_payment: number;
  }>(
    `SELECT id, trip_code, customer_name, remaining_payment::float8
     FROM trips
     WHERE remaining_payment > 0 AND status IN ('delivered', 'payment_pending')`
  );

  for (const t of pendingTrips.rows) {
    await createNotification({
      type: 'payment_pending',
      titleEn: `Payment Pending: ${t.trip_code} (${t.customer_name})`,
      titleTe: `పెండింగ్ చెల్లింపు: ${t.trip_code} (${t.customer_name})`,
      messageEn: `Trip ${t.trip_code} has ₹${Number(t.remaining_payment).toLocaleString('en-IN')} pending from ${t.customer_name}.`,
      messageTe: `ట్రిప్ ${t.trip_code} కోసం ${t.customer_name} నుండి ₹${Number(t.remaining_payment).toLocaleString('en-IN')} చెల్లింపు పెండింగ్‌లో ఉంది.`,
      severity: 'warning',
      entityType: 'trip',
      entityId: t.id,
      dedupeKey: `trip-pending-${t.id}`,
    });
    created++;
  }

  return created;
}

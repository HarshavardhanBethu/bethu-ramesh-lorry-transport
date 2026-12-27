import bcrypt from 'bcryptjs';
import PDFDocument from 'pdfkit';
import { config } from '../config.js';
import { query } from './index.js';
import { putPrivateFile } from '../storage/index.js';
import { createNotification } from '../utils/notify.js';

function dateOffset(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function monthKeyOffset(monthsFromCurrent: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + monthsFromCurrent);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function generateSamplePdfBuffer(title: string, lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(0, 0, doc.page.width, 64).fill('#0F172A');
    doc
      .fillColor('#F97316')
      .fontSize(14)
      .font('Helvetica-Bold')
      .text('BETHU RAMESH LORRY TRANSPORT', 36, 18);
    doc
      .fillColor('#CBD5E1')
      .fontSize(9)
      .font('Helvetica')
      .text('SAMPLE DEMONSTRATION RECEIPT - NOT AN ACTUAL TAX INVOICE', 36, 38);

    doc.moveDown(2.5);
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text(title, 36, 86);
    doc.moveTo(36, 108).lineTo(doc.page.width - 36, 108).strokeColor('#E2E8F0').stroke();

    let y = 124;
    doc.fontSize(10).font('Helvetica');
    for (const line of lines) {
      doc.fillColor('#334155').text(line, 36, y, { width: doc.page.width - 72 });
      y += 20;
    }

    doc.moveTo(36, y + 12).lineTo(doc.page.width - 36, y + 12).strokeColor('#E2E8F0').stroke();
    doc
      .fillColor('#64748B')
      .fontSize(8)
      .text(
        'Generated automatically for demonstration & preview testing in private storage.',
        36,
        y + 24
      );
    doc.end();
  });
}

export async function seedDemoDataIfEmpty(force = false): Promise<void> {
  const existingUsers = await query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
  if (!force && Number(existingUsers.rows[0]?.cnt || 0) > 0) {
    return;
  }

  console.log('[Seed] Seeding Bethu Ramesh Lorry Transport demonstration data...');

  const ownerHash = await bcrypt.hash(config.demoPasswords.owner, 12);
  const d1Hash = await bcrypt.hash(config.demoPasswords.driver1, 12);
  const d2Hash = await bcrypt.hash(config.demoPasswords.driver2, 12);

  // 1. Users
  const ownerRes = await query<{ id: number }>(
    `INSERT INTO users (username, email, password_hash, full_name, role, phone, preferred_language)
     VALUES ($1, $2, $3, $4, 'owner', $5, 'en')
     ON CONFLICT (username) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    ['owner', 'owner@bethurameshtransport.example', ownerHash, 'Bethu Ramesh', '9848011223']
  );
  const ownerId = ownerRes.rows[0].id;

  const d1UserRes = await query<{ id: number }>(
    `INSERT INTO users (username, email, password_hash, full_name, role, phone, preferred_language)
     VALUES ($1, $2, $3, $4, 'driver', $5, 'te')
     ON CONFLICT (username) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    ['driver1', 'driver1@bethurameshtransport.example', d1Hash, 'Srinivas Rao (Driver 1)', '9849022334']
  );
  const d1UserId = d1UserRes.rows[0].id;

  const d2UserRes = await query<{ id: number }>(
    `INSERT INTO users (username, email, password_hash, full_name, role, phone, preferred_language)
     VALUES ($1, $2, $3, $4, 'driver', $5, 'en')
     ON CONFLICT (username) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    ['driver2', 'driver2@bethurameshtransport.example', d2Hash, 'Venkatesh Naik (Driver 2)', '9849033445']
  );
  const d2UserId = d2UserRes.rows[0].id;

  // 2. Vehicles (TS25T2139 & TS20T2889)
  const v1Res = await query<{ id: number }>(
    `INSERT INTO vehicles
      (registration_number, label, make_model, capacity_tons, manufacture_year, current_odometer, monthly_emi_principal, monthly_depreciation, status, is_demo)
     VALUES ('TS25T2139', 'Lorry 1', 'Ashok Leyland 2820', 25, 2022, 148250, 42000, 18000, 'active', TRUE)
     ON CONFLICT (registration_number) DO UPDATE SET label = EXCLUDED.label
     RETURNING id`
  );
  const v1Id = v1Res.rows[0].id;

  const v2Res = await query<{ id: number }>(
    `INSERT INTO vehicles
      (registration_number, label, make_model, capacity_tons, manufacture_year, current_odometer, monthly_emi_principal, monthly_depreciation, status, is_demo)
     VALUES ('TS20T2889', 'Lorry 2', 'Tata Signa 2823.T', 25, 2023, 102480, 46000, 20000, 'active', TRUE)
     ON CONFLICT (registration_number) DO UPDATE SET label = EXCLUDED.label
     RETURNING id`
  );
  const v2Id = v2Res.rows[0].id;

  // 3. Drivers
  const d1Res = await query<{ id: number }>(
    `INSERT INTO drivers
      (user_id, driver_code, full_name, phone, license_number, license_expiry, assigned_vehicle_id, default_monthly_salary, joining_date, address, emergency_contact, status, is_demo)
     VALUES ($1, 'DRV-001', 'Srinivas Rao', '9849022334', 'TS0920180045612', $2, $3, 22000, '2022-05-10', 'Karimnagar, Telangana', '9849099881', 'active', TRUE)
     ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    [d1UserId, dateOffset(320), v1Id]
  );
  const d1Id = d1Res.rows[0].id;

  const d2Res = await query<{ id: number }>(
    `INSERT INTO drivers
      (user_id, driver_code, full_name, phone, license_number, license_expiry, assigned_vehicle_id, default_monthly_salary, joining_date, address, emergency_contact, status, is_demo)
     VALUES ($1, 'DRV-002', 'Venkatesh Naik', '9849033445', 'TS1520190089123', $2, $3, 21000, '2023-02-01', 'Adilabad, Telangana', '9849077662', 'active', TRUE)
     ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    [d2UserId, dateOffset(410), v2Id]
  );
  const d2Id = d2Res.rows[0].id;

  await query(`UPDATE vehicles SET assigned_driver_id = $1 WHERE id = $2`, [d1Id, v1Id]);
  await query(`UPDATE vehicles SET assigned_driver_id = $1 WHERE id = $2`, [d2Id, v2Id]);

  // 4. Customers
  const customerSeeds = [
    ['Rajesh Reddy', 'Deccan Cements Ltd', '9440112201', 'orders@deccancements.example', 'Nalgonda, Telangana', '36AABCDC1234F1Z5'],
    ['Anil Kumar', 'Telangana Granite Corp', '9440112202', 'dispatch@tggranite.example', 'Karimnagar, Telangana', '36AABCTG5678G1Z2'],
    ['Suresh Agarwal', 'Sri Balaji Steels', '9440112203', 'logistics@balajisteels.example', 'Hyderabad, Telangana', '36AABCSB9012H1Z8'],
    ['Prasad Goud', 'Mancherial Agro Rice Mill', '9440112204', 'prasad@mancherialrice.example', 'Mancherial, Telangana', '36AABCMR3456J1Z4'],
    ['Mahesh Sharma', 'Nizamabad Infra Materials', '9440112205', 'mahesh@nzbinfra.example', 'Nizamabad, Telangana', ''],
  ];
  const customerIds: number[] = [];
  for (const c of customerSeeds) {
    const r = await query<{ id: number }>(
      `INSERT INTO customers (customer_name, company_name, contact_number, email, address, gst_number, notes, is_demo)
       VALUES ($1, $2, $3, $4, $5, $6, 'Demonstration customer record', TRUE)
       RETURNING id`,
      c
    );
    customerIds.push(r.rows[0].id);
  }

  // 5. Trips (covering prev month, current month, this week, today)
  const tripSeeds = [
    {
      code: 'BRLT-2026-0001',
      date: dateOffset(-48),
      v: v1Id, d: d1Id, type: 'company_trip', cIdx: 0,
      load: 'Miryalaguda', unload: 'Hyderabad', mat: 'Cement Bags', qty: 24, unit: 'Tons',
      freight: 42000, adv: 20000, rem: 0, allow: 2200, startOdo: 145100, endOdo: 145480, status: 'completed',
    },
    {
      code: 'BRLT-2026-0002',
      date: dateOffset(-42),
      v: v2Id, d: d2Id, type: 'company_trip', cIdx: 1,
      load: 'Karimnagar', unload: 'Vijayawada', mat: 'Granite Slabs', qty: 22, unit: 'Tons',
      freight: 58000, adv: 30000, rem: 0, allow: 2800, startOdo: 99800, endOdo: 100390, status: 'completed',
    },
    {
      code: 'BRLT-2026-0003',
      date: dateOffset(-35),
      v: v1Id, d: d1Id, type: 'own_load', cIdx: 3,
      load: 'Mancherial', unload: 'Warangal', mat: 'Parboiled Rice', qty: 20, unit: 'Tons',
      freight: 36000, adv: 18000, rem: 0, allow: 1800, startOdo: 145480, endOdo: 145810, status: 'completed',
    },
    {
      code: 'BRLT-2026-0004',
      date: dateOffset(-29),
      v: v2Id, d: d2Id, type: 'company_trip', cIdx: 2,
      load: 'Patancheru', unload: 'Nizamabad', mat: 'TMT Steel Rods', qty: 23, unit: 'Tons',
      freight: 39000, adv: 20000, rem: 0, allow: 1900, startOdo: 100390, endOdo: 100760, status: 'completed',
    },
    {
      code: 'BRLT-2026-0005',
      date: dateOffset(-20),
      v: v1Id, d: d1Id, type: 'company_trip', cIdx: 0,
      load: 'Miryalaguda', unload: 'Secunderabad', mat: 'OPC Cement', qty: 25, unit: 'Tons',
      freight: 44000, adv: 25000, rem: 0, allow: 2000, startOdo: 145810, endOdo: 146190, status: 'completed',
    },
    {
      code: 'BRLT-2026-0006',
      date: dateOffset(-14),
      v: v2Id, d: d2Id, type: 'own_load', cIdx: 4,
      load: 'Ramagundam', unload: 'Nizamabad', mat: 'Fly Ash Bricks', qty: 21, unit: 'Tons',
      freight: 34000, adv: 15000, rem: 19000, allow: 1600, startOdo: 100760, endOdo: 101120, status: 'payment_pending',
    },
    {
      code: 'BRLT-2026-0007',
      date: dateOffset(-10),
      v: v1Id, d: d1Id, type: 'company_trip', cIdx: 1,
      load: 'Karimnagar', unload: 'Visakhapatnam', mat: 'Granite Blocks', qty: 24, unit: 'Tons',
      freight: 72000, adv: 40000, rem: 0, allow: 3500, startOdo: 146190, endOdo: 147020, status: 'completed',
    },
    {
      code: 'BRLT-2026-0008',
      date: dateOffset(-6),
      v: v2Id, d: d2Id, type: 'company_trip', cIdx: 2,
      load: 'Hyderabad', unload: 'Adilabad', mat: 'Steel Coils', qty: 23, unit: 'Tons',
      freight: 51000, adv: 25000, rem: 26000, allow: 2400, startOdo: 101120, endOdo: 101650, status: 'delivered',
    },
    {
      code: 'BRLT-2026-0009',
      date: dateOffset(-3),
      v: v1Id, d: d1Id, type: 'own_load', cIdx: 3,
      load: 'Mancherial', unload: 'Hyderabad', mat: 'Paddy Bags', qty: 22, unit: 'Tons',
      freight: 41000, adv: 20000, rem: 21000, allow: 2100, startOdo: 147020, endOdo: 147560, status: 'payment_pending',
    },
    {
      code: 'BRLT-2026-0010',
      date: dateOffset(-1),
      v: v2Id, d: d2Id, type: 'company_trip', cIdx: 0,
      load: 'Kodad', unload: 'Khammam', mat: 'PPC Cement', qty: 24, unit: 'Tons',
      freight: 29000, adv: 15000, rem: 14000, allow: 1500, startOdo: 101650, endOdo: 101890, status: 'completed',
    },
    {
      code: 'BRLT-2026-0011',
      date: dateOffset(0),
      v: v1Id, d: d1Id, type: 'company_trip', cIdx: 2,
      load: 'Hyderabad', unload: 'Karimnagar', mat: 'TMT Steel', qty: 23, unit: 'Tons',
      freight: 33000, adv: 16000, rem: 17000, allow: 1700, startOdo: 147560, endOdo: null, status: 'in_transit',
    },
    {
      code: 'BRLT-2026-0012',
      date: dateOffset(0),
      v: v2Id, d: d2Id, type: 'own_load', cIdx: 4,
      load: 'Adilabad', unload: 'Nizamabad', mat: 'Crushed Aggregates', qty: 25, unit: 'Tons',
      freight: 28000, adv: 10000, rem: 18000, allow: 1400, startOdo: 101890, endOdo: null, status: 'loading',
    },
  ];

  const tripIds: number[] = [];
  for (const t of tripSeeds) {
    const cust = customerSeeds[t.cIdx];
    const dist = t.endOdo && t.startOdo ? t.endOdo - t.startOdo : null;
    const r = await query<{ id: number }>(
      `INSERT INTO trips (
        trip_code, trip_date, vehicle_id, driver_id, trip_type,
        customer_id, customer_name, company_name, customer_contact,
        loading_location, unloading_location, material, quantity, quantity_unit,
        freight_amount, advance_amount, remaining_payment, trip_allowance,
        start_odometer, end_odometer, distance_km, status, notes, is_demo, created_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,TRUE,$24
      ) RETURNING id`,
      [
        t.code, t.date, t.v, t.d, t.type,
        customerIds[t.cIdx], cust[0], cust[1], cust[2],
        t.load, t.unload, t.mat, t.qty, t.unit,
        t.freight, t.adv, t.rem, t.allow,
        t.startOdo, t.endOdo, dist, t.status,
        'DEMO SAMPLE RECORD — Replace with actual business trips',
        t.d === d1Id ? d1UserId : d2UserId,
      ]
    );
    tripIds.push(r.rows[0].id);
  }

  // 6. Sample private PDF receipts linked to trips
  const dieselPdf = await generateSamplePdfBuffer('Diesel Bill Receipt (DEMO)', [
    'Station: IndianOil Highway Fuel Point, Miryalaguda',
    'Vehicle: TS25T2139 (Lorry 1)',
    'Trip ID: BRLT-2026-0005',
    'Quantity: 110.00 Litres  |  Rate: Rs. 97.50 / L',
    'Total Amount: Rs. 10,725.00',
    'Payment Mode: Fuel Card / UPI',
  ]);
  const storedDiesel = await putPrivateFile(dieselPdf, 'application/pdf', 'TS25T2139_diesel_bill_demo.pdf', 'rcp');
  const rcpDieselRes = await query<{ id: number }>(
    `INSERT INTO trip_receipts (trip_id, vehicle_id, driver_id, category, original_filename, storage_key, storage_driver, mime_type, file_size_bytes, sha256_hash, notes, uploaded_by, is_demo)
     VALUES ($1,$2,$3,'diesel_bill','TS25T2139_diesel_bill_demo.pdf',$4,$5,'application/pdf',$6,$7,'Sample diesel bill', $8, TRUE)
     RETURNING id`,
    [tripIds[4], v1Id, d1Id, storedDiesel.storageKey, storedDiesel.storageDriver, storedDiesel.sizeBytes, storedDiesel.sha256, d1UserId]
  );

  const tollPdf = await generateSamplePdfBuffer('FASTag Toll Receipt (DEMO)', [
    'Toll Plaza: Panthangi Toll Plaza (NH-65)',
    'Vehicle: TS25T2139 (Lorry 1)',
    'Trip ID: BRLT-2026-0007',
    'Transaction ID: FTG-DEMO-900421',
    'Amount Deducted: Rs. 685.00',
  ]);
  const storedToll = await putPrivateFile(tollPdf, 'application/pdf', 'TS25T2139_fastag_panthangi_demo.pdf', 'rcp');
  await query(
    `INSERT INTO trip_receipts (trip_id, vehicle_id, driver_id, category, original_filename, storage_key, storage_driver, mime_type, file_size_bytes, sha256_hash, notes, uploaded_by, is_demo)
     VALUES ($1,$2,$3,'fastag_receipt','TS25T2139_fastag_panthangi_demo.pdf',$4,$5,'application/pdf',$6,$7,'Sample FASTag receipt', $8, TRUE)`,
    [tripIds[6], v1Id, d1Id, storedToll.storageKey, storedToll.storageDriver, storedToll.sizeBytes, storedToll.sha256, d1UserId]
  );

  const loadingPdf = await generateSamplePdfBuffer('Loading Slip Receipt (DEMO)', [
    'Location: Ramagundam Plant Gate #3',
    'Vehicle: TS20T2889 (Lorry 2)',
    'Trip ID: BRLT-2026-0006',
    'Material: Fly Ash Bricks  |  Quantity: 21 Tons',
    'Loading Charges Paid: Rs. 1,450.00',
  ]);
  const storedLoad = await putPrivateFile(loadingPdf, 'application/pdf', 'TS20T2889_loading_slip_demo.pdf', 'rcp');
  await query(
    `INSERT INTO trip_receipts (trip_id, vehicle_id, driver_id, category, original_filename, storage_key, storage_driver, mime_type, file_size_bytes, sha256_hash, notes, uploaded_by, is_demo)
     VALUES ($1,$2,$3,'loading_receipt','TS20T2889_loading_slip_demo.pdf',$4,$5,'application/pdf',$6,$7,'Sample loading receipt', $8, TRUE)`,
    [tripIds[5], v2Id, d2Id, storedLoad.storageKey, storedLoad.storageDriver, storedLoad.sizeBytes, storedLoad.sha256, d2UserId]
  );

  const repairPdf = await generateSamplePdfBuffer('Repair & Service Bill (DEMO)', [
    'Garage: Sri Venkateswara Heavy Motors, Karimnagar',
    'Vehicle: TS20T2889 (Lorry 2)',
    'Work: Brake liner replacement & greasing',
    'Total Bill: Rs. 8,400.00',
  ]);
  const storedRepair = await putPrivateFile(repairPdf, 'application/pdf', 'TS20T2889_repair_bill_demo.pdf', 'rcp');
  await query(
    `INSERT INTO trip_receipts (trip_id, vehicle_id, driver_id, category, original_filename, storage_key, storage_driver, mime_type, file_size_bytes, sha256_hash, notes, uploaded_by, is_demo)
     VALUES ($1,$2,$3,'repair_bill','TS20T2889_repair_bill_demo.pdf',$4,$5,'application/pdf',$6,$7,'Sample repair bill', $8, TRUE)`,
    [tripIds[7], v2Id, d2Id, storedRepair.storageKey, storedRepair.storageDriver, storedRepair.sizeBytes, storedRepair.sha256, d2UserId]
  );

  // 7. Fuel records (diesel)
  const fuelSeeds = [
    { d: dateOffset(-48), v: v1Id, dr: d1Id, st: 'HPCL Miryalaguda', l: 105, p: 97.2, odo: 145480, prev: 145100, t: tripIds[0] },
    { d: dateOffset(-42), v: v2Id, dr: d2Id, st: 'BPCL Karimnagar', l: 155, p: 97.4, odo: 100390, prev: 99800, t: tripIds[1] },
    { d: dateOffset(-35), v: v1Id, dr: d1Id, st: 'IOCL Mancherial', l: 92, p: 97.8, odo: 145810, prev: 145480, t: tripIds[2] },
    { d: dateOffset(-29), v: v2Id, dr: d2Id, st: 'HPCL Patancheru', l: 102, p: 97.5, odo: 100760, prev: 100390, t: tripIds[3] },
    { d: dateOffset(-20), v: v1Id, dr: d1Id, st: 'IOCL Highway Point', l: 110, p: 97.5, odo: 146190, prev: 145810, t: tripIds[4], rcp: rcpDieselRes.rows[0].id },
    { d: dateOffset(-14), v: v2Id, dr: d2Id, st: 'BPCL Ramagundam', l: 98, p: 97.9, odo: 101120, prev: 100760, t: tripIds[5] },
    { d: dateOffset(-10), v: v1Id, dr: d1Id, st: 'HPCL Rajahmundry', l: 215, p: 98.1, odo: 147020, prev: 146190, t: tripIds[6] },
    { d: dateOffset(-6), v: v2Id, dr: d2Id, st: 'IOCL Nirmal', l: 142, p: 97.6, odo: 101650, prev: 101120, t: tripIds[7] },
    { d: dateOffset(-3), v: v1Id, dr: d1Id, st: 'BPCL Karimnagar Bypass', l: 146, p: 97.7, odo: 147560, prev: 147020, t: tripIds[8] },
    { d: dateOffset(-1), v: v2Id, dr: d2Id, st: 'HPCL Kodad', l: 68, p: 97.8, odo: 101890, prev: 101650, t: tripIds[9] },
  ];
  for (const f of fuelSeeds) {
    const total = Number((f.l * f.p).toFixed(2));
    const km = f.odo - f.prev;
    const mileage = Number((km / f.l).toFixed(2));
    const costPerKm = Number((total / km).toFixed(2));
    await query(
      `INSERT INTO fuel_records
        (fuel_date, vehicle_id, driver_id, fuel_station, litres, price_per_litre, total_amount, odometer_reading, previous_odometer, km_travelled, mileage_kmpl, cost_per_km, trip_id, receipt_id, notes, entered_by, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'Demo fuel record',$15,TRUE)`,
      [f.d, f.v, f.dr, f.st, f.l, f.p, total, f.odo, f.prev, km, mileage, costPerKm, f.t, (f as any).rcp ?? null, ownerId]
    );
  }

  // 8. FASTag transactions
  const fastagSeeds = [
    { d: dateOffset(-48), v: v1Id, dr: d1Id, plaza: 'Panthangi Toll Plaza', route: 'Miryalaguda - Hyd', amt: 645, tx: 'FTG-DEMO-900101', t: tripIds[0], rec: 'matched' },
    { d: dateOffset(-42), v: v2Id, dr: d2Id, plaza: 'Korlapahad Toll Plaza', route: 'Karimnagar - VJA', amt: 890, tx: 'FTG-DEMO-900102', t: tripIds[1], rec: 'matched' },
    { d: dateOffset(-35), v: v1Id, dr: d1Id, plaza: 'Renikunta Toll Plaza', route: 'Mancherial - WGL', amt: 520, tx: 'FTG-DEMO-900103', t: tripIds[2], rec: 'matched' },
    { d: dateOffset(-29), v: v2Id, dr: d2Id, plaza: 'Manoharabad Toll Plaza', route: 'Patancheru - NZB', amt: 610, tx: 'FTG-DEMO-900104', t: tripIds[3], rec: 'matched' },
    { d: dateOffset(-20), v: v1Id, dr: d1Id, plaza: 'Guduru Toll Plaza', route: 'Miryalaguda - Sec', amt: 660, tx: 'FTG-DEMO-900105', t: tripIds[4], rec: 'matched' },
    { d: dateOffset(-14), v: v2Id, dr: d2Id, plaza: 'Indalwai Toll Plaza', route: 'Ramagundam - NZB', amt: 540, tx: 'FTG-DEMO-900106', t: tripIds[5], rec: 'matched' },
    { d: dateOffset(-10), v: v1Id, dr: d1Id, plaza: 'Krishnavaram Toll Plaza', route: 'Karimnagar - Vizag', amt: 1180, tx: 'FTG-DEMO-900107', t: tripIds[6], rec: 'matched' },
    { d: dateOffset(-6), v: v2Id, dr: d2Id, plaza: 'Pipalwada Toll Plaza', route: 'Hyd - Adilabad', amt: 775, tx: 'FTG-DEMO-900108', t: tripIds[7], rec: 'matched' },
    { d: dateOffset(-3), v: v1Id, dr: d1Id, plaza: 'Kompally ORR Plaza', route: 'Mancherial - Hyd', amt: 685, tx: 'FTG-DEMO-900109', t: tripIds[8], rec: 'unreconciled' },
    { d: dateOffset(-1), v: v2Id, dr: d2Id, plaza: 'Chillakallu Toll Plaza', route: 'Kodad - Khammam', amt: 430, tx: 'FTG-DEMO-900110', t: tripIds[9], rec: 'unreconciled' },
  ];
  for (const ft of fastagSeeds) {
    await query(
      `INSERT INTO fastag_transactions
        (transaction_date, vehicle_id, driver_id, toll_plaza_name, route, amount, transaction_id, trip_id, reconciliation_status, notes, entered_by, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Demo FASTag entry',$10,TRUE)`,
      [ft.d, ft.v, ft.dr, ft.plaza, ft.route, ft.amt, ft.tx, ft.t, ft.rec, ownerId]
    );
  }

  // 9. Salary records & payments
  const curMonth = monthKeyOffset(0);
  const prevMonth = monthKeyOffset(-1);

  const salSeeds = [
    { d: d1Id, v: v1Id, m: prevMonth, fixed: 22000, allow: 4000, inc: 2000, ded: 500, adv: 5000, paid: 22500 },
    { d: d2Id, v: v2Id, m: prevMonth, fixed: 21000, allow: 4700, inc: 1500, ded: 0, adv: 4000, paid: 23200 },
    { d: d1Id, v: v1Id, m: curMonth, fixed: 22000, allow: 5800, inc: 1500, ded: 0, adv: 8000, paid: 10000 },
    { d: d2Id, v: v2Id, m: curMonth, fixed: 21000, allow: 5300, inc: 1000, ded: 500, adv: 6000, paid: 8000 },
  ];
  for (const s of salSeeds) {
    const total = s.fixed + s.allow + s.inc - s.ded;
    const bal = total - s.adv - s.paid;
    const status = bal <= 0 ? 'paid' : s.adv + s.paid > 0 ? 'partial' : 'pending';
    const sr = await query<{ id: number }>(
      `INSERT INTO salary_records
        (driver_id, vehicle_id, salary_month, fixed_salary, trip_allowances, incentives, deductions, total_salary, advance_payments, amount_paid, outstanding_balance, status, notes, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'Demo salary record',TRUE)
       RETURNING id`,
      [s.d, s.v, s.m, s.fixed, s.allow, s.inc, s.ded, total, s.adv, s.paid, Math.max(0, bal), status]
    );
    await query(
      `INSERT INTO salary_payments (salary_record_id, driver_id, payment_date, payment_type, amount, payment_method, reference_number, notes, paid_by, is_demo)
       VALUES ($1,$2,$3,'advance',$4,'upi',$5,'Mid-month advance (DEMO)',$6,TRUE)`,
      [sr.rows[0].id, s.d, `${s.m}-10`, s.adv, `UPI-${s.m}-ADV-${s.d}`, ownerId]
    );
    await query(
      `INSERT INTO salary_payments (salary_record_id, driver_id, payment_date, payment_type, amount, payment_method, reference_number, notes, paid_by, is_demo)
       VALUES ($1,$2,$3,'salary',$4,'bank_transfer',$5,'Salary payout (DEMO)',$6,TRUE)`,
      [sr.rows[0].id, s.d, s.m === curMonth ? dateOffset(-2) : `${s.m}-28`, s.paid, `NEFT-${s.m}-SAL-${s.d}`, ownerId]
    );
  }

  // 10. Operating & Non-operating Expenses
  const expenseSeeds = [
    { d: dateOffset(-38), v: v1Id, dr: d1Id, cat: 'vehicle_maintenance', amt: 6200, pm: 'cash', desc: 'Oil filter & periodic greasing', op: true },
    { d: dateOffset(-18), v: v2Id, dr: d2Id, cat: 'vehicle_maintenance', amt: 8400, pm: 'upi', desc: 'Brake liner replacement & servicing', op: true },
    { d: dateOffset(-12), v: v1Id, dr: d1Id, cat: 'tyre_replacement', amt: 19500, pm: 'bank_transfer', desc: 'Rear left tyre replacement (Apollo)', op: true },
    { d: dateOffset(-9), v: v1Id, dr: d1Id, cat: 'parking', amt: 1200, pm: 'cash', desc: 'Visakhapatnam port parking', op: true },
    { d: dateOffset(-7), v: v2Id, dr: d2Id, cat: 'food_allowance', amt: 1800, pm: 'cash', desc: 'Highway food allowance', op: true },
    { d: dateOffset(-5), v: v2Id, dr: d2Id, cat: 'traffic_challans', amt: 1000, pm: 'upi', desc: 'Speed camera challan NH-44', op: true },
    { d: dateOffset(-15), v: v1Id, dr: null, cat: 'insurance', amt: 4500, pm: 'bank_transfer', desc: 'Monthly amortized insurance allocation', op: true },
    { d: dateOffset(-15), v: v2Id, dr: null, cat: 'road_tax', amt: 3200, pm: 'bank_transfer', desc: 'Quarterly road tax portion', op: true },
    { d: dateOffset(-4), v: v1Id, dr: null, cat: 'emi_principal', amt: 42000, pm: 'bank_transfer', desc: 'Monthly lorry loan EMI principal (non-operating)', op: false },
    { d: dateOffset(-4), v: v2Id, dr: null, cat: 'emi_principal', amt: 46000, pm: 'bank_transfer', desc: 'Monthly lorry loan EMI principal (non-operating)', op: false },
    { d: dateOffset(-2), v: v1Id, dr: null, cat: 'depreciation', amt: 18000, pm: 'other', desc: 'Monthly vehicle depreciation adjustment', op: false },
    { d: dateOffset(-2), v: v2Id, dr: null, cat: 'depreciation', amt: 20000, pm: 'other', desc: 'Monthly vehicle depreciation adjustment', op: false },
  ];
  for (const ex of expenseSeeds) {
    await query(
      `INSERT INTO expenses (expense_date, vehicle_id, driver_id, category, amount, payment_method, description, is_operating, entered_by, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)`,
      [ex.d, ex.v, ex.dr, ex.cat, ex.amt, ex.pm, ex.desc, ex.op, ownerId]
    );
  }

  // 11. Customer payments
  await query(
    `INSERT INTO customer_payments (customer_id, trip_id, payment_date, payment_type, amount, payment_method, reference_number, notes, recorded_by, is_demo)
     VALUES
       ($1, $2, $3, 'advance', 20000, 'bank_transfer', 'NEFT-DEC-01', 'Advance received (DEMO)', $11, TRUE),
       ($1, $2, $4, 'full', 22000, 'bank_transfer', 'NEFT-DEC-02', 'Final balance cleared (DEMO)', $11, TRUE),
       ($5, $6, $7, 'advance', 30000, 'upi', 'UPI-TGG-11', 'Advance received (DEMO)', $11, TRUE),
       ($5, $6, $8, 'full', 28000, 'bank_transfer', 'NEFT-TGG-12', 'Balance settled (DEMO)', $11, TRUE),
       ($9, $10, $4, 'partial', 15000, 'upi', 'UPI-NZB-01', 'Partial advance (DEMO)', $11, TRUE)`,
    [
      customerIds[0], tripIds[0], dateOffset(-48), dateOffset(-44),
      customerIds[1], tripIds[1], dateOffset(-42), dateOffset(-38),
      customerIds[4], tripIds[5], ownerId,
    ]
  );

  // 12. Vehicle Documents (with varied expiry dates so reminders trigger visibly!)
  const docSeeds = [
    { v: v1Id, type: 'rc', name: 'Registration Certificate (RC)', num: 'TS25T2139-RC', issue: '2022-04-15', exp: '2037-04-14' },
    { v: v1Id, type: 'insurance', name: 'Comprehensive Motor Insurance', num: 'INS-TS25-88412', issue: dateOffset(-360), exp: dateOffset(5) },
    { v: v1Id, type: 'national_permit', name: 'National Goods Permit', num: 'NP-TS-2025-4412', issue: dateOffset(-340), exp: dateOffset(24) },
    { v: v1Id, type: 'puc', name: 'Pollution Under Control (PUC)', num: 'PUC-25-9910', issue: dateOffset(-170), exp: dateOffset(12) },
    { v: v1Id, type: 'fitness_certificate', name: 'Fitness Certificate (FC)', num: 'FC-TS25-2139', issue: dateOffset(-200), exp: dateOffset(165) },
    { v: v2Id, type: 'rc', name: 'Registration Certificate (RC)', num: 'TS20T2889-RC', issue: '2023-01-20', exp: '2038-01-19' },
    { v: v2Id, type: 'insurance', name: 'Comprehensive Motor Insurance', num: 'INS-TS20-99210', issue: dateOffset(-120), exp: dateOffset(245) },
    { v: v2Id, type: 'state_permit', name: 'Telangana State Permit', num: 'SP-TS-2889', issue: dateOffset(-370), exp: dateOffset(-3) },
    { v: v2Id, type: 'road_tax', name: 'Quarterly Road Tax Receipt', num: 'TAX-TS20-Q4', issue: dateOffset(-75), exp: dateOffset(14) },
  ];
  for (const d of docSeeds) {
    await query(
      `INSERT INTO vehicle_documents (vehicle_id, doc_type, document_name, document_number, issue_date, expiry_date, notes, uploaded_by, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,'Demo vehicle document record',$7,TRUE)`,
      [d.v, d.type, d.name, d.num, d.issue, d.exp, ownerId]
    );
  }

  // 13. Maintenance Records
  await query(
    `INSERT INTO maintenance_records (vehicle_id, service_date, odometer_reading, work_performed, garage_name, garage_contact, repair_cost, next_service_date, next_service_odometer, notes, entered_by, is_demo)
     VALUES
       ($1, $3, 145200, 'Engine oil change, oil filter, air filter, wheel alignment', 'Lakshmi Ashok Leyland Service', '9848055112', 14200, $4, 155000, 'Routine 10,000 km service (DEMO)', $5, TRUE),
       ($2, $6, 101200, 'Front & rear brake liner replacement, hub greasing', 'Sri Venkateswara Heavy Motors', '9848066223', 8400, $7, 111000, 'Safety brake overhaul (DEMO)', $5, TRUE)`,
    [v1Id, v2Id, dateOffset(-38), dateOffset(8), ownerId, dateOffset(-18), dateOffset(42)]
  );

  // 14. Welcome notification & audit log
  await createNotification({
    type: 'system_welcome',
    titleEn: 'Demo Data Loaded — Bethu Ramesh Lorry Transport',
    titleTe: 'డెమో డేటా లోడ్ చేయబడింది — బెతు రమేష్ లారీ ట్రాన్స్‌పోర్ట్',
    messageEn: 'Sample trips, receipts, FASTag entries, diesel logs, and salaries are marked as DEMO for testing.',
    messageTe: 'పరీక్ష కోసం నమూనా ట్రిప్పులు, రసీదులు, ఫాస్టాగ్ ఎంట్రీలు, డీజిల్ లాగ్స్ మరియు జీతాలు DEMO గా గుర్తించబడ్డాయి.',
    severity: 'info',
    dedupeKey: 'system-welcome-demo',
  });

  await query(
    `INSERT INTO audit_logs (user_id, username, role, action, entity_type, summary, ip_address)
     VALUES ($1, 'owner', 'owner', 'SEED_DEMO_DATA', 'system', 'Initialized database with clearly-marked DEMO transport records', '127.0.0.1')`,
    [ownerId]
  );

  console.log('[Seed] Demonstration data created successfully.');
}

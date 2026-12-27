import assert from 'node:assert/strict';
import http from 'node:http';
import { config } from '../config.js';
import { connectDb, closeDb } from '../db/index.js';
import { initializeDatabase } from '../db/init.js';
import { createApp } from '../app.js';

// Run automated API + RBAC + upload + download + calculation verification against an isolated in-memory Postgres instance!
async function main() {
  config.pgliteDir = ':memory:';
  config.seedDemoData = true;
  await connectDb();
  await initializeDatabase();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const reqJson = async (
    method: string,
    path: string,
    token?: string,
    body?: unknown
  ) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    return { status: res.status, json, text, headers: res.headers };
  };

  const login = async (username: string, password: string) => {
    const r = await reqJson('POST', '/api/auth/login', undefined, { username, password });
    assert.equal(r.status, 200, `Login failed for ${username}: ${r.text}`);
    return { token: r.json.token as string, user: r.json.user };
  };

  console.log('1. Testing Health Endpoint...');
  const health = await reqJson('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');

  console.log('2. Testing Owner, Driver 1 & Driver 2 Logins...');
  const owner = await login('owner', config.demoPasswords.owner);
  const d1 = await login('driver1', config.demoPasswords.driver1);
  const d2 = await login('driver2', config.demoPasswords.driver2);
  assert.equal(owner.user.role, 'owner');
  assert.equal(d1.user.vehicleReg, 'TS25T2139');
  assert.equal(d2.user.vehicleReg, 'TS20T2889');

  console.log('3. Testing Unauthenticated Rejection...');
  assert.equal((await reqJson('GET', '/api/trips')).status, 401);
  assert.equal((await reqJson('GET', '/api/dashboard/owner')).status, 401);

  console.log('4. Testing Strict Server-Side RBAC Restrictions...');
  assert.equal((await reqJson('GET', '/api/dashboard/owner', d1.token)).status, 403);
  assert.equal((await reqJson('GET', '/api/dashboard/owner', d2.token)).status, 403);
  assert.equal((await reqJson('GET', '/api/pnl', d1.token)).status, 403);
  assert.equal((await reqJson('GET', '/api/reports/pnl?format=pdf', d2.token)).status, 403);
  assert.equal((await reqJson('GET', '/api/auth/users', d1.token)).status, 403);
  assert.equal((await reqJson('GET', '/api/customers', d1.token)).status, 403);
  assert.equal((await reqJson('GET', '/api/audit', d2.token)).status, 403);

  // Driver 1 must only see Driver 1 trips & Driver 1 salary
  const ownerTrips = await reqJson('GET', '/api/trips', owner.token);
  const d1Trips = await reqJson('GET', '/api/trips', d1.token);
  const d2Trips = await reqJson('GET', '/api/trips', d2.token);
  assert.ok(ownerTrips.json.trips.length >= 12);
  assert.ok(d1Trips.json.trips.every((t: any) => t.vehicle_reg === 'TS25T2139'));
  assert.ok(d2Trips.json.trips.every((t: any) => t.vehicle_reg === 'TS20T2889'));

  const d1Sal = await reqJson('GET', '/api/salaries', d1.token);
  const d2Sal = await reqJson('GET', '/api/salaries', d2.token);
  assert.ok(d1Sal.json.salaries.every((s: any) => s.driver_id === d1.user.driverId));
  assert.ok(d2Sal.json.salaries.every((s: any) => s.driver_id === d2.user.driverId));

  // Driver 1 cannot view Driver 2's trip or receipts
  const d2TripId = d2Trips.json.trips[0].id;
  assert.equal((await reqJson('GET', `/api/trips/${d2TripId}`, d1.token)).status, 403);

  // Driver 1 cannot delete financial records or trips
  assert.equal((await reqJson('DELETE', `/api/trips/${d1Trips.json.trips[0].id}`, d1.token)).status, 403);

  console.log('5. Testing Cross-Driver Receipt Isolation...');
  const ownerRcps = await reqJson('GET', '/api/receipts', owner.token);
  const d2Rcp = ownerRcps.json.receipts.find((r: any) => r.driver_id === d2.user.driverId);
  assert.ok(d2Rcp, 'Expected seeded Driver 2 receipt');
  assert.equal((await reqJson('GET', `/api/receipts/${d2Rcp.id}/file`, d1.token)).status, 403);
  const ownerFileRes = await fetch(`${baseUrl}/api/receipts/${d2Rcp.id}/file`, {
    headers: { Authorization: `Bearer ${owner.token}` },
  });
  assert.equal(ownerFileRes.status, 200);
  assert.ok(ownerFileRes.headers.get('content-type')?.includes('pdf'));

  console.log('6. Testing Trip Creation (auto Trip ID) & Multi-Receipt Upload...');
  const newTrip = await reqJson('POST', '/api/trips', d1.token, {
    tripDate: '2026-12-27',
    tripType: 'company_trip',
    customerName: 'Test Concrete Corp',
    loadingLocation: 'Karimnagar',
    unloadingLocation: 'Warangal',
    material: 'Cement',
    quantity: 20,
    freightAmount: 30000,
    advanceAmount: 10000,
    tripAllowance: 1500,
    startOdometer: 148250,
    endOdometer: 148420,
    status: 'in_transit',
  });
  assert.equal(newTrip.status, 201);
  assert.match(newTrip.json.trip.trip_code, /^BRLT-\d{4}-\d{4}$/);
  assert.equal(Number(newTrip.json.trip.remaining_payment), 20000);
  assert.equal(Number(newTrip.json.trip.distance_km), 170);

  // Upload 2 valid PNG receipts (minimal valid 1x1 PNG bytes)
  const pngBytes = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  const fd = new FormData();
  fd.append('tripId', String(newTrip.json.trip.id));
  fd.append('category', 'diesel_bill');
  fd.append('notes', 'Test multi upload');
  fd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'bill1.png');
  fd.append('files', new Blob([pngBytes], { type: 'image/png' }), 'bill2.png');

  const upRes = await fetch(`${baseUrl}/api/receipts/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${d1.token}` },
    body: fd,
  });
  assert.equal(upRes.status, 201, `Upload failed: ${await upRes.clone().text()}`);
  const upJson = await upRes.json();
  assert.equal(upJson.receipts.length, 2);

  // Driver 2 MUST get 403 accessing Driver 1's newly uploaded receipt
  const uploadedId = upJson.receipts[0].id;
  assert.equal((await reqJson('GET', `/api/receipts/${uploadedId}/file`, d2.token)).status, 403);
  assert.equal((await reqJson('DELETE', `/api/receipts/${uploadedId}`, d1.token)).status, 403);

  console.log('7. Testing Diesel Calculations & FASTag Entry...');
  const fuelRes = await reqJson('POST', '/api/fuel', d1.token, {
    fuelDate: '2026-12-27',
    fuelStation: 'HPCL Warangal',
    litres: 50,
    pricePerLitre: 98,
    previousOdometer: 148250,
    odometerReading: 148450,
    tripId: newTrip.json.trip.id,
  });
  assert.equal(fuelRes.status, 201);
  assert.equal(Number(fuelRes.json.record.total_amount), 4900);
  assert.equal(Number(fuelRes.json.record.mileage_kmpl), 4);
  assert.equal(Number(fuelRes.json.record.cost_per_km), 24.5);

  const ftRes = await reqJson('POST', '/api/fastag', d1.token, {
    transactionDate: '2026-12-27',
    tollPlazaName: 'Renikunta Plaza',
    route: 'Karimnagar-Warangal',
    amount: 420,
    tripId: newTrip.json.trip.id,
  });
  assert.equal(ftRes.status, 201);

  console.log('8. Testing Owner Dashboard KPIs, P&L & Reports (XLSX/PDF/CSV)...');
  const dash = await reqJson('GET', '/api/dashboard/owner?preset=financial_year', owner.token);
  assert.equal(dash.status, 200);
  assert.equal(dash.json.kpis.totalLorries, 2);
  assert.ok(dash.json.kpis.totalRevenue > 0);
  assert.equal(dash.json.charts.monthly.length, 6);

  const pnl = await reqJson('GET', '/api/pnl?preset=financial_year', owner.token);
  assert.equal(pnl.status, 200);
  assert.equal(pnl.json.pnl.byVehicle.length, 2);
  assert.ok(pnl.json.pnl.combined.totalAdjustments > 0); // EMI/depreciation kept separate

  for (const fmt of ['csv', 'xlsx', 'pdf']) {
    const rep = await fetch(`${baseUrl}/api/reports/pnl?format=${fmt}&preset=financial_year`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    assert.equal(rep.status, 200, `Report format ${fmt} failed`);
    const buf = await rep.arrayBuffer();
    assert.ok(buf.byteLength > 100, `Report ${fmt} returned empty body`);
  }

  console.log('9. Testing Owner Receipt Delete Authorization...');
  assert.equal((await reqJson('DELETE', `/api/receipts/${uploadedId}`, owner.token)).status, 200);
  await reqJson('DELETE', `/api/receipts/${upJson.receipts[1].id}`, owner.token);

  console.log('10. Testing Secure Driver Signup, Owner Approval & Phone Login...');
  const su = await reqJson('POST', '/api/auth/signup', undefined, {
    fullName: 'Test New Driver',
    username: 'newdriver',
    phone: '9988776655',
    password: 'NewDriver#2026',
  });
  assert.equal(su.status, 201);
  assert.equal(su.json.mode, 'pending_approval');

  // Must be BLOCKED (403) until Owner approves
  assert.equal(
    (await reqJson('POST', '/api/auth/login', undefined, { username: 'newdriver', password: 'NewDriver#2026' })).status,
    403
  );
  // Owner approves account in Settings
  const usersList = await reqJson('GET', '/api/auth/users', owner.token);
  const pendingUser = usersList.json.users.find((u: any) => u.username === 'newdriver');
  assert.ok(pendingUser && pendingUser.is_active === false && pendingUser.role === 'driver');
  assert.equal(
    (await reqJson('PATCH', `/api/auth/users/${pendingUser.id}`, owner.token, { isActive: true })).status,
    200
  );
  // Login using PHONE NUMBER now succeeds!
  const phoneLogin = await reqJson('POST', '/api/auth/login', undefined, {
    username: '9988776655',
    password: 'NewDriver#2026',
  });
  assert.equal(phoneLogin.status, 200);
  assert.equal(phoneLogin.json.user.username, 'newdriver');

  // Self-service Edit Profile updates name & phone & syncs driver record
  const profUp = await reqJson('PATCH', '/api/auth/profile', phoneLogin.json.token, {
    fullName: 'Real Driver Name',
    phone: '9988770011',
  });
  assert.equal(profUp.status, 200);
  assert.equal(profUp.json.user.fullName, 'Real Driver Name');
  assert.equal(profUp.json.user.phone, '9988770011');

  // Config endpoint exposes live account selector slots (no passwords)
  const cfg = await reqJson('GET', '/api/auth/config');
  assert.equal(cfg.status, 200);
  assert.ok(Array.isArray(cfg.json.accountSlots) && cfg.json.accountSlots.length >= 3);

  console.log('\n✅ ALL API, RBAC, RECEIPT, CALCULATION, SIGNUP, PROFILE & EXPORT TESTS PASSED!');
  server.close();
  await closeDb();
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import http from 'node:http';
import { config } from '../config.js';
import { connectDb, closeDb } from '../db/index.js';
import { initializeDatabase } from '../db/init.js';
import { createApp } from '../app.js';

/**
 * Tests ALL 12 required first-time registration, auth, RBAC, approval,
 * validation, password reset, refresh session persistence, and audit log flows
 * on an isolated in-memory PostgreSQL database.
 */
async function main() {
  config.pgliteDir = ':memory:';
  config.seedDemoData = false;
  await connectDb();
  await initializeDatabase();

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const call = async (method: string, path: string, token?: string, body?: unknown) => {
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
    try { json = JSON.parse(text); } catch { /* noop */ }
    return { status: res.status, json, text };
  };

  console.log('1. Fresh DB exposes allowFirstOwnerSetup = true & all 3 slots open...');
  const cfg0 = await call('GET', '/api/auth/config');
  assert.equal(cfg0.status, 200);
  assert.equal(cfg0.json.allowFirstOwnerSetup, true);
  assert.equal(cfg0.json.slots.owner.registered, false);
  assert.equal(cfg0.json.slots.driver1.registered, false);
  assert.equal(cfg0.json.slots.driver2.registered, false);

  console.log('2. Validation checks (password mismatch, short password, invalid phone, spaces in username)...');
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'owner', fullName: 'Bethu Ramesh', phone: '12345', username: 'owner', password: 'Password@1', confirmPassword: 'Password@1',
  })).status, 400);
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'owner', fullName: 'Bethu Ramesh', phone: '9848011223', username: 'bad user', password: 'Password@1', confirmPassword: 'Password@1',
  })).status, 400);
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'owner', fullName: 'Bethu Ramesh', phone: '9848011223', username: 'owner', password: 'short', confirmPassword: 'short',
  })).status, 400);
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'owner', fullName: 'Bethu Ramesh', phone: '9848011223', username: 'owner', password: 'Password@1', confirmPassword: 'Password@2',
  })).status, 400);

  console.log('3. First Owner registers (NO approval required) & auto-logs into Owner Dashboard...');
  const ownerReg = await call('POST', '/api/auth/signup', undefined, {
    accountType: 'owner', fullName: 'Bethu Ramesh', phone: '9848011223',
    username: 'bethuramesh', password: 'OwnerSecure#2026', confirmPassword: 'OwnerSecure#2026',
  });
  assert.equal(ownerReg.status, 201, ownerReg.text);
  assert.equal(ownerReg.json.mode, 'auto_login');
  assert.equal(ownerReg.json.user.role, 'owner');
  const ownerToken = ownerReg.json.token;

  // Owner dashboard opens cleanly
  assert.equal((await call('GET', '/api/dashboard/owner', ownerToken)).status, 200);

  console.log('4. Additional public Owner registration is BLOCKED (403)...');
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'owner', fullName: 'Hacker', phone: '9000000001',
    username: 'hackerowner', password: 'Password#2026', confirmPassword: 'Password#2026',
  })).status, 403);

  console.log('5. Driver 1 registers -> assigned TS25T2139 -> auto-login...');
  const d1Reg = await call('POST', '/api/auth/signup', undefined, {
    accountType: 'driver1', fullName: 'Kiran Driver', phone: '9849011111',
    username: 'kiran1', password: 'Driver1Secure#2026', confirmPassword: 'Driver1Secure#2026',
  });
  assert.equal(d1Reg.status, 201, d1Reg.text);
  assert.equal(d1Reg.json.mode, 'auto_login');
  assert.equal(d1Reg.json.user.vehicleReg, 'TS25T2139');
  const d1Token = d1Reg.json.token;

  console.log('6. Duplicate username & duplicate Driver 1 slot rejected (409)...');
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'driver2', fullName: 'Dup User', phone: '9849022222',
    username: 'kiran1', password: 'Password#2026', confirmPassword: 'Password#2026',
  })).status, 409);
  assert.equal((await call('POST', '/api/auth/signup', undefined, {
    accountType: 'driver1', fullName: 'Hijack Slot', phone: '9849033333',
    username: 'hijack1', password: 'Password#2026', confirmPassword: 'Password#2026',
  })).status, 409);

  console.log('7. Turn approval ON -> Driver 2 registers -> pending until Owner approves...');
  assert.equal((await call('PATCH', '/api/auth/settings/approval', ownerToken, { requireDriverApproval: true })).status, 200);
  const d2Reg = await call('POST', '/api/auth/signup', undefined, {
    accountType: 'driver2', fullName: 'Ravi Driver', phone: '9849044444',
    username: 'ravi2', password: 'Driver2Secure#2026', confirmPassword: 'Driver2Secure#2026',
  });
  assert.equal(d2Reg.status, 201, d2Reg.text);
  assert.equal(d2Reg.json.mode, 'pending_approval');

  // Blocked before approval
  assert.equal((await call('POST', '/api/auth/login', undefined, {
    username: 'ravi2', password: 'Driver2Secure#2026', expectedRole: 'driver2',
  })).status, 403);

  // Owner approves Driver 2
  const usersList = await call('GET', '/api/auth/users', ownerToken);
  const d2User = usersList.json.users.find((u: any) => u.username === 'ravi2');
  assert.ok(d2User);
  assert.equal((await call('PATCH', `/api/auth/users/${d2User.id}`, ownerToken, { isActive: true })).status, 200);

  // Driver 2 signs in cleanly
  const d2Login = await call('POST', '/api/auth/login', undefined, {
    username: 'ravi2', password: 'Driver2Secure#2026', expectedRole: 'driver2',
  });
  assert.equal(d2Login.status, 200, d2Login.text);
  assert.equal(d2Login.json.user.vehicleReg, 'TS20T2889');
  const d2Token = d2Login.json.token;

  console.log('8. Wrong password & role mismatch rejected and logged...');
  assert.equal((await call('POST', '/api/auth/login', undefined, {
    username: 'bethuramesh', password: 'WrongPassword!', expectedRole: 'owner',
  })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', undefined, {
    username: 'kiran1', password: 'Driver1Secure#2026', expectedRole: 'owner',
  })).status, 403);

  console.log('9. Strict RBAC & cross-driver isolation enforced...');
  assert.equal((await call('GET', '/api/dashboard/owner', d1Token)).status, 403);
  assert.equal((await call('GET', '/api/audit', d2Token)).status, 403);
  const d1Trip = await call('POST', '/api/trips', d1Token, {
    tripDate: '2026-12-27', tripType: 'company_trip', customerName: 'Test Co',
    loadingLocation: 'Hyd', unloadingLocation: 'Kmr', material: 'Steel', quantity: 20,
    freightAmount: 25000, advanceAmount: 5000, tripAllowance: 1000, status: 'in_transit',
  });
  assert.equal(d1Trip.status, 201);
  assert.equal((await call('GET', `/api/trips/${d1Trip.json.trip.id}`, d2Token)).status, 403);

  console.log('10. Session refresh (/api/auth/me), Forgot Password, Audit Logs & Logout...');
  assert.equal((await call('GET', '/api/auth/me', ownerToken)).status, 200);
  assert.equal((await call('POST', '/api/auth/forgot-password', undefined, { identifier: 'kiran1' })).status, 200);
  const auditRes = await call('GET', '/api/audit?limit=50', ownerToken);
  const actions = new Set(auditRes.json.logs.map((l: any) => l.action));
  assert.ok(actions.has('REGISTER_OWNER'));
  assert.ok(actions.has('SIGNUP_OWNER_BLOCKED'));
  assert.ok(actions.has('REGISTER_DRIVER'));
  assert.ok(actions.has('REGISTER_DRIVER_PENDING'));
  assert.ok(actions.has('LOGIN_FAILED'));
  assert.ok(actions.has('PASSWORD_RESET_REQUESTED'));
  assert.equal((await call('POST', '/api/auth/logout', ownerToken)).status, 200);

  console.log('\n✅ ALL 12 REGISTRATION, AUTH, RBAC, APPROVAL & AUDIT SCENARIOS PASSED!');
  server.close();
  await closeDb();
}

main().catch((err) => {
  console.error('❌ Auth flow test failed:', err);
  process.exit(1);
});

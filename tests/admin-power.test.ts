import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ensureSchema, type D1DatabaseLike, type D1PreparedStatementLike } from '../functions/lib/db.ts';
import { handleApiRequest, type EnvBindings } from '../functions/lib/router.ts';

function createMemoryD1() {
  const sqlite = new Database(':memory:');
  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return makeStmt(sql, values);
    },
    async first<T = Record<string, unknown>>() {
      const row = sqlite.prepare(sql).get(...params);
      return (row as T) ?? null;
    },
    async all<T = Record<string, unknown>>() {
      const rows = sqlite.prepare(sql).all(...params);
      return { results: rows as T[], success: true };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...params);
      return {
        success: true,
        meta: {
          changes: info.changes,
          last_row_id: Number(info.lastInsertRowid),
        },
      };
    },
  });

  const db: D1DatabaseLike = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(statements: D1PreparedStatementLike[]) {
      const out = [];
      for (const s of statements) out.push(await s.run());
      return out;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
    },
  };

  return { db, sqlite };
}

async function runTests() {
  const { db, sqlite } = createMemoryD1();
  await ensureSchema(db);

  const env: EnvBindings = {
    DB: db,
    JWT_SECRET: 'test_admin_power_secret_12345',
    OWNER_EMAIL: 'owner@example.com',
    ADMIN_PASSWORD: 'test_admin_password_999',
  };

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const call = (path: string, opts?: { method?: string; token?: string; body?: unknown }) => {
    const headers: Record<string, string> = {};
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    return handleApiRequest(
      new Request(`http://localhost${path}`, {
        method: opts?.method || 'GET',
        headers,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
      env
    );
  };

  await test('admin_audit_logs table auto-creates cleanly', async () => {
    const row = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'admin_audit_logs'")
      .get() as { name: string } | undefined;
    assert.equal(row?.name, 'admin_audit_logs');
  });

  await test('All Build 4 admin routes require admin auth (401)', async () => {
    const routes: Array<[string, string]> = [
      ['GET', '/api/admin/users/u1/details'],
      ['POST', '/api/admin/users/u1/grant-pro'],
      ['POST', '/api/admin/users/u1/revoke-pro'],
      ['POST', '/api/admin/links/l1/toggle'],
      ['DELETE', '/api/admin/links/l1'],
      ['POST', '/api/admin/products/p1/toggle'],
      ['DELETE', '/api/admin/products/p1'],
      ['GET', '/api/admin/audit-logs'],
    ];
    for (const [method, path] of routes) {
      const res = await call(path, { method });
      assert.equal(res.status, 401, `${method} ${path} should require admin auth`);
    }
  });

  // Register a creator, verify email, create a link and a secret-delivery product
  const regRes = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Power Test Creator',
      username: 'powercreator',
      email: 'powercreator@gmail.com',
      password: 'Password123',
      fingerprint: 'fp_power_test_1234',
    },
  });
  assert.equal(regRes.status, 201);
  const regData = (await regRes.json()) as { token: string; user: { id: string } };
  const userId = regData.user.id;
  const userToken = regData.token;
  sqlite.prepare('UPDATE users SET email_verified = 1, pending_balance_kobo = 50000 WHERE id = ?').run(userId);

  const linkRes = await call('/api/links', {
    method: 'POST',
    token: userToken,
    body: { title: 'My Test Link', url: 'https://example.com/creator-link' },
  });
  assert.equal(linkRes.status, 201);
  const { link } = (await linkRes.json()) as { link: { id: string } };

  const secretDeliveryUrl = 'https://secret-vault.example/SUPER-PRIVATE-DELIVERY-LINK-999';
  const prodRes = await call('/api/products', {
    method: 'POST',
    token: userToken,
    body: {
      title: 'Secret Ebook Pack',
      description: 'Premium guide',
      price_ngn: 2500,
      product_type: 'file',
      external_url: secretDeliveryUrl,
    },
  });
  assert.equal(prodRes.status, 201);
  const { product } = (await prodRes.json()) as { product: { id: string } };

  const loginRes = await call('/api/admin/login', {
    method: 'POST',
    body: { email: env.OWNER_EMAIL, password: env.ADMIN_PASSWORD },
  });
  assert.equal(loginRes.status, 200);
  const { token: adminToken } = (await loginRes.json()) as { token: string };

  await test('GET /api/admin/users/:id/details NEVER returns external_url or raw hashes', async () => {
    const res = await call(`/api/admin/users/${userId}/details`, { token: adminToken });
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(!raw.includes('external_url'), 'external_url key must never appear');
    assert.ok(!raw.includes(secretDeliveryUrl), 'secret delivery URL value must never leak');
    assert.ok(!raw.includes('fingerprint_hash'));
    assert.ok(!raw.includes('ip_hash'));
    assert.ok(!raw.includes('device_token_hash'));

    const data = JSON.parse(raw);
    assert.equal(data.links.length, 1);
    assert.equal(data.products.length, 1);
    assert.equal(data.products[0].title, 'Secret Ebook Pack');
    assert.equal(data.antiAbuse.email_verified, true);
  });

  await test('POST /api/admin/users/:id/grant-pro validates 1-365 days, extends active expiry, and revoke-pro clears it', async () => {
    const badLow = await call(`/api/admin/users/${userId}/grant-pro`, {
      method: 'POST',
      token: adminToken,
      body: { days: 0 },
    });
    assert.equal(badLow.status, 400);

    const badHigh = await call(`/api/admin/users/${userId}/grant-pro`, {
      method: 'POST',
      token: adminToken,
      body: { days: 400 },
    });
    assert.equal(badHigh.status, 400);

    const first = await call(`/api/admin/users/${userId}/grant-pro`, {
      method: 'POST',
      token: adminToken,
      body: { days: 30 },
    });
    assert.equal(first.status, 200);
    const firstData = (await first.json()) as { is_pro: boolean; pro_expires_at: string };
    assert.equal(firstData.is_pro, true);
    const exp1 = Date.parse(firstData.pro_expires_at);

    // Extending an active Pro adds from current expiry (not from now)
    const second = await call(`/api/admin/users/${userId}/grant-pro`, {
      method: 'POST',
      token: adminToken,
      body: { days: 10 },
    });
    assert.equal(second.status, 200);
    const secondData = (await second.json()) as { pro_expires_at: string };
    const exp2 = Date.parse(secondData.pro_expires_at);
    const diffDays = (exp2 - exp1) / (24 * 60 * 60 * 1000);
    assert.ok(Math.abs(diffDays - 10) < 0.01, `Expected +10d extension, got ${diffDays}`);

    const revoke = await call(`/api/admin/users/${userId}/revoke-pro`, {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(revoke.status, 200);
    const revokeData = (await revoke.json()) as { is_pro: boolean; pro_expires_at: string | null };
    assert.equal(revokeData.is_pro, false);
    assert.equal(revokeData.pro_expires_at, null);
  });

  await test('Link and product moderation toggle & delete work cleanly without exposing external_url', async () => {
    const lt = await call(`/api/admin/links/${link.id}/toggle`, { method: 'POST', token: adminToken });
    assert.equal(lt.status, 200);
    assert.equal(((await lt.json()) as { is_active: boolean }).is_active, false);

    const pt = await call(`/api/admin/products/${product.id}/toggle`, { method: 'POST', token: adminToken });
    assert.equal(pt.status, 200);
    const ptRaw = await pt.text();
    assert.ok(!ptRaw.includes('external_url'));
    assert.equal(JSON.parse(ptRaw).is_active, false);

    const dl = await call(`/api/admin/links/${link.id}`, { method: 'DELETE', token: adminToken });
    assert.equal(dl.status, 200);

    const dp = await call(`/api/admin/products/${product.id}`, { method: 'DELETE', token: adminToken });
    assert.equal(dp.status, 200);
  });

  await test('Sensitive admin actions write sanitized entries to admin_audit_logs', async () => {
    await call(`/api/admin/users/${userId}/toggle-block`, { method: 'POST', token: adminToken });
    await call(`/api/admin/users/${userId}/reset-abuse`, { method: 'POST', token: adminToken });
    await call('/api/admin/payouts/mark-paid', {
      method: 'POST',
      token: adminToken,
      body: { userIds: [userId] },
    });
    await call('/api/admin/ad-settings', {
      method: 'PUT',
      token: adminToken,
      body: { adsEnabled: true, adCode: '<script>console.log("SECRET_AD_BODY")</script>' },
    });

    const auditRes = await call('/api/admin/audit-logs', { token: adminToken });
    assert.equal(auditRes.status, 200);
    const raw = await auditRes.text();
    assert.ok(!raw.includes(secretDeliveryUrl), 'secret delivery URL must never appear in audit logs');
    assert.ok(!raw.includes('SECRET_AD_BODY'), 'raw ad code body must not be stored in audit logs');

    const { logs } = JSON.parse(raw) as { logs: Array<{ action: string }> };
    const actions = new Set(logs.map((l) => l.action));
    for (const expected of [
      'grant_pro',
      'revoke_pro',
      'hide_link',
      'delete_link',
      'hide_product',
      'delete_product',
      'block_user',
      'reset_user_abuse',
      'mark_payouts_paid',
      'update_ad_settings',
    ]) {
      assert.ok(actions.has(expected), `Expected audit action "${expected}"`);
    }
  });

  console.log(`\nALL ${passed} ADMIN-POWER TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});

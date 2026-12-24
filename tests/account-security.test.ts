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
    JWT_SECRET: 'test_account_security_secret_12345',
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

  await test('notifications table and new users/products columns auto-create cleanly', async () => {
    const tableRow = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notifications'")
      .get() as { name: string } | undefined;
    assert.equal(tableRow?.name, 'notifications');

    const userCols = new Set(
      (sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    assert.ok(userCols.has('tips_enabled'), 'users.tips_enabled missing');
    assert.ok(userCols.has('min_tip_ngn'), 'users.min_tip_ngn missing');

    const prodCols = new Set(
      (sqlite.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    assert.ok(prodCols.has('position'), 'products.position missing');
  });

  await test('Build 6 protected routes require authentication (401)', async () => {
    const protectedRoutes: Array<[string, string]> = [
      ['POST', '/api/auth/change-password'],
      ['DELETE', '/api/account'],
      ['GET', '/api/pro/history'],
      ['GET', '/api/notifications'],
      ['POST', '/api/notifications/mark-read'],
      ['PUT', '/api/products/reorder'],
      ['PUT', '/api/admin/announcement'],
    ];
    for (const [method, path] of protectedRoutes) {
      const res = await call(path, { method });
      assert.equal(res.status, 401, `${method} ${path} should return 401 without auth`);
    }
  });

  // Register User A and User B
  const regA = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Creator Alpha',
      username: 'creatoralpha',
      email: 'alpha@gmail.com',
      password: 'AlphaPassword1',
      fingerprint: 'fp_alpha_test_0001',
    },
  });
  assert.equal(regA.status, 201);
  const dataA = (await regA.json()) as { token: string; user: { id: string } };
  const userAId = dataA.user.id;
  const tokenA = dataA.token;

  const regB = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Creator Beta',
      username: 'creatorbeta',
      email: 'beta@gmail.com',
      password: 'BetaPassword1',
      fingerprint: 'fp_beta_test_0002',
    },
  });
  assert.equal(regB.status, 201);
  const dataB = (await regB.json()) as { token: string; user: { id: string } };
  const userBId = dataB.user.id;
  const tokenB = dataB.token;

  sqlite.prepare('UPDATE users SET email_verified = 1, pending_balance_kobo = 25000 WHERE id = ?').run(userAId);
  sqlite.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userBId);

  const adminLogin = await call('/api/admin/login', {
    method: 'POST',
    body: { email: env.OWNER_EMAIL, password: env.ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  const { token: adminToken } = (await adminLogin.json()) as { token: string };

  await test('POST /api/auth/change-password validates inputs and updates PBKDF2 hash', async () => {
    const wrongCurrent = await call('/api/auth/change-password', {
      method: 'POST',
      token: tokenA,
      body: { currentPassword: 'WrongPassword', newPassword: 'NewAlphaPassword2', confirmPassword: 'NewAlphaPassword2' },
    });
    assert.equal(wrongCurrent.status, 400);

    const tooShort = await call('/api/auth/change-password', {
      method: 'POST',
      token: tokenA,
      body: { currentPassword: 'AlphaPassword1', newPassword: 'short', confirmPassword: 'short' },
    });
    assert.equal(tooShort.status, 400);

    const mismatch = await call('/api/auth/change-password', {
      method: 'POST',
      token: tokenA,
      body: { currentPassword: 'AlphaPassword1', newPassword: 'NewAlphaPassword2', confirmPassword: 'DifferentPassword2' },
    });
    assert.equal(mismatch.status, 400);

    const sameAsOld = await call('/api/auth/change-password', {
      method: 'POST',
      token: tokenA,
      body: { currentPassword: 'AlphaPassword1', newPassword: 'AlphaPassword1', confirmPassword: 'AlphaPassword1' },
    });
    assert.equal(sameAsOld.status, 400);

    // Seed an active password reset row and verify it gets invalidated
    sqlite
      .prepare(
        `INSERT INTO password_resets (id, user_id, email, code_hash, attempts, used, expires_at, created_at)
         VALUES ('pr_test_1', ?, 'alpha@gmail.com', 'hash_abc', 0, 0, ?, ?)`
      )
      .run(userAId, new Date(Date.now() + 600000).toISOString(), new Date().toISOString());

    const okRes = await call('/api/auth/change-password', {
      method: 'POST',
      token: tokenA,
      body: { currentPassword: 'AlphaPassword1', newPassword: 'NewAlphaPassword2', confirmPassword: 'NewAlphaPassword2' },
    });
    assert.equal(okRes.status, 200);

    const resetRow = sqlite.prepare('SELECT used FROM password_resets WHERE id = ?').get('pr_test_1') as { used: number };
    assert.equal(resetRow.used, 1);

    const oldLogin = await call('/api/auth/login', {
      method: 'POST',
      body: { email: 'alpha@gmail.com', password: 'AlphaPassword1' },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await call('/api/auth/login', {
      method: 'POST',
      body: { email: 'alpha@gmail.com', password: 'NewAlphaPassword2' },
    });
    assert.equal(newLogin.status, 200);
  });

  await test('PUT /api/profile updates tips_enabled and min_tip_ngn; public profile exposes both', async () => {
    const updateRes = await call('/api/profile', {
      method: 'PUT',
      token: tokenA,
      body: { tips_enabled: false, min_tip_ngn: 500 },
    });
    assert.equal(updateRes.status, 200);
    const updated = (await updateRes.json()) as { user: { tips_enabled: boolean; min_tip_ngn: number } };
    assert.equal(updated.user.tips_enabled, false);
    assert.equal(updated.user.min_tip_ngn, 500);

    const pubRes = await call('/api/public/profile/creatoralpha');
    assert.equal(pubRes.status, 200);
    const pub = (await pubRes.json()) as { profile: { tips_enabled: boolean; min_tip_ngn: number } };
    assert.equal(pub.profile.tips_enabled, false);
    assert.equal(pub.profile.min_tip_ngn, 500);
  });

  await test('PUT /api/products/reorder reorders caller products only and reflects on public profile', async () => {
    const p1Res = await call('/api/products', {
      method: 'POST',
      token: tokenA,
      body: { title: 'First Item', description: 'One', price_ngn: 1000, product_type: 'file', external_url: 'https://example.com/1' },
    });
    const p2Res = await call('/api/products', {
      method: 'POST',
      token: tokenA,
      body: { title: 'Second Item', description: 'Two', price_ngn: 2000, product_type: 'file', external_url: 'https://example.com/2' },
    });
    const pBRes = await call('/api/products', {
      method: 'POST',
      token: tokenB,
      body: { title: 'Beta Item', description: 'B', price_ngn: 1500, product_type: 'file', external_url: 'https://example.com/b' },
    });
    assert.equal(p1Res.status, 201);
    assert.equal(p2Res.status, 201);
    assert.equal(pBRes.status, 201);

    const p1Id = ((await p1Res.json()) as { product: { id: string } }).product.id;
    const p2Id = ((await p2Res.json()) as { product: { id: string } }).product.id;
    const pBId = ((await pBRes.json()) as { product: { id: string } }).product.id;

    // Attempt to reorder p2 before p1 and slip in Beta's product id
    const reorderRes = await call('/api/products/reorder', {
      method: 'PUT',
      token: tokenA,
      body: { orderedIds: [pBId, p2Id, p1Id] },
    });
    assert.equal(reorderRes.status, 200);
    const reordered = (await reorderRes.json()) as { products: Array<{ id: string; title: string; position: number }> };
    assert.equal(reordered.products[0].id, p2Id);
    assert.equal(reordered.products[1].id, p1Id);

    // Beta's product position must remain untouched at 0 (Wait: pBId was index 0 in the spoofed list, so use p1/p2/pB test via checking another index)
    const reorderRes2 = await call('/api/products/reorder', {
      method: 'PUT',
      token: tokenA,
      body: { orderedIds: [p2Id, p1Id, pBId] },
    });
    assert.equal(reorderRes2.status, 200);
    const betaRow = sqlite.prepare('SELECT position FROM products WHERE id = ?').get(pBId) as { position: number };
    assert.equal(betaRow.position, 0, 'User A must not alter User B product position');

    const pubRes = await call('/api/public/profile/creatoralpha');
    const pub = (await pubRes.json()) as { products: Array<{ id: string; title: string }> };
    assert.equal(pub.products[0].id, p2Id);
    assert.equal(pub.products[1].id, p1Id);
  });

  await test('GET /api/pro/history returns caller own pro_payments only', async () => {
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 30 * 86400000).toISOString();
    sqlite
      .prepare(
        `INSERT INTO pro_payments (id, user_id, username, amount_kobo, paystack_reference, expires_at, created_at)
         VALUES ('pp_a1', ?, 'creatoralpha', 150000, 'ref_alpha_1', ?, ?)`
      )
      .run(userAId, expIso, nowIso);
    sqlite
      .prepare(
        `INSERT INTO pro_payments (id, user_id, username, amount_kobo, paystack_reference, expires_at, created_at)
         VALUES ('pp_b1', ?, 'creatorbeta', 150000, 'ref_beta_1', ?, ?)`
      )
      .run(userBId, expIso, nowIso);

    const histA = await call('/api/pro/history', { token: tokenA });
    assert.equal(histA.status, 200);
    const jsonA = (await histA.json()) as { payments: Array<{ id: string; paystack_reference: string }> };
    assert.equal(jsonA.payments.length, 1);
    assert.equal(jsonA.payments[0].paystack_reference, 'ref_alpha_1');
  });

  await test('Notifications created on grant-pro & mark-paid; mark-read enforces ownership', async () => {
    const grantRes = await call(`/api/admin/users/${userAId}/grant-pro`, {
      method: 'POST',
      token: adminToken,
      body: { days: 14 },
    });
    assert.equal(grantRes.status, 200);

    const payoutRes = await call('/api/admin/payouts/mark-paid', {
      method: 'POST',
      token: adminToken,
      body: { userIds: [userAId] },
    });
    assert.equal(payoutRes.status, 200);

    const listA = await call('/api/notifications', { token: tokenA });
    assert.equal(listA.status, 200);
    const notifA = (await listA.json()) as {
      notifications: Array<{ id: string; kind: string; is_read: boolean }>;
      unreadCount: number;
    };
    assert.ok(notifA.notifications.length >= 2, 'Expected pro and payout notifications');
    assert.equal(notifA.unreadCount, notifA.notifications.length);
    const kinds = new Set(notifA.notifications.map((n) => n.kind));
    assert.ok(kinds.has('pro'));
    assert.ok(kinds.has('payout'));

    // User B tries to mark User A's notification as read -> must not affect User A
    const firstId = notifA.notifications[0].id;
    await call('/api/notifications/mark-read', {
      method: 'POST',
      token: tokenB,
      body: { ids: [firstId] },
    });
    const stillUnread = sqlite.prepare('SELECT is_read FROM notifications WHERE id = ?').get(firstId) as { is_read: number };
    assert.equal(stillUnread.is_read, 0, 'User B must not mark User A notification as read');

    // User A marks all read
    const markAll = await call('/api/notifications/mark-read', {
      method: 'POST',
      token: tokenA,
      body: {},
    });
    assert.equal(markAll.status, 200);
    const listAAfter = (await (await call('/api/notifications', { token: tokenA })).json()) as { unreadCount: number };
    assert.equal(listAAfter.unreadCount, 0);
  });

  await test('GET /api/announcement and PUT /api/admin/announcement validate and persist', async () => {
    const tooLong = await call('/api/admin/announcement', {
      method: 'PUT',
      token: adminToken,
      body: { enabled: true, message: 'x'.repeat(401), tone: 'info' },
    });
    assert.equal(tooLong.status, 400);

    const saveRes = await call('/api/admin/announcement', {
      method: 'PUT',
      token: adminToken,
      body: { enabled: true, message: 'Scheduled maintenance tonight at 11pm WAT.', tone: 'warning' },
    });
    assert.equal(saveRes.status, 200);

    const pubGet = await call('/api/announcement');
    assert.equal(pubGet.status, 200);
    const ann = (await pubGet.json()) as { enabled: boolean; message: string; tone: string };
    assert.equal(ann.enabled, true);
    assert.equal(ann.message, 'Scheduled maintenance tonight at 11pm WAT.');
    assert.equal(ann.tone, 'warning');
  });

  await test('DELETE /api/account verifies password, removes personal data, preserves device_tokens and accounting history', async () => {
    const nowIso = new Date().toISOString();
    // Seed personal + device + accounting rows for User A
    sqlite
      .prepare(`INSERT INTO links (id, user_id, title, url, platform, is_active, position, clicks, created_at) VALUES ('lnk_a1', ?, 'L1', 'https://example.com', 'website', 1, 0, 0, ?)`)
      .run(userAId, nowIso);
    sqlite
      .prepare(`INSERT INTO email_verifications (id, user_id, email, code_hash, attempts, used, expires_at, created_at) VALUES ('ev_a1', ?, 'alpha@gmail.com', 'h', 0, 0, ?, ?)`)
      .run(userAId, nowIso, nowIso);
    sqlite
      .prepare(`INSERT INTO abuse_events (id, user_id, event_type, score_delta, score_after, reason, created_at) VALUES ('ae_a1', ?, 'test', 5, 5, 'test reason', ?)`)
      .run(userAId, nowIso);
    sqlite
      .prepare(`INSERT INTO device_tokens (token_hash, first_user_id, last_user_id, created_at, last_seen_at) VALUES ('dev_hash_keep_a', ?, ?, ?, ?)`)
      .run(userAId, userAId, nowIso, nowIso);
    sqlite
      .prepare(`INSERT INTO tips (id, to_user_id, to_username, from_name, from_email, message, amount_kobo, commission_kobo, net_kobo, paystack_reference, status, created_at) VALUES ('tip_keep_a', ?, 'creatoralpha', 'Fan', 'fan@example.com', 'Nice', 100000, 10000, 90000, 'tip_ref_keep_a', 'success', ?)`)
      .run(userAId, nowIso);
    sqlite
      .prepare(`INSERT INTO product_sales (id, product_id, product_title, product_type, seller_id, seller_username, buyer_email, amount_kobo, commission_kobo, net_kobo, paystack_reference, status, created_at) VALUES ('sale_keep_a', 'p_x', 'Guide', 'file', ?, 'creatoralpha', 'buyer@example.com', 200000, 20000, 180000, 'sale_ref_keep_a', 'success', ?)`)
      .run(userAId, nowIso);

    // Wrong password rejected (403)
    const badDel = await call('/api/account', {
      method: 'DELETE',
      token: tokenA,
      body: { password: 'WrongPassword99' },
    });
    assert.equal(badDel.status, 403);
    assert.ok(sqlite.prepare('SELECT id FROM users WHERE id = ?').get(userAId), 'User A must still exist');

    // Correct (updated) password deletes User A cleanly
    const goodDel = await call('/api/account', {
      method: 'DELETE',
      token: tokenA,
      body: { password: 'NewAlphaPassword2' },
    });
    assert.equal(goodDel.status, 200);
    assert.equal(((await goodDel.json()) as { deleted: boolean }).deleted, true);

    // Personal rows removed
    assert.equal(sqlite.prepare('SELECT id FROM users WHERE id = ?').get(userAId), undefined);
    assert.equal(sqlite.prepare('SELECT id FROM links WHERE user_id = ?').get(userAId), undefined);
    assert.equal(sqlite.prepare('SELECT id FROM products WHERE user_id = ?').get(userAId), undefined);
    assert.equal(sqlite.prepare('SELECT id FROM notifications WHERE user_id = ?').get(userAId), undefined);
    assert.equal(sqlite.prepare('SELECT id FROM password_resets WHERE user_id = ?').get(userAId), undefined);
    assert.equal(sqlite.prepare('SELECT id FROM email_verifications WHERE user_id = ?').get(userAId), undefined);
    assert.equal(sqlite.prepare('SELECT id FROM abuse_events WHERE user_id = ?').get(userAId), undefined);

    // User B untouched
    assert.ok(sqlite.prepare('SELECT id FROM users WHERE id = ?').get(userBId), 'User B must remain untouched');

    // Device token + accounting history preserved
    assert.ok(sqlite.prepare('SELECT token_hash FROM device_tokens WHERE token_hash = ?').get('dev_hash_keep_a'));
    assert.ok(sqlite.prepare('SELECT id FROM tips WHERE id = ?').get('tip_keep_a'));
    assert.ok(sqlite.prepare('SELECT id FROM product_sales WHERE id = ?').get('sale_keep_a'));
    assert.ok(sqlite.prepare('SELECT id FROM pro_payments WHERE id = ?').get('pp_a1'));
    assert.ok(sqlite.prepare('SELECT id FROM payouts WHERE user_id = ?').get(userAId));
  });

  console.log(`\nALL ${passed} ACCOUNT-SECURITY TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});

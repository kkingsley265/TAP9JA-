import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { sha256Hex } from '../functions/lib/crypto.ts';
import { ensureSchema, type D1DatabaseLike, type D1PreparedStatementLike } from '../functions/lib/db.ts';
import { handleApiRequest, type EnvBindings } from '../functions/lib/router.ts';

function createMemoryD1(): { db: D1DatabaseLike; sqlite: Database.Database } {
  const sqlite = new Database(':memory:');
  function makeStatement(query: string, boundArgs: unknown[] = []): D1PreparedStatementLike {
    return {
      bind(...values: unknown[]) {
        return makeStatement(query, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const row = sqlite.prepare(query).get(...boundArgs) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
        const rows = sqlite.prepare(query).all(...boundArgs) as T[];
        return { results: rows };
      },
      async run() {
        const info = sqlite.prepare(query).run(...boundArgs);
        return { success: true, meta: { changes: info.changes } };
      },
    };
  }

  return {
    sqlite,
    db: {
      prepare(query: string) {
        return makeStatement(query);
      },
    },
  };
}

function makeEnv(db: D1DatabaseLike): EnvBindings {
  return {
    DB: db,
    JWT_SECRET: 'test-jwt-secret-key-for-automated-checks-123456',
    OWNER_EMAIL: 'owner@example-test.com',
    ADMIN_PASSWORD: 'TestAdminPassword!2026',
    PAYSTACK_PUBLIC_KEY: 'pk_test_dummy',
    PAYSTACK_SECRET_KEY: 'sk_test_dummy',
    PRO_PRICE: '1000',
    RESEND_API_KEY: '',
    RESEND_FROM_EMAIL: 'no-reply@tap9ja.com.ng',
  };
}

async function callApi(
  env: EnvBindings,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    ip?: string;
  } = {}
): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
  if (options.ip) headers.set('CF-Connecting-IP', options.ip);

  const req = new Request(`http://localhost:3000${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res = await handleApiRequest(req, env);
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function seedAndVerifyEmail(sqlite: Database.Database, env: EnvBindings, userId: string, token: string) {
  const row = sqlite
    .prepare('SELECT id FROM email_verifications WHERE user_id = ? AND used = 0 ORDER BY created_at DESC LIMIT 1')
    .get(userId) as { id: string } | undefined;
  assert.ok(row, 'expected pending email verification row');
  const code = '654321';
  const hash = await sha256Hex(`${row.id}:${code}`);
  sqlite.prepare('UPDATE email_verifications SET code_hash = ? WHERE id = ?').run(hash, row.id);

  // Wrong code must fail
  const badRes = await callApi(env, '/api/auth/verify-email', {
    method: 'POST',
    token,
    body: { code: '000000' },
  });
  assert.equal(badRes.status, 400);

  // Correct code succeeds once
  const okRes = await callApi(env, '/api/auth/verify-email', {
    method: 'POST',
    token,
    body: { code },
  });
  assert.equal(okRes.status, 200);
  const userObj = okRes.data.user as Record<string, unknown>;
  assert.equal(userObj.email_verified, true);
}

function assertNoSensitiveUserFields(userObj: Record<string, unknown>) {
  assert.equal('fingerprint_hash' in userObj, false, 'fingerprint_hash must never leak');
  assert.equal('ip_hash' in userObj, false, 'ip_hash must never leak');
  assert.equal('device_token_hash' in userObj, false, 'device_token_hash must never leak');
  assert.equal('password_hash' in userObj, false, 'password_hash must never leak');
  assert.equal('abuse_reasons' in userObj, false, 'abuse_reasons must never leak');
}

async function runTests() {
  const passed: string[] = [];
  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed.push(name);
    console.log(`PASS: ${name}`);
  };

  await check('1. Existing legacy users stay verified and keep working (5 free links)', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    // Create minimal pre-migration users table (no anti-abuse columns)
    sqlite.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        bio TEXT DEFAULT '',
        avatar_url TEXT DEFAULT '',
        youtube_url TEXT DEFAULT '',
        spotify_url TEXT DEFAULT '',
        whatsapp_number TEXT DEFAULT '',
        bank_code TEXT DEFAULT '',
        bank_name TEXT DEFAULT '',
        account_number TEXT DEFAULT '',
        account_name TEXT DEFAULT '',
        is_pro INTEGER DEFAULT 0,
        pro_expires_at TEXT,
        pending_balance_kobo INTEGER DEFAULT 0,
        total_earnings_kobo INTEGER DEFAULT 0,
        total_views INTEGER DEFAULT 0,
        is_blocked INTEGER DEFAULT 0,
        payout_requested_at TEXT,
        created_at TEXT NOT NULL
      );
    `);

    const { hashPassword } = await import('../functions/lib/crypto.ts');
    const oldPw = await hashPassword('LegacyPass123');
    sqlite
      .prepare('INSERT INTO users (id, username, email, password_hash, name, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('legacy_1', 'legacycreator', 'legacy@gmail.com', oldPw, 'Legacy Creator', '2025-01-01T00:00:00.000Z');

    await ensureSchema(db);

    const loginRes = await callApi(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'legacy@gmail.com', password: 'LegacyPass123' },
      ip: '102.89.1.10',
    });
    assert.equal(loginRes.status, 200);
    const legacyUser = loginRes.data.user as Record<string, unknown>;
    assert.equal(legacyUser.email_verified, true);
    assert.equal(legacyUser.account_status, 'normal');
    assert.equal(legacyUser.free_link_limit, 5);
    assertNoSensitiveUserFields(legacyUser);

    const token = String(loginRes.data.token);
    for (let i = 1; i <= 5; i++) {
      const r = await callApi(env, '/api/links', {
        method: 'POST',
        token,
        body: { title: `Legacy Link ${i}`, url: `https://example-legacy.com/p/${i}` },
      });
      assert.equal(r.status, 201);
    }
    const r6 = await callApi(env, '/api/links', {
      method: 'POST',
      token,
      body: { title: 'Legacy Link 6', url: 'https://example-legacy.com/p/6' },
    });
    assert.equal(r6.status, 403);
    assert.equal(r6.data.code, 'FREE_LIMIT_REACHED');
  });

  await check('2. Normal new user requires email verification, then gets full 5 free links (6th blocked)', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    const reg = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '102.89.10.1',
      body: {
        name: 'Ada Obi',
        username: 'adaobi',
        email: 'ada.obi@gmail.com',
        password: 'StrongPassword1',
        fingerprint: 'fp_device_alpha_1111111111',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal('code' in reg.data, false, 'verification code must never be returned in API response');
    const regUser = reg.data.user as Record<string, unknown>;
    const token = String(reg.data.token);
    assert.equal(regUser.email_verified, false);
    assert.equal(regUser.account_status, 'normal');
    assert.equal(regUser.free_link_limit, 5);
    assert.ok(typeof reg.data.deviceToken === 'string' && reg.data.deviceToken.length >= 32);
    assertNoSensitiveUserFields(regUser);

    // Blocked before email verification
    const unverifiedAdd = await callApi(env, '/api/links', {
      method: 'POST',
      token,
      body: { title: 'My Music', url: 'https://example-ada.com/music' },
    });
    assert.equal(unverifiedAdd.status, 403);
    assert.equal(unverifiedAdd.data.code, 'EMAIL_NOT_VERIFIED');

    // Verify email with hashed code
    await seedAndVerifyEmail(sqlite, env, String(regUser.id), token);

    // Can now add all 5 links (even immediately after registering)
    for (let i = 1; i <= 5; i++) {
      const addRes = await callApi(env, '/api/links', {
        method: 'POST',
        token,
        body: { title: `Ada Link ${i}`, url: `https://example-ada.com/item/${i}` },
      });
      assert.equal(addRes.status, 201);
    }

    // 6th link blocked
    const add6 = await callApi(env, '/api/links', {
      method: 'POST',
      token,
      body: { title: 'Ada Link 6', url: 'https://example-ada.com/item/6' },
    });
    assert.equal(add6.status, 403);
    assert.equal(add6.data.code, 'FREE_LIMIT_REACHED');
  });

  await check('3. 2nd account with same device fingerprint is restricted & cannot add link via API', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    const acc1 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '102.89.20.1',
      body: {
        name: 'First Creator',
        username: 'chukaone',
        email: 'chukaone@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_shared_phone_9999999',
      },
    });
    assert.equal(acc1.status, 201);

    const acc2 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '197.210.55.9', // different IP
      body: {
        name: 'Second Creator',
        username: 'bobbyfresh',
        email: 'bobbyfresh@yahoo.com',
        password: 'Password123',
        fingerprint: 'fp_shared_phone_9999999', // same fingerprint
      },
    });
    assert.equal(acc2.status, 201);
    const u2 = acc2.data.user as Record<string, unknown>;
    const t2 = String(acc2.data.token);
    assert.equal(u2.account_status, 'restricted');
    assert.equal(u2.free_link_limit, 0);
    assert.ok(Number(u2.abuse_score) >= 60);

    // Even after verifying email, backend still blocks adding links!
    await seedAndVerifyEmail(sqlite, env, String(u2.id), t2);
    const blocked = await callApi(env, '/api/links', {
      method: 'POST',
      token: t2,
      body: { title: 'Blocked Link', url: 'https://bobbyfresh.example/shop' },
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'ACCOUNT_RESTRICTED');
  });

  await check('4. 2nd account with same persistent device token is restricted', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    const acc1 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '102.89.30.1',
      body: {
        name: 'Token One',
        username: 'tokenone',
        email: 'tokenone@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_unique_t1_aaaa',
      },
    });
    assert.equal(acc1.status, 201);
    const persistentToken = String(acc1.data.deviceToken);
    assert.ok(persistentToken.length >= 32);

    const acc2 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '197.210.88.2',
      body: {
        name: 'Token Two',
        username: 'othername',
        email: 'othername@outlook.com',
        password: 'Password123',
        fingerprint: 'fp_different_t2_bbbb',
        deviceToken: persistentToken,
      },
    });
    assert.equal(acc2.status, 201);
    const u2 = acc2.data.user as Record<string, unknown>;
    assert.equal(u2.account_status, 'restricted');
    assert.equal(u2.free_link_limit, 0);

    await seedAndVerifyEmail(sqlite, env, String(u2.id), String(acc2.data.token));
    const addRes = await callApi(env, '/api/links', {
      method: 'POST',
      token: String(acc2.data.token),
      body: { title: 'Token Blocked', url: 'https://othername.example/page' },
    });
    assert.equal(addRes.status, 403);
    assert.equal(addRes.data.code, 'ACCOUNT_RESTRICTED');
  });

  await check('5. 3rd free account from same IP in 24h is restricted & raw IP is never stored', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);
    const sharedIp = '41.58.123.45';

    const a1 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: sharedIp,
      body: {
        name: 'IP User A',
        username: 'alphauser',
        email: 'alpha@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_ip_test_1111',
      },
    });
    assert.equal((a1.data.user as Record<string, unknown>).account_status, 'normal');

    const a2 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: sharedIp,
      body: {
        name: 'IP User B',
        username: 'betacreator',
        email: 'beta@yahoo.com',
        password: 'Password123',
        fingerprint: 'fp_ip_test_2222',
      },
    });
    assert.equal((a2.data.user as Record<string, unknown>).account_status, 'normal');
    assert.equal(Number((a2.data.user as Record<string, unknown>).abuse_score), 20);

    const a3 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: sharedIp,
      body: {
        name: 'IP User C',
        username: 'gammastar',
        email: 'gamma@outlook.com',
        password: 'Password123',
        fingerprint: 'fp_ip_test_3333',
      },
    });
    const u3 = a3.data.user as Record<string, unknown>;
    assert.equal(u3.account_status, 'restricted');
    assert.equal(u3.free_link_limit, 0);

    // Ensure raw IP never appears in DB
    const rawCount = sqlite
      .prepare('SELECT COUNT(*) as cnt FROM users WHERE ip_hash = ? OR ip_hash LIKE ?')
      .get(sharedIp, `%${sharedIp}%`) as { cnt: number };
    assert.equal(rawCount.cnt, 0);
  });

  await check('6. Disposable email domains and subdomains are restricted', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    for (const [idx, email] of ['fake1@mailinator.com', 'fake2@sub.tempmail.com'].entries()) {
      const reg = await callApi(env, '/api/auth/register', {
        method: 'POST',
        ip: `105.112.1.${idx + 10}`,
        body: {
          name: `Disp ${idx}`,
          username: `dispuser${idx}`,
          email,
          password: 'Password123',
          fingerprint: `fp_disp_unique_${idx}`,
        },
      });
      assert.equal(reg.status, 201);
      const u = reg.data.user as Record<string, unknown>;
      assert.equal(u.account_status, 'restricted');
      assert.equal(u.free_link_limit, 0);

      await seedAndVerifyEmail(sqlite, env, String(u.id), String(reg.data.token));
      const blocked = await callApi(env, '/api/links', {
        method: 'POST',
        token: String(reg.data.token),
        body: { title: 'Disposable Link', url: `https://disp-${idx}.example/go` },
      });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.data.code, 'ACCOUNT_RESTRICTED');
    }
  });

  await check('7. Cross-account linking (similar username + same IP) marks account restricted', async () => {
    const { db } = createMemoryD1();
    const env = makeEnv(db);

    const a1 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '197.210.44.77',
      body: {
        name: 'John Okafor',
        username: 'john1',
        email: 'j.okafor@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_john_one_aaaa',
      },
    });
    assert.equal((a1.data.user as Record<string, unknown>).account_status, 'normal');

    const a2 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '197.210.44.77',
      body: {
        name: 'John Okafor 2',
        username: 'john2',
        email: 'jokafor+alt@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_john_two_bbbb',
      },
    });
    const u2 = a2.data.user as Record<string, unknown>;
    assert.equal(u2.account_status, 'restricted');
    assert.ok(Number(u2.abuse_score) >= 60);
  });

  await check('8. Pro is strictly per-account (Pro on #1 does NOT unlock #2; Pro expiry re-applies restriction)', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    const a1 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '102.89.90.1',
      body: {
        name: 'Main Creator',
        username: 'mainpro',
        email: 'mainpro@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_per_account_pro_xyz',
      },
    });
    const u1Id = String((a1.data.user as Record<string, unknown>).id);
    const t1 = String(a1.data.token);

    const a2 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '102.89.90.2',
      body: {
        name: 'Alt Creator',
        username: 'altacct',
        email: 'altacct@yahoo.com',
        password: 'Password123',
        fingerprint: 'fp_per_account_pro_xyz', // same device -> restricted
      },
    });
    const u2Id = String((a2.data.user as Record<string, unknown>).id);
    const t2 = String(a2.data.token);
    await seedAndVerifyEmail(sqlite, env, u2Id, t2);

    // Activate Pro on account #1 only
    const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    sqlite.prepare('UPDATE users SET is_pro = 1, pro_expires_at = ? WHERE id = ?').run(futureExpiry, u1Id);

    // Account #1 gets unlimited links
    const r1 = await callApi(env, '/api/links', {
      method: 'POST',
      token: t1,
      body: { title: 'Pro Link 1', url: 'https://mainpro.example/1' },
    });
    assert.equal(r1.status, 201);

    // Account #2 is STILL restricted!
    const r2Blocked = await callApi(env, '/api/links', {
      method: 'POST',
      token: t2,
      body: { title: 'Alt Link 1', url: 'https://altacct.example/1' },
    });
    assert.equal(r2Blocked.status, 403);
    assert.equal(r2Blocked.data.code, 'ACCOUNT_RESTRICTED');

    // Upgrade account #2 itself to Pro -> now unlocked!
    sqlite.prepare('UPDATE users SET is_pro = 1, pro_expires_at = ? WHERE id = ?').run(futureExpiry, u2Id);
    const r2Unlocked = await callApi(env, '/api/links', {
      method: 'POST',
      token: t2,
      body: { title: 'Alt Pro Link', url: 'https://altacct.example/pro' },
    });
    assert.equal(r2Unlocked.status, 201);

    // When account #2's Pro expires -> restriction automatically re-applies!
    const pastExpiry = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    sqlite.prepare('UPDATE users SET pro_expires_at = ? WHERE id = ?').run(pastExpiry, u2Id);
    const r2Expired = await callApi(env, '/api/links', {
      method: 'POST',
      token: t2,
      body: { title: 'Alt Expired Link', url: 'https://altacct.example/exp' },
    });
    assert.equal(r2Expired.status, 403);
    assert.equal(r2Expired.data.code, 'ACCOUNT_RESTRICTED');
  });

  await check('9. Post-register behaviour: duplicate link URL & same-device login within 1h restrict ONLY newer account', async () => {
    const { db, sqlite } = createMemoryD1();
    const env = makeEnv(db);

    const a1 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '102.89.70.1',
      body: {
        name: 'Original Seller',
        username: 'origseller',
        email: 'origseller@gmail.com',
        password: 'Password123',
        fingerprint: 'fp_orig_11111',
      },
    });
    const u1Id = String((a1.data.user as Record<string, unknown>).id);
    const t1 = String(a1.data.token);
    await seedAndVerifyEmail(sqlite, env, u1Id, t1);

    // Push account #1 created_at slightly earlier so ordering is explicit
    sqlite.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2026-01-01T10:00:00.000Z', u1Id);

    const origLink = await callApi(env, '/api/links', {
      method: 'POST',
      token: t1,
      body: { title: 'My Unique Storefront', url: 'https://unique-shop-nigeria.com/drops' },
    });
    assert.equal(origLink.status, 201);

    // Register completely separate account #2 (different fp, ip, token, name)
    const a2 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '197.210.70.99',
      body: {
        name: 'Copycat Shop',
        username: 'copycat',
        email: 'copycat@yahoo.com',
        password: 'Password123',
        fingerprint: 'fp_copycat_22222',
      },
    });
    const u2Id = String((a2.data.user as Record<string, unknown>).id);
    const t2 = String(a2.data.token);
    assert.equal((a2.data.user as Record<string, unknown>).account_status, 'normal');
    await seedAndVerifyEmail(sqlite, env, u2Id, t2);

    // Duplicate non-root URL triggers restriction!
    const dupUrlRes = await callApi(env, '/api/links', {
      method: 'POST',
      token: t2,
      body: { title: 'Different Name', url: 'https://unique-shop-nigeria.com/drops/' },
    });
    assert.equal(dupUrlRes.status, 403);
    assert.equal(dupUrlRes.data.code, 'ACCOUNT_RESTRICTED');

    // Same-device login within 1h restricts NEWER account #3 while leaving older account #1 untouched
    const a3 = await callApi(env, '/api/auth/register', {
      method: 'POST',
      ip: '154.120.33.11',
      body: {
        name: 'Third User',
        username: 'thirduser',
        email: 'thirduser@outlook.com',
        password: 'Password123',
        fingerprint: 'fp_third_unique',
      },
    });
    assert.equal((a3.data.user as Record<string, unknown>).account_status, 'normal');

    // Older account logs in from device X
    await callApi(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'origseller@gmail.com', password: 'Password123', fingerprint: 'fp_shared_login_dev' },
    });
    // Newer account logs in from same device X within 1 hour
    const newerLogin = await callApi(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'thirduser@outlook.com', password: 'Password123', fingerprint: 'fp_shared_login_dev' },
    });
    assert.equal((newerLogin.data.user as Record<string, unknown>).account_status, 'restricted');

    // Older account stays normal
    const olderMe = await callApi(env, '/api/me', { token: t1 });
    assert.equal((olderMe.data.user as Record<string, unknown>).account_status, 'normal');
  });

  await check('10. Admin login (OWNER_EMAIL + ADMIN_PASSWORD) & public profile secret protection stay intact', async () => {
    const { db } = createMemoryD1();
    const env = makeEnv(db);

    const adminLogin = await callApi(env, '/api/admin/login', {
      method: 'POST',
      body: { email: 'owner@example-test.com', password: 'TestAdminPassword!2026' },
    });
    assert.equal(adminLogin.status, 200);
    assert.ok(adminLogin.data.token);

    const pub = await callApi(env, '/api/public/profile/tundebuilds?preview=1');
    assert.equal(pub.status, 200);
    const products = (pub.data.products || []) as Array<Record<string, unknown>>;
    for (const p of products) {
      assert.equal('external_url' in p, false, 'external_url must never leak on public profile');
    }
  });

  console.log(`\nALL ${passed.length} ANTI-ABUSE TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ensureSchema, type D1DatabaseLike, type D1PreparedStatementLike } from '../functions/lib/db.ts';
import { logSystemError } from '../functions/lib/errorTracker.ts';
import { handleApiRequest, type EnvBindings } from '../functions/lib/router.ts';

function createMemoryD1(): D1DatabaseLike {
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

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(statements: D1PreparedStatementLike[]) {
      const out = [];
      for (const stmt of statements) out.push(await stmt.run());
      return out;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
    },
  };
}

async function runTests() {
  const db = createMemoryD1();
  await ensureSchema(db);

  const env: EnvBindings = {
    DB: db,
    JWT_SECRET: 'test_jwt_secret_value_123456',
    OWNER_EMAIL: 'owner@example.com',
    ADMIN_PASSWORD: 'super_secret_admin_password',
    PAYSTACK_PUBLIC_KEY: 'pk_test_1234567890abcdef',
    PAYSTACK_SECRET_KEY: 'sk_test_9876543210fedcba',
    RESEND_API_KEY: 're_test_1234567890123456',
  };

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  await test('error_logs table auto-creates cleanly', async () => {
    const row = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'error_logs'")
      .first<{ name: string }>();
    assert.equal(row?.name, 'error_logs');
  });

  await test('logSystemError redacts secrets, tokens, keys, JWTs, emails, and sensitive context keys', async () => {
    await logSystemError(db, {
      source: 'api',
      severity: 'error',
      message:
        'Failed Authorization: Bearer mySecretToken123 with sk_live_ABCDEF123 pk_test_XYZ999 re_abcdef1234567890 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhYmMifQ.sig123456789 for victim@example.com',
      path: '/api/test',
      context: {
        password: 'plain-password',
        token: 'secret-token',
        apiKey: 'secret-key',
        authorization: 'Bearer leak',
        safeInfo: 'hello',
      },
    });

    const saved = await db
      .prepare('SELECT message, context_json FROM error_logs ORDER BY created_at DESC LIMIT 1')
      .first<{ message: string; context_json: string }>();
    assert.ok(saved);
    assert.ok(!saved.message.includes('mySecretToken123'));
    assert.ok(!saved.message.includes('sk_live_ABCDEF123'));
    assert.ok(!saved.message.includes('pk_test_XYZ999'));
    assert.ok(!saved.message.includes('re_abcdef1234567890'));
    assert.ok(!saved.message.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!saved.message.includes('victim@example.com'));
    assert.ok(saved.message.includes('[REDACTED]'));
    assert.ok(saved.message.includes('[EMAIL]@example.com'));

    const ctx = JSON.parse(saved.context_json);
    assert.equal(ctx.password, '[REDACTED]');
    assert.equal(ctx.token, '[REDACTED]');
    assert.equal(ctx.apiKey, '[REDACTED]');
    assert.equal(ctx.authorization, '[REDACTED]');
    assert.equal(ctx.safeInfo, 'hello');
  });

  await test('POST /api/public/error-report accepts valid reports, rejects empty, and rate-limits after 15', async () => {
    const emptyRes = await handleApiRequest(
      new Request('http://localhost/api/public/error-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ message: '' }),
      }),
      env
    );
    assert.equal(emptyRes.status, 400);

    for (let i = 0; i < 14; i += 1) {
      const res = await handleApiRequest(
        new Request('http://localhost/api/public/error-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
          body: JSON.stringify({
            message: `Frontend crash #${i} with sk_test_LEAKED12345`,
            path: '/dashboard',
          }),
        }),
        env
      );
      assert.equal(res.status, 200);
    }

    const blockedRes = await handleApiRequest(
      new Request('http://localhost/api/public/error-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ message: 'Should be rate-limited' }),
      }),
      env
    );
    assert.equal(blockedRes.status, 429);
  });

  await test('Admin health and error routes require admin auth (401)', async () => {
    const checks = [
      handleApiRequest(new Request('http://localhost/api/admin/health'), env),
      handleApiRequest(new Request('http://localhost/api/admin/errors'), env),
      handleApiRequest(
        new Request('http://localhost/api/admin/errors/fake-id/toggle-resolve', { method: 'POST' }),
        env
      ),
      handleApiRequest(
        new Request('http://localhost/api/admin/errors/clear-resolved', { method: 'DELETE' }),
        env
      ),
    ];
    for (const promise of checks) {
      const res = await promise;
      assert.equal(res.status, 401);
    }
  });

  const loginRes = await handleApiRequest(
    new Request('http://localhost/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: env.OWNER_EMAIL,
        password: env.ADMIN_PASSWORD,
      }),
    }),
    env
  );
  assert.equal(loginRes.status, 200);
  const { token: adminToken } = (await loginRes.json()) as { token: string };
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };

  await test('GET /api/admin/health returns booleans only and never leaks secrets or emails', async () => {
    const res = await handleApiRequest(
      new Request('http://localhost/api/admin/health', { headers: adminHeaders }),
      env
    );
    assert.equal(res.status, 200);
    const rawText = await res.text();
    assert.ok(!rawText.includes(env.PAYSTACK_PUBLIC_KEY!));
    assert.ok(!rawText.includes(env.PAYSTACK_SECRET_KEY!));
    assert.ok(!rawText.includes(env.RESEND_API_KEY!));
    assert.ok(!rawText.includes(env.JWT_SECRET!));
    assert.ok(!rawText.includes(env.OWNER_EMAIL!));
    assert.ok(!rawText.includes(env.ADMIN_PASSWORD!));

    const data = JSON.parse(rawText);
    assert.equal(data.paystackMode, 'test');
    assert.equal(data.checks.dbOk, true);
    assert.equal(data.checks.paystackPublicKeyConfigured, true);
    assert.equal(data.checks.paystackSecretKeyConfigured, true);
    assert.equal(data.checks.paystackKeyModeMatch, true);
    assert.equal(data.checks.resendApiKeyConfigured, true);
    assert.equal(data.checks.jwtSecretConfigured, true);
    assert.equal(data.checks.adminEmailConfigured, true);
    assert.equal(data.checks.adminPasswordConfigured, true);
    assert.ok(data.openErrorsCount >= 1);
  });

  await test('Webhook invalid signature is logged safely without leaking secret or signature', async () => {
    const badSig = 'deadbeef_invalid_sig';
    const res = await handleApiRequest(
      new Request('http://localhost/api/payments/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': badSig,
        },
        body: JSON.stringify({ event: 'charge.success' }),
      }),
      env
    );
    assert.equal(res.status, 401);

    const row = await db
      .prepare("SELECT source, severity, message, context_json FROM error_logs WHERE source = 'webhook' LIMIT 1")
      .first<{ source: string; severity: string; message: string; context_json: string }>();
    assert.ok(row);
    assert.equal(row.source, 'webhook');
    assert.equal(row.severity, 'warning');
    assert.ok(!row.message.includes(badSig));
    assert.ok(!row.context_json.includes(badSig));
    assert.ok(!row.message.includes(env.PAYSTACK_SECRET_KEY!));
  });

  await test('Admin error filter, toggle-resolve, and clear-resolved leave open rows intact', async () => {
    const apiErrorsRes = await handleApiRequest(
      new Request('http://localhost/api/admin/errors?source=api&status=open', { headers: adminHeaders }),
      env
    );
    assert.equal(apiErrorsRes.status, 200);
    const apiErrorsData = (await apiErrorsRes.json()) as {
      errors: Array<{ id: string; source: string; status: string }>;
      openCount: number;
      resolvedCount: number;
    };
    assert.equal(apiErrorsData.errors.length, 1);
    const targetId = apiErrorsData.errors[0].id;
    const openBefore = apiErrorsData.openCount;

    const toggleRes = await handleApiRequest(
      new Request(`http://localhost/api/admin/errors/${targetId}/toggle-resolve`, {
        method: 'POST',
        headers: adminHeaders,
      }),
      env
    );
    assert.equal(toggleRes.status, 200);
    const toggled = (await toggleRes.json()) as { status: string; resolved_at: string | null };
    assert.equal(toggled.status, 'resolved');
    assert.ok(toggled.resolved_at);

    const clearRes = await handleApiRequest(
      new Request('http://localhost/api/admin/errors/clear-resolved', {
        method: 'DELETE',
        headers: adminHeaders,
      }),
      env
    );
    assert.equal(clearRes.status, 200);
    const cleared = (await clearRes.json()) as { deleted: number };
    assert.equal(cleared.deleted, 1);

    const afterRes = await handleApiRequest(
      new Request('http://localhost/api/admin/errors?status=open', { headers: adminHeaders }),
      env
    );
    const afterData = (await afterRes.json()) as { openCount: number; resolvedCount: number };
    assert.equal(afterData.resolvedCount, 0);
    assert.equal(afterData.openCount, openBefore - 1);
  });

  console.log(`\nALL ${passed} ERROR-TRACKING TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

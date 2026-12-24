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
    JWT_SECRET: 'test_support_tickets_secret_12345',
    OWNER_EMAIL: 'owner@example.com',
    ADMIN_PASSWORD: 'test_admin_password_999',
  };

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const call = (path: string, opts?: { method?: string; token?: string; body?: unknown; ip?: string }) => {
    const headers: Record<string, string> = {};
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts?.ip) headers['cf-connecting-ip'] = opts.ip;
    return handleApiRequest(
      new Request(`http://localhost${path}`, {
        method: opts?.method || 'GET',
        headers,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
      env
    );
  };

  await test('support_tickets table auto-creates cleanly', async () => {
    const row = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'support_tickets'")
      .get() as { name: string } | undefined;
    assert.equal(row?.name, 'support_tickets');
  });

  await test('Admin support ticket routes require admin auth (401)', async () => {
    const routes: Array<[string, string]> = [
      ['GET', '/api/admin/support-tickets'],
      ['PUT', '/api/admin/support-tickets/t1'],
      ['DELETE', '/api/admin/support-tickets/t1'],
    ];
    for (const [method, path] of routes) {
      const res = await call(path, { method });
      assert.equal(res.status, 401, `${method} ${path} should return 401 without admin auth`);
    }
  });

  let ticket1Id = '';
  let ticket2Id = '';

  await test('POST /api/public/support validates inputs and saves sanitized tickets', async () => {
    const badType = await call('/api/public/support', {
      method: 'POST',
      ip: '198.51.100.10',
      body: {
        ticket_type: 'unknown_type',
        name: 'Ada',
        email: 'ada@example.com',
        subject: 'Help me',
        message: 'Testing invalid category handling here.',
      },
    });
    assert.equal(badType.status, 400);

    const badEmail = await call('/api/public/support', {
      method: 'POST',
      ip: '198.51.100.10',
      body: {
        ticket_type: 'support',
        name: 'Ada',
        email: 'not-an-email',
        subject: 'Help me',
        message: 'Testing invalid email handling here.',
      },
    });
    assert.equal(badEmail.status, 400);

    const shortMsg = await call('/api/public/support', {
      method: 'POST',
      ip: '198.51.100.10',
      body: {
        ticket_type: 'support',
        name: 'Ada',
        email: 'ada@example.com',
        subject: 'Hi',
        message: 'short',
      },
    });
    assert.equal(shortMsg.status, 400);

    const okReport = await call('/api/public/support', {
      method: 'POST',
      ip: '198.51.100.10',
      body: {
        ticket_type: 'report_profile',
        name: 'Chidi\r\nOkafor',
        email: 'CHIDI@Example.com',
        target_username: '@BadActor!!',
        subject: 'Scam link on profile',
        message: 'This profile is pretending to be a famous brand and asking for transfers.',
      },
    });
    assert.equal(okReport.status, 201);
    const data1 = (await okReport.json()) as { ok: boolean; id: string; status: string };
    assert.equal(data1.ok, true);
    assert.equal(data1.status, 'open');
    ticket1Id = data1.id;

    const stored = sqlite
      .prepare('SELECT name, email, target_username FROM support_tickets WHERE id = ?')
      .get(ticket1Id) as { name: string; email: string; target_username: string };
    assert.equal(stored.name, 'Chidi Okafor');
    assert.equal(stored.email, 'chidi@example.com');
    assert.equal(stored.target_username, 'badactor');

    const okSupport = await call('/api/public/support', {
      method: 'POST',
      ip: '198.51.100.11',
      body: {
        ticket_type: 'payout_help',
        name: 'Ngozi Eze',
        email: 'ngozi@example.com',
        target_username: 'ngozicreates',
        subject: 'Friday payout question',
        message: 'I updated my bank details this morning, will it reflect on Friday?',
      },
    });
    assert.equal(okSupport.status, 201);
    ticket2Id = ((await okSupport.json()) as { id: string }).id;
  });

  await test('POST /api/public/support rate-limits after 8 requests per hour without storing raw IP', async () => {
    const spamIp = '203.0.113.55';
    let lastStatus = 0;
    for (let i = 0; i < 9; i++) {
      const res = await call('/api/public/support', {
        method: 'POST',
        ip: spamIp,
        body: {
          ticket_type: 'support',
          name: 'Rate Test',
          email: 'ratetest@example.com',
          subject: `Message ${i}`,
          message: 'Testing rate limit enforcement on public support route.',
        },
      });
      lastStatus = res.status;
    }
    assert.equal(lastStatus, 429, '9th submission within an hour must be rate-limited');

    const rawBuckets = sqlite
      .prepare('SELECT bucket_key FROM rate_limits')
      .all() as Array<{ bucket_key: string }>;
    for (const row of rawBuckets) {
      assert.ok(!row.bucket_key.includes(spamIp), 'Raw IP must never appear in rate_limits');
    }
  });

  const adminLogin = await call('/api/admin/login', {
    method: 'POST',
    body: { email: env.OWNER_EMAIL, password: env.ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  const { token: adminToken } = (await adminLogin.json()) as { token: string };

  await test('Admin can list, filter, add note, resolve/reopen, and delete tickets with audit logs', async () => {
    const listAll = await call('/api/admin/support-tickets', { token: adminToken });
    assert.equal(listAll.status, 200);
    const allData = (await listAll.json()) as { tickets: Array<{ id: string }>; openCount: number };
    assert.ok(allData.openCount >= 2);

    const listReports = await call('/api/admin/support-tickets?type=report_profile', { token: adminToken });
    assert.equal(listReports.status, 200);
    const reports = (await listReports.json()) as { tickets: Array<{ id: string; ticket_type: string }> };
    assert.equal(reports.tickets.length, 1);
    assert.equal(reports.tickets[0].id, ticket1Id);

    // Save note & resolve
    const resolveRes = await call(`/api/admin/support-tickets/${ticket1Id}`, {
      method: 'PUT',
      token: adminToken,
      body: { status: 'resolved', admin_note: 'Reviewed and blocked reported account.' },
    });
    assert.equal(resolveRes.status, 200);
    const resolvedTicket = ((await resolveRes.json()) as { ticket: { status: string; admin_note: string; resolved_at: string | null } }).ticket;
    assert.equal(resolvedTicket.status, 'resolved');
    assert.equal(resolvedTicket.admin_note, 'Reviewed and blocked reported account.');
    assert.ok(resolvedTicket.resolved_at, 'resolved_at must be set');

    // Reopen clears resolved_at
    const reopenRes = await call(`/api/admin/support-tickets/${ticket1Id}`, {
      method: 'PUT',
      token: adminToken,
      body: { status: 'open' },
    });
    assert.equal(reopenRes.status, 200);
    const reopenedTicket = ((await reopenRes.json()) as { ticket: { status: string; resolved_at: string | null } }).ticket;
    assert.equal(reopenedTicket.status, 'open');
    assert.equal(reopenedTicket.resolved_at, null);

    // Delete ticket 2
    const delRes = await call(`/api/admin/support-tickets/${ticket2Id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);

    const delMissing = await call(`/api/admin/support-tickets/${ticket2Id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delMissing.status, 404);

    // Verify audit log entries
    const auditRes = await call('/api/admin/audit-logs', { token: adminToken });
    const { logs } = (await auditRes.json()) as { logs: Array<{ action: string }> };
    const actions = new Set(logs.map((l) => l.action));
    assert.ok(actions.has('resolve_support_ticket'));
    assert.ok(actions.has('reopen_support_ticket'));
    assert.ok(actions.has('delete_support_ticket'));
  });

  console.log(`\nALL ${passed} SUPPORT-TICKETS TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});

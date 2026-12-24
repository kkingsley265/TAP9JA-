import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

  return { db };
}

async function runTests() {
  const { db } = createMemoryD1();
  await ensureSchema(db);

  const env: EnvBindings = {
    DB: db,
    JWT_SECRET: 'test_site_controls_secret_12345',
    OWNER_EMAIL: 'owner@example.com',
    ADMIN_PASSWORD: 'test_admin_password_999',
  };

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const call = (reqPath: string, opts?: { method?: string; token?: string; body?: unknown }) => {
    const headers: Record<string, string> = {};
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    return handleApiRequest(
      new Request(`http://localhost${reqPath}`, {
        method: opts?.method || 'GET',
        headers,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
      env
    );
  };

  await test('GET /api/config returns safe default site settings without secrets', async () => {
    const res = await call('/api/config');
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(!raw.includes(env.JWT_SECRET!));
    assert.ok(!raw.includes(env.ADMIN_PASSWORD!));
    assert.ok(!raw.includes(env.OWNER_EMAIL!));

    const data = JSON.parse(raw) as {
      maintenanceMode: boolean;
      registrationsEnabled: boolean;
      maintenanceMessage: string;
      payoutScheduleText: string;
      supportEmail: string;
    };
    assert.equal(data.maintenanceMode, false);
    assert.equal(data.registrationsEnabled, true);
    assert.ok(data.maintenanceMessage.length > 0);
    assert.ok(data.payoutScheduleText.length > 0);
    assert.equal(data.supportEmail, '');
  });

  await test('Admin site-settings routes require admin auth (401)', async () => {
    const g = await call('/api/admin/site-settings');
    assert.equal(g.status, 401);
    const p = await call('/api/admin/site-settings', { method: 'PUT', body: { maintenanceMode: true } });
    assert.equal(p.status, 401);
  });

  const loginRes = await call('/api/admin/login', {
    method: 'POST',
    body: { email: env.OWNER_EMAIL, password: env.ADMIN_PASSWORD },
  });
  assert.equal(loginRes.status, 200);
  const { token: adminToken } = (await loginRes.json()) as { token: string };

  await test('PUT /api/admin/site-settings validates fields, updates /api/config, pauses register (403), and never locks out admin', async () => {
    const badEmail = await call('/api/admin/site-settings', {
      method: 'PUT',
      token: adminToken,
      body: { supportEmail: 'invalid-email' },
    });
    assert.equal(badEmail.status, 400);

    const tooLong = await call('/api/admin/site-settings', {
      method: 'PUT',
      token: adminToken,
      body: { maintenanceMessage: 'x'.repeat(401) },
    });
    assert.equal(tooLong.status, 400);

    const saveRes = await call('/api/admin/site-settings', {
      method: 'PUT',
      token: adminToken,
      body: {
        maintenanceMode: true,
        maintenanceMessage: 'Upgrading servers for 15 minutes.',
        registrationsEnabled: false,
        supportEmail: 'help@tap9ja.com',
        payoutScheduleText: 'Every Friday before 5 PM WAT.',
      },
    });
    assert.equal(saveRes.status, 200);

    // /api/config reflects changes
    const cfg = (await (await call('/api/config')).json()) as {
      maintenanceMode: boolean;
      maintenanceMessage: string;
      registrationsEnabled: boolean;
      supportEmail: string;
      payoutScheduleText: string;
    };
    assert.equal(cfg.maintenanceMode, true);
    assert.equal(cfg.maintenanceMessage, 'Upgrading servers for 15 minutes.');
    assert.equal(cfg.registrationsEnabled, false);
    assert.equal(cfg.supportEmail, 'help@tap9ja.com');
    assert.equal(cfg.payoutScheduleText, 'Every Friday before 5 PM WAT.');

    // Register is blocked with 403
    const regBlocked = await call('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Blocked User',
        username: 'blockeduser9',
        email: 'blockeduser9@gmail.com',
        password: 'Password123',
      },
    });
    assert.equal(regBlocked.status, 403);
    const regJson = (await regBlocked.json()) as { code?: string };
    assert.equal(regJson.code, 'REGISTRATIONS_DISABLED');

    // Admin endpoints remain 100% accessible while maintenance mode is ON
    const adminRead = await call('/api/admin/site-settings', { token: adminToken });
    assert.equal(adminRead.status, 200);
    const adminOverview = await call('/api/admin/overview', { token: adminToken });
    assert.equal(adminOverview.status, 200);

    // Audit log recorded update_site_settings without exposing email text
    const auditRaw = await (await call('/api/admin/audit-logs', { token: adminToken })).text();
    assert.ok(auditRaw.includes('update_site_settings'));
    assert.ok(!auditRaw.includes('help@tap9ja.com'), 'Audit log should not store raw email value');
  });

  await test('SEO files and index.html preserve Monetag meta tag and eagle logo favicon', async () => {
    const root = process.cwd();
    const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.ok(
      indexHtml.includes('<meta name="monetag" content="4aae824d9c4eda67ee91a94ccf49385f">'),
      'Monetag meta tag must remain untouched'
    );
    assert.ok(
      indexHtml.includes('/assets/aistudio/IMG-20261129-WA1791_f78a598c.jpg'),
      'Eagle logo favicon must remain untouched'
    );
    assert.ok(indexHtml.includes('property="og:image"'));
    assert.ok(indexHtml.includes('name="twitter:image"'));
    assert.ok(indexHtml.includes('rel="canonical"'));

    const robots = fs.readFileSync(path.join(root, 'public', 'robots.txt'), 'utf8');
    assert.ok(robots.includes('Disallow: /admin'));
    assert.ok(robots.includes('Disallow: /dashboard'));
    assert.ok(robots.includes('Disallow: /api/'));

    const sitemap = fs.readFileSync(path.join(root, 'public', 'sitemap.xml'), 'utf8');
    for (const loc of ['/', '/login', '/register', '/terms', '/privacy', '/contact']) {
      assert.ok(sitemap.includes(`https://tap9ja.com${loc}</loc>`), `Sitemap missing ${loc}`);
    }
    assert.ok(!sitemap.includes('/admin'), 'Sitemap must never list /admin');
  });

  console.log(`\nALL ${passed} SITE-CONTROLS & SEO TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});

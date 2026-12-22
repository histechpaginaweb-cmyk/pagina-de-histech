const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const { createPush } = require("../../portal/lib/push");
const { createPushRouter } = require("../../portal/routes/push.routes");

const ENV = { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "mailto:a@b.co" };

function fakeWebpush({ failures = {}, errorBody } = {}) {
  const sent = [];
  const details = [];
  return {
    sent,
    details,
    setVapidDetails: (...args) => details.push(args),
    sendNotification: async (sub, payload) => {
      sent.push({ sub, payload: JSON.parse(payload) });
      const status = failures[sub.endpoint];
      if (status) throw Object.assign(new Error("push failed"), { statusCode: status, body: errorBody });
      return { statusCode: 201 };
    },
  };
}

function fakePrisma({ subs = [] } = {}) {
  const calls = { findMany: [], deleteMany: [], userFindMany: [] };
  return {
    calls,
    pushSubscription: {
      findMany: async (args) => {
        calls.findMany.push(args);
        const ids = args?.where?.userId?.in;
        const endpoint = args?.where?.endpoint;
        return subs.filter((s) => (!ids || ids.includes(s.userId)) && (!endpoint || s.endpoint === endpoint));
      },
      deleteMany: async (args) => {
        calls.deleteMany.push(args);
        return { count: 1 };
      },
    },
    user: {
      findMany: async (args) => {
        calls.userFindMany.push(args);
        return [{ id: "u1" }, { id: "u2" }];
      },
    },
  };
}

const sub = (userId, n) => ({ userId, endpoint: `https://push.test/${n}`, p256dh: "k" + n, auth: "a" + n });
const logger = () => {
  const lines = [];
  return { lines, log: (m) => lines.push(m), error: (m) => lines.push(m) };
};

test("disabled when any VAPID var is missing: no-op and logs once", async () => {
  const wp = fakeWebpush();
  const prisma = fakePrisma({ subs: [sub("u1", 1)] });
  const lg = logger();
  const push = createPush({ prisma, webpush: wp, env: { VAPID_PUBLIC_KEY: "x" }, logger: lg });
  assert.equal(push.isEnabled(), false);
  assert.equal(push.getPublicKey(), null);
  await push.sendToUsers(["u1"], { title: "t" });
  await push.notifyAdminsNewTicket({ id: "t1", number: "HT-1", subject: "s" });
  assert.equal(wp.sent.length, 0);
  assert.equal(prisma.calls.findMany.length, 0);
  assert.equal(lg.lines.length, 1);
});

test("enabled: configures VAPID and exposes the public key", () => {
  const wp = fakeWebpush();
  const push = createPush({ prisma: fakePrisma(), webpush: wp, env: ENV, logger: logger() });
  assert.equal(push.isEnabled(), true);
  assert.equal(push.getPublicKey(), "pub");
  assert.deepEqual(wp.details[0], ["mailto:a@b.co", "pub", "priv"]);
});

test("sendToUsers sends one JSON payload to each subscription", async () => {
  const wp = fakeWebpush();
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2), sub("u3", 3)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  await push.sendToUsers(["u1"], { title: "T", body: "B", url: "/x", tag: "g" });
  assert.equal(wp.sent.length, 2);
  assert.deepEqual(wp.sent[0].payload, { title: "T", body: "B", url: "/x", tag: "g" });
  assert.deepEqual(wp.sent[0].sub, { endpoint: "https://push.test/1", keys: { p256dh: "k1", auth: "a1" } });
});

test("sendToUsers with no recipients does nothing", async () => {
  const wp = fakeWebpush();
  const prisma = fakePrisma({ subs: [sub("u1", 1)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  await push.sendToUsers([], { title: "T" });
  assert.equal(wp.sent.length, 0);
});

test("deletes subscriptions answered with 404 or 410", async () => {
  const wp = fakeWebpush({ failures: { "https://push.test/1": 410, "https://push.test/2": 404 } });
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2), sub("u1", 3)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  await push.sendToUsers(["u1"], { title: "T" });
  assert.equal(wp.sent.length, 3);
  const deleted = prisma.calls.deleteMany.flatMap((c) => c.where.endpoint.in);
  assert.deepEqual(deleted.sort(), ["https://push.test/1", "https://push.test/2"]);
});

test("never throws on other errors and keeps subscriptions", async () => {
  const wp = fakeWebpush({ failures: { "https://push.test/1": 500 } });
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  await push.sendToUsers(["u1"], { title: "T" });
  assert.equal(wp.sent.length, 2);
  assert.equal(prisma.calls.deleteMany.length, 0);
});

test("never throws when the database fails", async () => {
  const prisma = fakePrisma();
  prisma.pushSubscription.findMany = async () => {
    throw new Error("db down");
  };
  const push = createPush({ prisma, webpush: fakeWebpush(), env: ENV, logger: logger() });
  await assert.doesNotReject(push.sendToUsers(["u1"], { title: "T" }));
});

test("notifyAdminsNewTicket targets active admins with the ticket payload", async () => {
  const wp = fakeWebpush();
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u2", 2), sub("u9", 9)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  await push.notifyAdminsNewTicket({
    id: "t1",
    number: "HT-2026-000007",
    subject: "No imprime",
    company: { name: "Acme" },
  });
  assert.deepEqual(prisma.calls.userFindMany[0].where, { role: "ADMIN_HISTECH", status: "ACTIVE" });
  assert.equal(wp.sent.length, 2);
  assert.deepEqual(wp.sent[0].payload, {
    title: "Nuevo ticket HT-2026-000007",
    body: "Acme — No imprime",
    url: "/portal/admin/tickets/t1",
    tag: "ticket-t1",
  });
});

const ZERO = { devices: 0, sent: 0, failed: 0, removed: 0, errors: [] };

test("sendToUsers reports counts and errors, and logs one summary line", async () => {
  const wp = fakeWebpush({ failures: { "https://push.test/2": 403 }, errorBody: "BadJwtToken" });
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2)] });
  const lg = logger();
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: lg });
  const result = await push.sendToUsers(["u1"], { title: "T" });
  assert.deepEqual(result, {
    devices: 2,
    sent: 1,
    failed: 1,
    removed: 0,
    errors: [{ statusCode: 403, message: "push failed" }],
  });
  const summaries = lg.lines.filter((l) => l.includes("device(s)"));
  assert.deepEqual(summaries, ["[portal] Web Push: 2 device(s), 1 sent, 1 failed, 0 removed"]);
  const failure = lg.lines.find((l) => l.includes("403"));
  assert.match(failure, /BadJwtToken/);
});

test("counts removed dead subscriptions", async () => {
  const wp = fakeWebpush({ failures: { "https://push.test/1": 410 } });
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  const result = await push.sendToUsers(["u1"], { title: "T" });
  assert.equal(result.failed, 1);
  assert.equal(result.removed, 1);
  assert.equal(result.errors[0].statusCode, 410);
});

test("keeps the send counts when deleting dead subscriptions fails", async () => {
  const wp = fakeWebpush({ failures: { "https://push.test/1": 410 } });
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2)] });
  prisma.pushSubscription.deleteMany = async () => {
    throw new Error("db down");
  };
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });
  const result = await push.sendToUsers(["u1"], { title: "T" });
  assert.equal(result.devices, 2);
  assert.equal(result.sent, 1);
  assert.equal(result.removed, 0);
});

test("logs and returns failures without endpoints or keys, truncating the body", async () => {
  const secret = { userId: "u1", endpoint: "https://push.test/secret-token", p256dh: "P256SECRET", auth: "AUTHSECRET" };
  const prisma = fakePrisma({ subs: [secret] });
  const lg = logger();
  const webpush = {
    setVapidDetails: () => {},
    sendNotification: async () => {
      throw Object.assign(new Error(`failed for ${secret.endpoint}`), {
        statusCode: 400,
        body: `bad ${secret.endpoint} ${secret.p256dh} ${secret.auth} ${"x".repeat(500)}END`,
      });
    },
  };
  const push = createPush({ prisma, webpush, env: ENV, logger: lg });
  const result = await push.sendToUsers(["u1"], { title: "T" });
  const everything = lg.lines.join("\n") + JSON.stringify(result);
  assert.doesNotMatch(everything, /secret-token|P256SECRET|AUTHSECRET|END/);
  const failure = lg.lines.find((l) => l.includes("400"));
  assert.ok(failure.length < 320, `line too long: ${failure.length}`);
});

test("returns zero counts when disabled, without users or without devices", async () => {
  const disabled = createPush({ prisma: fakePrisma(), webpush: fakeWebpush(), env: {}, logger: logger() });
  assert.deepEqual(await disabled.sendToUsers(["u1"], { title: "T" }), ZERO);

  const lg = logger();
  const push = createPush({ prisma: fakePrisma(), webpush: fakeWebpush(), env: ENV, logger: lg });
  assert.deepEqual(await push.sendToUsers([], { title: "T" }), ZERO);
  assert.deepEqual(await push.sendToUsers(["u1"], { title: "T" }), ZERO);
  const line = "[portal] Web Push: 0 device(s), 0 sent, 0 failed, 0 removed";
  assert.deepEqual(lg.lines, [line, line]);
});

test("sendToUsers can be restricted to one endpoint of the given users", async () => {
  const wp = fakeWebpush();
  const prisma = fakePrisma({ subs: [sub("u1", 1), sub("u1", 2), sub("u9", 9)] });
  const push = createPush({ prisma, webpush: wp, env: ENV, logger: logger() });

  await push.sendToUsers(["u1"], { title: "T" }, { endpoint: "https://push.test/2" });
  assert.deepEqual(wp.sent.map((s) => s.sub.endpoint), ["https://push.test/2"]);
  assert.deepEqual(prisma.calls.findMany[0].where, { userId: { in: ["u1"] }, endpoint: "https://push.test/2" });

  const other = await push.sendToUsers(["u1"], { title: "T" }, { endpoint: "https://push.test/9" });
  assert.equal(other.devices, 0);
  assert.equal(wp.sent.length, 1);
});

test("notifyAdminsNewTicket logs how many active admins it found", async () => {
  const lg = logger();
  const push = createPush({ prisma: fakePrisma(), webpush: fakeWebpush(), env: ENV, logger: lg });
  await push.notifyAdminsNewTicket({ id: "t1", number: "HT-1", subject: "s" });
  assert.ok(lg.lines.includes("[portal] Web Push: new ticket, 2 active admin(s)"));
});

// ── Routes ──
async function startApp({ role = "ADMIN_HISTECH", enabled = true, subs, failures } = {}) {
  const upserts = [];
  const deletes = [];
  const prisma = {
    pushSubscription: {
      upsert: async (a) => (upserts.push(a), {}),
      deleteMany: async (a) => (deletes.push(a), { count: 1 }),
    },
  };
  const webpush = fakeWebpush({ failures });
  const push = subs
    ? createPush({ prisma: fakePrisma({ subs }), webpush, env: enabled ? ENV : {}, logger: logger() })
    : { getPublicKey: () => (enabled ? "PUBKEY" : null) };
  const requireAuth = (req, res, next) => {
    if (!req.headers["x-test-user"]) return res.status(401).json({ error: "No autenticado" });
    req.auth = { userId: "u1", role };
    next();
  };
  const requireAdmin = (req, res, next) =>
    req.auth.role === "ADMIN_HISTECH" ? next() : res.status(403).json({ error: "forbidden" });
  const app = express();
  app.use(express.json());
  app.use("/push", createPushRouter({ prisma, push, requireAuth, requireAdmin }));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, auth = true) => {
    const res = await fetch(base + path, {
      method,
      headers: { "content-type": "application/json", "user-agent": "UA/1", ...(auth ? { "x-test-user": "1" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  return { call, webpush, upserts, deletes, close: () => new Promise((r) => server.close(r)) };
}

const VALID = { endpoint: "https://push.test/1", keys: { p256dh: "k", auth: "a" } };

test("GET /public-key returns the key, null when disabled, 401 without session", async () => {
  let app = await startApp();
  assert.deepEqual((await app.call("GET", "/push/public-key")).json, { publicKey: "PUBKEY" });
  assert.equal((await app.call("GET", "/push/public-key", undefined, false)).status, 401);
  await app.close();
  app = await startApp({ enabled: false });
  assert.deepEqual((await app.call("GET", "/push/public-key")).json, { publicKey: null });
  await app.close();
});

test("POST /subscription upserts by endpoint for the current admin", async () => {
  const app = await startApp();
  const res = await app.call("POST", "/push/subscription", VALID);
  assert.equal(res.status, 201);
  assert.deepEqual(res.json, { ok: true });
  assert.equal(app.upserts[0].where.endpoint, VALID.endpoint);
  assert.equal(app.upserts[0].create.userId, "u1");
  assert.equal(app.upserts[0].update.userId, "u1");
  assert.equal(app.upserts[0].create.p256dh, "k");
  assert.equal(app.upserts[0].create.userAgent, "UA/1");
  await app.close();
});

test("POST /subscription rejects invalid bodies with 400 and non-admins with 403", async () => {
  let app = await startApp();
  assert.equal((await app.call("POST", "/push/subscription", { endpoint: "nope" })).status, 400);
  assert.equal((await app.call("POST", "/push/subscription", { endpoint: VALID.endpoint, keys: { p256dh: "k" } })).status, 400);
  assert.equal(app.upserts.length, 0);
  await app.close();
  app = await startApp({ role: "CLIENT" });
  assert.equal((await app.call("POST", "/push/subscription", VALID)).status, 403);
  assert.equal((await app.call("DELETE", "/push/subscription", { endpoint: VALID.endpoint })).status, 403);
  await app.close();
});

test("DELETE /subscription removes only the current user's endpoint", async () => {
  const app = await startApp();
  const res = await app.call("DELETE", "/push/subscription", { endpoint: VALID.endpoint });
  assert.equal(res.status, 200);
  assert.deepEqual(app.deletes[0].where, { endpoint: VALID.endpoint, userId: "u1" });
  assert.equal((await app.call("DELETE", "/push/subscription", {})).status, 400);
  await app.close();
});

test("POST /test notifies only the caller's subscription with that endpoint", async () => {
  const app = await startApp({ subs: [sub("u1", 1), sub("u1", 2), sub("u9", 9)] });
  const res = await app.call("POST", "/push/test", { endpoint: "https://push.test/1" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { configured: true, devices: 1, sent: 1, failed: 0, removed: 0, statusCode: null });
  assert.deepEqual(app.webpush.sent.map((s) => s.sub.endpoint), ["https://push.test/1"]);
  assert.equal(app.webpush.sent[0].payload.url, "/portal/admin");
  assert.equal(app.webpush.sent[0].payload.title, "Notificación de prueba");
  await app.close();
});

test("POST /test never sends to another user's device", async () => {
  const app = await startApp({ subs: [sub("u1", 1), sub("u9", 9)] });
  const res = await app.call("POST", "/push/test", { endpoint: "https://push.test/9" });
  assert.equal(res.status, 200);
  assert.equal(res.json.devices, 0);
  assert.equal(app.webpush.sent.length, 0);
  await app.close();
});

test("POST /test reports the rejection status and a disabled server", async () => {
  let app = await startApp({ subs: [sub("u1", 1)], failures: { "https://push.test/1": 403 } });
  let res = await app.call("POST", "/push/test", { endpoint: "https://push.test/1" });
  assert.deepEqual(res.json, { configured: true, devices: 1, sent: 0, failed: 1, removed: 0, statusCode: 403 });
  await app.close();
  app = await startApp({ subs: [sub("u1", 1)], enabled: false });
  res = await app.call("POST", "/push/test", { endpoint: "https://push.test/1" });
  assert.deepEqual(res.json, { configured: false, devices: 0, sent: 0, failed: 0, removed: 0, statusCode: null });
  await app.close();
});

test("POST /test requires a session, an admin and a valid endpoint", async () => {
  let app = await startApp({ subs: [sub("u1", 1)] });
  const body = { endpoint: "https://push.test/1" };
  assert.equal((await app.call("POST", "/push/test", body, false)).status, 401);
  assert.equal((await app.call("POST", "/push/test", {})).status, 400);
  assert.equal((await app.call("POST", "/push/test", { endpoint: "nope" })).status, 400);
  assert.equal(app.webpush.sent.length, 0);
  await app.close();
  app = await startApp({ role: "CLIENT", subs: [sub("u1", 1)] });
  assert.equal((await app.call("POST", "/push/test", body)).status, 403);
  assert.equal(app.webpush.sent.length, 0);
  await app.close();
});

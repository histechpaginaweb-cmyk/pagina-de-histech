// Web Push (VAPID) sender for the portal. Push is optional: without the three
// VAPID env vars every function is a silent no-op, and nothing here ever throws,
// so a push failure can never block ticket creation.
const DEAD_STATUSES = new Set([404, 410]);
const MAX_DETAIL_LENGTH = 200;

const emptyResult = () => ({ devices: 0, sent: 0, failed: 0, removed: 0, errors: [] });

// Push errors can echo the endpoint or keys: strip them before logging or returning.
function redact(text, secrets = []) {
  let out = String(text ?? "");
  for (const secret of secrets) if (secret) out = out.split(secret).join("[redacted]");
  return out.replace(/https?:\/\/\S+/g, "[url]").slice(0, MAX_DETAIL_LENGTH);
}

function createPush({ prisma, webpush, env = process.env, logger = console } = {}) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
  const enabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);

  if (enabled) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  } else {
    logger.log("[portal] Web Push disabled: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT to enable it.");
  }

  // Returns { devices, sent, failed, removed, errors }. `endpoint` narrows the
  // send to that single subscription, still limited to the given users.
  async function sendToUsers(userIds, { title, body, url, tag } = {}, { endpoint } = {}) {
    const result = emptyResult();
    if (!enabled) return result;
    try {
      const where = { userId: { in: userIds ?? [] } };
      if (endpoint !== undefined) where.endpoint = endpoint;
      const subs = userIds?.length ? await prisma.pushSubscription.findMany({ where }) : [];
      result.devices = subs.length;
      const payload = JSON.stringify({ title, body, url, tag });
      const dead = [];
      await Promise.all(
        subs.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
            );
            result.sent += 1;
          } catch (err) {
            const secrets = [s.endpoint, s.p256dh, s.auth];
            const statusCode = err?.statusCode ?? null;
            const message = redact(err?.message, secrets);
            result.failed += 1;
            result.errors.push({ statusCode, message });
            // Push services put the reason (e.g. BadJwtToken) in the response body.
            const detail = err?.body ? redact(err.body, secrets) : message;
            logger.error(`[portal] Web Push send failed (${statusCode ?? "n/a"}): ${detail}`);
            if (DEAD_STATUSES.has(statusCode)) dead.push(s.endpoint);
          }
        }),
      );
      if (dead.length) {
        await prisma.pushSubscription.deleteMany({ where: { endpoint: { in: dead } } });
        result.removed = dead.length;
      }
    } catch (err) {
      const message = redact(err?.message);
      result.errors.push({ statusCode: null, message });
      logger.error(`[portal] Web Push error: ${message}`);
    }
    logger.log(
      `[portal] Web Push: ${result.devices} device(s), ${result.sent} sent, ${result.failed} failed, ${result.removed} removed`,
    );
    return result;
  }

  async function notifyAdminsNewTicket(ticket) {
    if (!enabled) return;
    try {
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN_HISTECH", status: "ACTIVE" },
        select: { id: true },
      });
      logger.log(`[portal] Web Push: new ticket, ${admins.length} active admin(s)`);
      await sendToUsers(
        admins.map((a) => a.id),
        {
          title: `Nuevo ticket ${ticket.number}`,
          body: `${ticket.company?.name || "—"} — ${ticket.subject}`,
          url: `/portal/admin/tickets/${ticket.id}`,
          tag: `ticket-${ticket.id}`,
        },
      );
    } catch (err) {
      logger.error(`[portal] Web Push error: ${err?.message}`);
    }
  }

  return {
    isEnabled: () => enabled,
    getPublicKey: () => (enabled ? VAPID_PUBLIC_KEY : null),
    sendToUsers,
    notifyAdminsNewTicket,
  };
}

// Default instance wired to the real Prisma client and web-push (lazy, so
// requiring this module never touches the database).
let instance;
function getPush() {
  if (!instance) {
    instance = createPush({
      prisma: require("./prisma").prisma,
      webpush: require("web-push"),
    });
  }
  return instance;
}

module.exports = { createPush, getPush };

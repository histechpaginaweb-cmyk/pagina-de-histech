// Web Push (VAPID) sender for the portal. Push is optional: without the three
// VAPID env vars every function is a silent no-op, and nothing here ever throws,
// so a push failure can never block ticket creation.
const DEAD_STATUSES = new Set([404, 410]);

function createPush({ prisma, webpush, env = process.env, logger = console } = {}) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
  const enabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);

  if (enabled) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  } else {
    logger.log("[portal] Web Push disabled: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT to enable it.");
  }

  async function sendToUsers(userIds, { title, body, url, tag } = {}) {
    if (!enabled || !userIds?.length) return;
    try {
      const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: userIds } } });
      if (!subs.length) return;
      const payload = JSON.stringify({ title, body, url, tag });
      const dead = [];
      await Promise.all(
        subs.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
            );
          } catch (err) {
            if (DEAD_STATUSES.has(err?.statusCode)) dead.push(s.endpoint);
            else logger.error(`[portal] Web Push send failed (${err?.statusCode ?? "n/a"}): ${err?.message}`);
          }
        }),
      );
      if (dead.length) {
        await prisma.pushSubscription.deleteMany({ where: { endpoint: { in: dead } } });
      }
    } catch (err) {
      logger.error(`[portal] Web Push error: ${err?.message}`);
    }
  }

  async function notifyAdminsNewTicket(ticket) {
    if (!enabled) return;
    try {
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN_HISTECH", status: "ACTIVE" },
        select: { id: true },
      });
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

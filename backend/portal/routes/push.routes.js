// Web Push subscriptions (admin only) and the public VAPID key.
const { Router } = require("express");
const { z } = require("zod");
const { asyncHandler } = require("../lib/http");
const { validate } = require("../middleware/validate");

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
});
const endpointSchema = z.object({ endpoint: z.string().url().max(2048) });

function createPushRouter({ prisma, push, requireAuth, requireAdmin }) {
  const router = Router();
  router.use(requireAuth);

  router.get("/public-key", (_req, res) => res.json({ publicKey: push.getPublicKey() }));

  router.post(
    "/subscription",
    requireAdmin,
    validate({ body: subscriptionSchema }),
    asyncHandler(async (req, res) => {
      const { endpoint, keys } = req.valid.body;
      const data = {
        userId: req.auth.userId,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 300) || null,
      };
      await prisma.pushSubscription.upsert({
        where: { endpoint },
        create: { endpoint, ...data },
        update: data,
      });
      res.status(201).json({ ok: true });
    }),
  );

  router.delete(
    "/subscription",
    requireAdmin,
    validate({ body: endpointSchema }),
    asyncHandler(async (req, res) => {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: req.valid.body.endpoint, userId: req.auth.userId },
      });
      res.json({ ok: true });
    }),
  );

  // Sends a test notification to the caller's own device and reports what happened.
  router.post(
    "/test",
    requireAdmin,
    validate({ body: endpointSchema }),
    asyncHandler(async (req, res) => {
      const { devices, sent, failed, removed, errors } = await push.sendToUsers(
        [req.auth.userId],
        {
          title: "Notificación de prueba",
          body: "Las notificaciones de HisTech Portal funcionan en este dispositivo.",
          url: "/portal/admin",
          // Unique tag so a repeated test alerts again instead of replacing silently.
          tag: `push-test-${Date.now()}`,
        },
        { endpoint: req.valid.body.endpoint },
      );
      const statusCode = errors[0]?.statusCode ?? null;
      res.json({ configured: push.isEnabled(), devices, sent, failed, removed, statusCode });
    }),
  );

  return router;
}

module.exports = { createPushRouter };

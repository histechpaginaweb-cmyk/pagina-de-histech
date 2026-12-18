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
const unsubscribeSchema = z.object({ endpoint: z.string().url().max(2048) });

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
    validate({ body: unsubscribeSchema }),
    asyncHandler(async (req, res) => {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: req.valid.body.endpoint, userId: req.auth.userId },
      });
      res.json({ ok: true });
    }),
  );

  return router;
}

module.exports = { createPushRouter };

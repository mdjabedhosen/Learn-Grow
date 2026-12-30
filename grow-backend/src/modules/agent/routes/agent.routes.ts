import express from "express";
import { requireAuth, requireRoles } from "@/middleware/auth";
import {
  agentRateLimiter,
  requireAgentAuth,
  requireAgentScope,
} from "../middleware/agentAuth.middleware.js";
import {
  createAgentAccount,
  createAgentEnrolment,
  createAgentLead,
  createAgentOrder,
  createAgentTrialBooking,
  getAgentBatches,
  getAgentCapabilities,
  getAgentCoupons,
  getAgentCourses,
  getAgentFaqs,
  getAgentLeads,
  getAgentOrderStatus,
  getAgentTrialSlots,
  validateAgentCouponEndpoint,
} from "../controller/agentApi.controller.js";
import {
  createAgentKeyAdmin,
  createAgentWebhookAdmin,
  createTrialSlotAdmin,
  decideStagingOrderAdmin,
  deleteAgentWebhookAdmin,
  deleteTrialSlotAdmin,
  listAgentAuditLogsAdmin,
  listAgentKeysAdmin,
  listAgentLeadsAdmin,
  listAgentWebhooksAdmin,
  listStagingOrdersAdmin,
  listTrialSlotsAdmin,
  revokeAgentKeyAdmin,
  rotateAgentKeyAdmin,
  testAgentWebhookAdmin,
  toggleAgentKeyAdmin,
  toggleAgentWebhookAdmin,
} from "../controller/agentAdmin.controller.js";

const router = express.Router();

// =========================================================================
// Admin Management Routes (/api/agent/admin/*) — strict JWT + Admin role
// Agent API keys can NEVER access these endpoints.
// =========================================================================
router.get("/admin/keys", requireAuth, requireRoles("admin"), listAgentKeysAdmin);
router.post("/admin/keys", requireAuth, requireRoles("admin"), createAgentKeyAdmin);
router.post("/admin/keys/:id/rotate", requireAuth, requireRoles("admin"), rotateAgentKeyAdmin);
router.patch("/admin/keys/:id/toggle", requireAuth, requireRoles("admin"), toggleAgentKeyAdmin);
router.delete("/admin/keys/:id", requireAuth, requireRoles("admin"), revokeAgentKeyAdmin);

router.get("/admin/webhooks", requireAuth, requireRoles("admin"), listAgentWebhooksAdmin);
router.post("/admin/webhooks", requireAuth, requireRoles("admin"), createAgentWebhookAdmin);
router.patch("/admin/webhooks/:id/toggle", requireAuth, requireRoles("admin"), toggleAgentWebhookAdmin);
router.delete("/admin/webhooks/:id", requireAuth, requireRoles("admin"), deleteAgentWebhookAdmin);
router.post("/admin/webhooks/:id/test", requireAuth, requireRoles("admin"), testAgentWebhookAdmin);

router.get("/admin/audit-logs", requireAuth, requireRoles("admin"), listAgentAuditLogsAdmin);
router.get("/admin/staging-orders", requireAuth, requireRoles("admin"), listStagingOrdersAdmin);
router.post("/admin/staging-orders/:id/decide", requireAuth, requireRoles("admin"), decideStagingOrderAdmin);

router.get("/admin/trial-slots", requireAuth, requireRoles("admin", "manager"), listTrialSlotsAdmin);
router.post("/admin/trial-slots", requireAuth, requireRoles("admin", "manager"), createTrialSlotAdmin);
router.delete("/admin/trial-slots/:id", requireAuth, requireRoles("admin", "manager"), deleteTrialSlotAdmin);
router.get("/admin/leads", requireAuth, requireRoles("admin", "manager"), listAgentLeadsAdmin);

// =========================================================================
// Scoped Agent API Routes (/api/agent/*) — Bearer lg_agt_* key required
// =========================================================================
router.use(agentRateLimiter, requireAgentAuth);

// Read endpoints (live website data)
router.get("/", requireAgentScope("agent:read"), getAgentCapabilities);
router.get("/health", requireAgentScope("agent:read"), getAgentCapabilities);
router.get("/courses", requireAgentScope("agent:read"), getAgentCourses);
router.get("/batches", requireAgentScope("agent:read"), getAgentBatches);
router.get("/trial-slots", requireAgentScope("agent:read"), getAgentTrialSlots);
router.get("/faqs", requireAgentScope("agent:read"), getAgentFaqs);
router.get("/faq", requireAgentScope("agent:read"), getAgentFaqs);
router.get("/coupons", requireAgentScope("agent:read"), getAgentCoupons);
router.get("/coupon", requireAgentScope("agent:read"), getAgentCoupons);
router.get("/coupons/validate", requireAgentScope("agent:read"), validateAgentCouponEndpoint);
router.post("/coupons/validate", requireAgentScope("agent:read"), validateAgentCouponEndpoint);
router.get("/coupons/:code", requireAgentScope("agent:read"), validateAgentCouponEndpoint);
router.get("/leads", requireAgentScope("agent:read"), getAgentLeads);
router.post("/leads", requireAgentScope("agent:trial-bookings:write"), createAgentLead);
router.post("/lead", requireAgentScope("agent:trial-bookings:write"), createAgentLead);
router.get("/orders/:id", requireAgentScope("agent:read"), getAgentOrderStatus);

// Scoped write endpoints
router.post(
  "/trial-bookings",
  requireAgentScope("agent:trial-bookings:write"),
  createAgentTrialBooking
);
router.post(
  "/orders",
  requireAgentScope("agent:orders:write"),
  createAgentOrder
);
router.post(
  "/accounts",
  requireAgentScope("agent:accounts:write"),
  createAgentAccount
);
router.post(
  "/enrolments",
  requireAgentScope("agent:enrolments:write"),
  createAgentEnrolment
);
router.post(
  "/enrollments",
  requireAgentScope("agent:enrolments:write"),
  createAgentEnrolment
);
// Compatibility alias used by agent/src/website.js default config
router.post(
  "/access/grant",
  requireAgentScope("agent:enrolments:write"),
  createAgentEnrolment
);

export default router;

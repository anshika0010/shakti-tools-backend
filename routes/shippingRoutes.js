import express from "express";
import {
  getCouriersForOrder,
  shipOrder,
  retryStep,
  cancelShipment,
  resetShipment,
  trackMyOrder,
  trackOrderPublic,
  trackOrderAdmin,
  syncShipmentStatuses,
  syncOrderByAwb,
  shiprocketWebhook,
} from "../controllers/shippingController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

const router = express.Router();

// Shiprocket webhook (x-api-key header se verify)
router.post("/webhook", shiprocketWebhook);

// Customer — apna order track
router.get("/track/:id", protect, trackMyOrder);
// Bina login — order number + email/mobile (Order Tracking page)
router.post("/track-public", trackOrderPublic);

// Admin — Shiprocket shipping
router.post("/serviceability/:orderId", protect, admin, getCouriersForOrder);
router.post("/ship/:orderId", protect, admin, shipOrder);
router.post("/cancel/:orderId", protect, admin, cancelShipment);
router.post("/reset/:orderId", protect, admin, resetShipment);
router.post("/sync-all", protect, admin, syncShipmentStatuses);
router.post("/sync-awb/:orderId", protect, admin, syncOrderByAwb);
router.get("/track-admin/:id", protect, admin, trackOrderAdmin);
// Ek step dobara: pickup | label | manifest | invoice
for (const step of ["pickup", "label", "manifest", "invoice"]) {
  router.post(`/${step}/:orderId`, protect, admin, (req, res) => {
    req.params.step = step;
    return retryStep(req, res);
  });
}

export default router;

import express from "express";
const router = express.Router();

import {
  createTicket,
  getMyTickets,
  getTickets,
  getTicket,
  updateTicketStatus,
  deleteTicket,
} from "../controllers/chatController.js";

import { identifyUser } from "../middleware/identifyUser.js";
import { protect, admin } from "../middleware/authMiddleware.js";

// ✅ Guest + logged-in dono ticket raise kar sakte hain
router.post("/", identifyUser, createTicket);

// ✅ Logged-in user apne khud ke tickets dekh sake
router.get("/my", protect, getMyTickets);

//  routes admin-only 
router.get("/", protect, admin, getTickets);
router.get("/:id", protect, admin, getTicket);
router.patch("/:id/status", protect, admin, updateTicketStatus);
router.delete("/:id", protect, admin, deleteTicket);

export default router;

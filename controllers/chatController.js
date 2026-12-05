import prisma from "../prisma/client.js";

const ALLOWED_STATUSES = ["Pending", "In Progress", "Resolved"];

// Create Support Ticket — guest ya logged-in dono raise kar sakte hain
export const createTicket = async (req, res) => {
  try {
    const { name, mobile, orderId, issue } = req.body;

    if (!name || !mobile || !issue) {
      return res.status(400).json({
        success: false,
        message: "Name, mobile and issue are required",
      });
    }

    const ticket = await prisma.supportTicket.create({
      data: {
        userId: req.user?.id || null,
        guestId: req.user ? null : req.guestId || null,
        name,
        mobile,
        orderId: orderId || null,
        issue,
      },
    });

    res.status(201).json({
      success: true,
      message: "Support ticket raised successfully",
      ticket,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Get Logged-in User's Own Tickets
export const getMyTickets = async (req, res) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, count: tickets.length, tickets });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Get All Tickets — Admin only, optional ?status= filter
export const getTickets = async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) {
      filter.status = req.query.status;
    }

    const tickets = await prisma.supportTicket.findMany({
      where: filter,
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, count: tickets.length, tickets });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Get Single Ticket — Admin only
export const getTicket = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ticket ID" });
    }

    const ticket = await prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket not found" });
    }

    res.json({ success: true, ticket });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Update Ticket Status — Admin only
export const updateTicketStatus = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ticket ID" });
    }

    const { status } = req.body;
    if (!ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Status must be one of: ${ALLOWED_STATUSES.join(", ")}`,
      });
    }

    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Ticket not found" });
    }

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: { status },
    });

    res.json({ success: true, message: "Ticket status updated", ticket });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Delete Ticket — Admin only
export const deleteTicket = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ticket ID" });
    }

    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Ticket not found" });
    }

    await prisma.supportTicket.delete({ where: { id } });

    res.json({ success: true, message: "Ticket deleted successfully" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

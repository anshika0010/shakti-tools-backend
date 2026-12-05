import prisma from "../prisma/client.js";
import transporter from "../config/mailer.js";

const escapeHtml = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Public — contact form submit
export const submitContact = async (req, res) => {
  try {
    const { name, email, phone, subject, message } = req.body;

    if (!name?.trim() || !email?.trim() || !subject?.trim() || !message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Name, email, subject and message are required",
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ success: false, message: "Please enter a valid email" });
    }

    if (phone && !/^[0-9+\-\s]{7,15}$/.test(phone.trim())) {
      return res.status(400).json({ success: false, message: "Please enter a valid phone number" });
    }

    if (message.trim().length > 2000) {
      return res.status(400).json({ success: false, message: "Message is too long (max 2000 characters)" });
    }

    const saved = await prisma.contactMessage.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone?.trim() || null,
        subject: subject.trim(),
        message: message.trim(),
      },
    });

    // Admin ko email notification — fail ho jaye to bhi user ka response success rahe
    try {
      await transporter.sendMail({
        from: `"Shakti Tools & Hardware Store" <${process.env.EMAIL_FROM}>`,
        to: process.env.CONTACT_NOTIFY_EMAIL || process.env.EMAIL_FROM,
        replyTo: saved.email,
        subject: `New Contact Message: ${saved.subject}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px;">
            <h2>New Contact Form Message</h2>
            <p><strong>Name:</strong> ${escapeHtml(saved.name)}</p>
            <p><strong>Email:</strong> ${escapeHtml(saved.email)}</p>
            <p><strong>Phone:</strong> ${escapeHtml(saved.phone || "-")}</p>
            <p><strong>Subject:</strong> ${escapeHtml(saved.subject)}</p>
            <p><strong>Message:</strong></p>
            <p style="white-space: pre-wrap;">${escapeHtml(saved.message)}</p>
          </div>
        `,
      });
    } catch (mailErr) {
      console.error("Contact notify email failed:", mailErr.message);
    }

    res.status(201).json({
      success: true,
      message: "Thank you! Your message has been sent. We'll get back to you soon.",
    });
  } catch (error) {
    console.error("submitContact:", error);
    res.status(500).json({ success: false, message: "Could not send message. Please try again." });
  }
};

// Admin — saare messages (pagination + status filter)
export const getAllContactMessages = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;
    const { status } = req.query;

    const where = status ? { status } : {};

    const [messages, total] = await Promise.all([
      prisma.contactMessage.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.contactMessage.count({ where }),
    ]);

    res.json({
      success: true,
      count: messages.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      messages,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — status update (new / read / resolved)
export const updateContactStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!["new", "read", "resolved"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be new, read or resolved" });
    }

    const message = await prisma.contactMessage.update({
      where: { id: parseInt(req.params.id) },
      data: { status },
    });

    res.json({ success: true, message });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "Message not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — delete
export const deleteContactMessage = async (req, res) => {
  try {
    await prisma.contactMessage.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: "Message deleted" });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "Message not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};
import prisma from "../prisma/client.js";
import transporter from "../config/mailer.js";

const escapeHtml = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const STATUSES = ["new", "contacted", "quoted", "closed"];
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// Public — business quote form submit
export const submitBusinessQuote = async (req, res) => {
  try {
    const { need, name, company, phone, email, gstin } = req.body;

    if (!need?.trim() || !name?.trim() || !phone?.trim() || !email?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Requirement, name, WhatsApp number and email are required",
      });
    }

    if (need.trim().length > 2000) {
      return res.status(400).json({ success: false, message: "Requirement is too long (max 2000 characters)" });
    }

    if (name.trim().length > 100 || (company && company.trim().length > 150)) {
      return res.status(400).json({ success: false, message: "Name or company is too long" });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ success: false, message: "Please enter a valid email" });
    }

    // Frontend pattern ke saath match: + digits space dash, aur kam se kam 10 digits
    const phoneTrim = phone.trim();
    const digitCount = phoneTrim.replace(/\D/g, "").length;
    if (!/^[+0-9\s-]{10,16}$/.test(phoneTrim) || digitCount < 10) {
      return res.status(400).json({ success: false, message: "Please enter a valid WhatsApp number" });
    }

    const gstinClean = gstin?.trim().toUpperCase() || null;
    if (gstinClean && !GSTIN_REGEX.test(gstinClean)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 15-character GSTIN" });
    }

    const saved = await prisma.businessQuote.create({
      data: {
        need: need.trim(),
        name: name.trim(),
        company: company?.trim() || null,
        phone: phoneTrim,
        email: email.trim().toLowerCase(),
        gstin: gstinClean,
      },
    });

    // Admin ko email notification — fail ho jaye to bhi user ka response success rahe
    try {
      await transporter.sendMail({
        from: `"Shakti Tools & Hardware Store" <${process.env.EMAIL_FROM}>`,
        to: process.env.QUOTE_NOTIFY_EMAIL || process.env.CONTACT_NOTIFY_EMAIL || process.env.EMAIL_FROM,
        replyTo: saved.email,
        subject: `New Business Quote Request #${saved.id}${saved.company ? ` — ${saved.company}` : ""}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px;">
            <h2>New Business Quote Request</h2>
            <p><strong>Name:</strong> ${escapeHtml(saved.name)}</p>
            <p><strong>Company:</strong> ${escapeHtml(saved.company || "-")}</p>
            <p><strong>WhatsApp:</strong> ${escapeHtml(saved.phone)}</p>
            <p><strong>Email:</strong> ${escapeHtml(saved.email)}</p>
            <p><strong>GSTIN:</strong> ${escapeHtml(saved.gstin || "-")}</p>
            <p><strong>Requirement:</strong></p>
            <p style="white-space: pre-wrap;">${escapeHtml(saved.need)}</p>
          </div>
        `,
      });
    } catch (mailErr) {
      console.error("Business quote notify email failed:", mailErr.message);
    }

    res.status(201).json({
      success: true,
      message: "Quote request sent! We'll reply on WhatsApp or email within working hours.",
      id: saved.id,
    });
  } catch (error) {
    console.error("submitBusinessQuote:", error);
    res.status(500).json({ success: false, message: "Could not send quote request. Please try again." });
  }
};

// Admin — saari quote requests (pagination + status filter + search)
export const getAllBusinessQuotes = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;
    const { status, search } = req.query;

    const where = {};
    if (status) where.status = status;
    if (search?.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        { gstin: { contains: q, mode: "insensitive" } },
      ];
    }

    const [quotes, total] = await Promise.all([
      prisma.businessQuote.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: limit }),
      prisma.businessQuote.count({ where }),
    ]);

    res.json({
      success: true,
      count: quotes.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      quotes,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — single quote
export const getBusinessQuoteById = async (req, res) => {
  try {
    const quote = await prisma.businessQuote.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!quote) return res.status(404).json({ success: false, message: "Quote request not found" });
    res.json({ success: true, quote });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — status update (new / contacted / quoted / closed)
export const updateBusinessQuoteStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `Status must be one of: ${STATUSES.join(", ")}` });
    }

    const quote = await prisma.businessQuote.update({
      where: { id: parseInt(req.params.id) },
      data: { status },
    });

    res.json({ success: true, quote });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "Quote request not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — delete
export const deleteBusinessQuote = async (req, res) => {
  try {
    await prisma.businessQuote.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: "Quote request deleted" });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "Quote request not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

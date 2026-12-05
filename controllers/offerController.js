import prisma from "../prisma/client.js";

// Create Offer (Admin)
export const createOffer = async (req, res) => {
  try {
    const { name, triggerProductId, triggerQuantity, freeProductId, freeQuantity, startsAt, endsAt } = req.body;

    if (!name || !triggerProductId || !freeProductId) {
      return res.status(400).json({ success: false, message: "Name, trigger product and free product are required" });
    }

    const offer = await prisma.offer.create({
      data: {
        name,
        triggerProductId: parseInt(triggerProductId),
        triggerQuantity: triggerQuantity ? parseInt(triggerQuantity) : 1,
        freeProductId: parseInt(freeProductId),
        freeQuantity: freeQuantity ? parseInt(freeQuantity) : 1,
        startsAt: startsAt ? new Date(startsAt) : null,
        endsAt: endsAt ? new Date(endsAt) : null,
      },
      include: { triggerProduct: true, freeProduct: true },
    });

    res.status(201).json({ success: true, offer });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Active Offers — Public 
export const getActiveOffers = async (req, res) => {
  try {
    const now = new Date();
    const offers = await prisma.offer.findMany({
      where: {
        isActive: true,
        OR: [
          { startsAt: null },
          { startsAt: { lte: now } },
        ],
        AND: [
          {
            OR: [{ endsAt: null }, { endsAt: { gte: now } }],
          },
        ],
      },
      include: {
        triggerProduct: { select: { id: true, name: true, slug: true, featuredimg: true } },
        freeProduct: { select: { id: true, name: true, slug: true, featuredimg: true } },
      },
    });

    res.json({ success: true, offers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Offer For a Specific Product — product detail page pe "This offer applies!" dikhane ke liए
export const getOfferForProduct = async (req, res) => {
  try {
    const productId = parseInt(req.params.productId);
    const now = new Date();

    const offer = await prisma.offer.findFirst({
      where: {
        triggerProductId: productId,
        isActive: true,
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
      },
      include: {
        triggerProduct: { select: { id: true, name: true } },
        freeProduct: { select: { id: true, name: true, slug: true, featuredimg: true } },
      },
    });

    res.json({ success: true, offer: offer || null });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update/Delete 
export const updateOffer = async (req, res) => {
  try {
    const offer = await prisma.offer.update({
      where: { id: parseInt(req.params.id) },
      data: req.body,
    });
    res.json({ success: true, offer });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteOffer = async (req, res) => {
  try {
    await prisma.offer.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: "Offer deleted" });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAllOffersAdmin = async (req, res) => {
  try {
    const offers = await prisma.offer.findMany({
      include: { triggerProduct: true, freeProduct: true },
      orderBy: { createdAt: "desc" },
    });
    res.json({ success: true, offers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
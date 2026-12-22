import prisma from "../prisma/client.js";
import cloudinary from "../config/cloudinary.js";

const uploadToCloudinary = async (file) => {
  const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const result = await cloudinary.uploader.upload(base64, { folder: "shaktitools/featured-banners" });
  return result.secure_url;
};

// Create Featured Banner (Admin)
export const createFeaturedBanner = async (req, res) => {
  try {
    const { title, subtitle, link, linkType, buttonText, position, displayOrder, isActive } = req.body;

    if (!title) {
      return res.status(400).json({ success: false, message: "Title is required" });
    }

    const desktopFile = req.files?.image?.[0];
    if (!desktopFile) {
      return res.status(400).json({ success: false, message: "Banner image is required" });
    }

    const image = await uploadToCloudinary(desktopFile);

    let mobileImage = null;
    if (req.files?.mobileImage?.[0]) {
      mobileImage = await uploadToCloudinary(req.files.mobileImage[0]);
    }

    const banner = await prisma.featuredBanner.create({
      data: {
        title,
        subtitle: subtitle || null,
        image,
        mobileImage,
        link: link || null,
        linkType: linkType || "product",
        buttonText: buttonText || null,
        position: position || "home",
        displayOrder: displayOrder ? parseInt(displayOrder) : 0,
        isActive: isActive === "true" || isActive === true || isActive === undefined,
      },
    });

    res.status(201).json({ success: true, banner });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Banners — Public (sirf active, position se filter kar sakte hain)
export const getFeaturedBanners = async (req, res) => {
  try {
    const { position } = req.query;

    const banners = await prisma.featuredBanner.findMany({
      where: {
        isActive: true,
        ...(position && { position }),
      },
      orderBy: { displayOrder: "asc" },
    });

    res.json({ success: true, count: banners.length, banners });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Banners — Admin (active + inactive)
export const getAllFeaturedBannersAdmin = async (req, res) => {
  try {
    const banners = await prisma.featuredBanner.findMany({
      orderBy: { displayOrder: "asc" },
    });
    res.json({ success: true, count: banners.length, banners });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Single Banner (Admin)
export const getFeaturedBanner = async (req, res) => {
  try {
    const banner = await prisma.featuredBanner.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!banner) {
      return res.status(404).json({ success: false, message: "Banner not found" });
    }
    res.json({ success: true, banner });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Banner (Admin)
export const updateFeaturedBanner = async (req, res) => {
  try {
    const bannerId = parseInt(req.params.id);
    const existing = await prisma.featuredBanner.findUnique({ where: { id: bannerId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Banner not found" });
    }

    const { title, subtitle, link, linkType, buttonText, position, displayOrder, isActive } = req.body;

    let image = existing.image;
    if (req.files?.image?.[0]) {
      image = await uploadToCloudinary(req.files.image[0]);
    }

    let mobileImage = existing.mobileImage;
    if (req.files?.mobileImage?.[0]) {
      mobileImage = await uploadToCloudinary(req.files.mobileImage[0]);
    }

    const banner = await prisma.featuredBanner.update({
      where: { id: bannerId },
      data: {
        title: title || existing.title,
        subtitle: subtitle !== undefined ? subtitle : existing.subtitle,
        image,
        mobileImage,
        link: link !== undefined ? link : existing.link,
        linkType: linkType || existing.linkType,
        buttonText: buttonText !== undefined ? buttonText : existing.buttonText,
        position: position || existing.position,
        displayOrder: displayOrder !== undefined ? parseInt(displayOrder) : existing.displayOrder,
        isActive: isActive !== undefined ? (isActive === "true" || isActive === true) : existing.isActive,
      },
    });

    res.json({ success: true, banner });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete Banner (Admin)
export const deleteFeaturedBanner = async (req, res) => {
  try {
    const banner = await prisma.featuredBanner.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!banner) {
      return res.status(404).json({ success: false, message: "Banner not found" });
    }
    await prisma.featuredBanner.delete({ where: { id: banner.id } });
    res.json({ success: true, message: "Banner deleted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
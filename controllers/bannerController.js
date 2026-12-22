import prisma from "../prisma/client.js";
import { getOrSet, invalidate } from "../lib/cache.js";
import { keys } from "../lib/keys.js";
import cloudinary from "../config/cloudinary.js";

// Helper —  Cloudinary pe upload file to cloudinary
const uploadImage = async (file) => {
  const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const result = await cloudinary.uploader.upload(base64, { folder: "shaktitools/banners" });
  return result.secure_url;
};

// Admin — create new banner
export const createBanner = async (req, res) => {
  try {
    const { title, link, linkType, order, isActive } = req.body;

    const desktopFile = req.files?.desktopImage?.[0];
    const mobileFile = req.files?.mobileImage?.[0];

    if (!desktopFile || !mobileFile) {
      return res.status(400).json({ success: false, message: "Both desktop and mobile images are required" });
    }

    //  Cloudinary upload
    const [desktopImage, mobileImage] = await Promise.all([
      uploadImage(desktopFile),
      uploadImage(mobileFile),
    ]);

    const banner = await prisma.banner.create({
      data: {
        title: title || null,
        desktopImage,  
        mobileImage,   
        link: link || null,
        linkType: linkType || "product",
        order: order ? parseInt(order) : 0,
        isActive: isActive === "true" || isActive === true || isActive === undefined,
      },
    });
await invalidate(keys.banners());
    res.status(201).json({ success: true, message: "Banner created successfully", banner });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Public — website pe dikhाने ke liye, sirf active banners, order se sorted
export const getBanners = async (req, res) => {
  try {
    const banners = await getOrSet(keys.banners(), 3600, () =>
      prisma.banner.findMany({
        where: { isActive: true },
        orderBy: { order: "asc" },
      })
    );

    res.json({ success: true, count: banners.length, banners });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — sab banners (active + inactive)
export const getAllBannersAdmin = async (req, res) => {
  try {
    const banners = await prisma.banner.findMany({
      orderBy: { order: "asc" },
    });

    res.json({ success: true, count: banners.length, banners });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — single banner
export const getBanner = async (req, res) => {
  try {
    const banner = await prisma.banner.findUnique({
      where: { id: parseInt(req.params.id) },
    });

    if (!banner) {
      return res.status(404).json({ success: false, message: "Banner not found" });
    }

    res.json({ success: true, banner });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — update banner
export const updateBanner = async (req, res) => {
  try {
    const { title, link, linkType, order, isActive } = req.body;

    const existing = await prisma.banner.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Banner not found" });
    }

    let desktopImage = existing.desktopImage;
    let mobileImage = existing.mobileImage;

    if (req.files?.desktopImage?.[0]) {
      desktopImage = await uploadImage(req.files.desktopImage[0]);
    }
    if (req.files?.mobileImage?.[0]) {
      mobileImage = await uploadImage(req.files.mobileImage[0]);
    }

    const banner = await prisma.banner.update({
      where: { id: existing.id },
      data: {
        title: title !== undefined ? title : existing.title,
        desktopImage,
        mobileImage,
        link: link !== undefined ? link : existing.link,
        linkType: linkType || existing.linkType,
        order: order !== undefined ? parseInt(order) : existing.order,
        isActive: isActive !== undefined ? (isActive === "true" || isActive === true) : existing.isActive,
      },
    });
await invalidate(keys.banners());
    res.json({ success: true, message: "Banner updated successfully", banner });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — delete banner
export const deleteBanner = async (req, res) => {
  try {
    const banner = await prisma.banner.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!banner) {
      return res.status(404).json({ success: false, message: "Banner not found" });
    }

    await prisma.banner.delete({ where: { id: banner.id } });
await invalidate(keys.banners());
    res.json({ success: true, message: "Banner deleted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
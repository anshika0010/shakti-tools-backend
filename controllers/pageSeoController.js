import prisma from "../prisma/client.js";



// Public — kisi bhi page ki SEO fetch karein (frontend <Head> tags ke liए)
export const getPageSeo = async (req, res) => {
  try {
    const { pageKey } = req.params;

    const pageSeo = await prisma.pageSeo.findUnique({ where: { pageKey } });

    if (!pageSeo) {
      // NAYA — agar SEO set nahi hai, default fallback dें (crash na ho)
      return res.json({
        success: true,
        pageSeo: {
          pageKey,
          metaTitle: "Shakti Tools & Hardware Store®",
          metaDescription: "Buy digital and analog multimeters, clamp meters, power tools, hand tools and measuring instruments online at Shakti Tools & Hardware Store®, Chandni Chowk, Delhi. Genuine brands, delivery across India.",
          robots: "index, follow",
        },
      });
    }

    res.json({ success: true, pageSeo });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Admin — saari pages ki SEO list (dashboard ke liए)
export const getAllPagesSeo = async (req, res) => {
  try {
    const pages = await prisma.pageSeo.findMany({ orderBy: { pageKey: "asc" } });
    res.json({ success: true, pages });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const upsertPageSeo = async (req, res) => {
  try {
    const { pageKey } = req.params;
    const {
      pageLabel, // NAYA
      metaTitle, metaDescription, keywords, canonical, robots,
      ogTitle, ogDescription, ogImage, ogUrl,
      twitterCard, twitterTitle, twitterDescription, twitterImage,
      schemaJson,
    } = req.body;

    if (!pageKey) {
      return res.status(400).json({ success: false, message: "Page key is required" });
    }

    const pageSeo = await prisma.pageSeo.upsert({
      where: { pageKey },
      update: {
        pageLabel, // NAYA
        metaTitle, metaDescription, keywords, canonical, robots,
        ogTitle, ogDescription, ogImage, ogUrl,
        twitterCard, twitterTitle, twitterDescription, twitterImage,
        schemaJson,
      },
      create: {
        pageKey,
        pageLabel: pageLabel || pageKey, // NAYA — agar label na ho to key hi use karo
        metaTitle, metaDescription, keywords, canonical, robots,
        ogTitle, ogDescription, ogImage, ogUrl,
        twitterCard, twitterTitle, twitterDescription, twitterImage,
        schemaJson,
      },
    });

    res.json({ success: true, pageSeo });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// NAYA — Admin naya page add kare (sirf key + label, baaki SEO baad mein bhare)
export const createPage = async (req, res) => {
  try {
    const { pageKey, pageLabel } = req.body;

    if (!pageKey || !pageLabel) {
      return res.status(400).json({ success: false, message: "Page key and label are required" });
    }

    const slug = pageKey.toLowerCase().trim().replace(/\s+/g, "-");

    const existing = await prisma.pageSeo.findUnique({ where: { pageKey: slug } });
    if (existing) {
      return res.status(400).json({ success: false, message: "This page already exists" });
    }

    const page = await prisma.pageSeo.create({
      data: { pageKey: slug, pageLabel },
    });

    res.status(201).json({ success: true, page });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// NAYA — Admin page delete kare
export const deletePage = async (req, res) => {
  try {
    const { pageKey } = req.params;
    await prisma.pageSeo.delete({ where: { pageKey } });
    res.json({ success: true, message: "Page deleted successfully" });
  } catch (error) {
    if (error.code === "P2025") {
      return res.status(404).json({ success: false, message: "Page not found" });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};
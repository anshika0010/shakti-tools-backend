import prisma from "../prisma/client.js";
import cloudinary from "../config/cloudinary.js";

const uploadToCloudinary = async (file) => {
  const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const result = await cloudinary.uploader.upload(base64, { folder: "shaktitools/blogs" });
  return result.secure_url;
};

// NAYA — multipart se seo nested object aata hai, booleans "true"/"false" string ban jaate hain
const parseSeo = (seo) => {
  const parsed = typeof seo === "string" ? JSON.parse(seo) : seo;
  if (parsed?.structuredData && typeof parsed.structuredData.enabled === "string") {
    parsed.structuredData.enabled = parsed.structuredData.enabled === "true";
  }
  return parsed;
};

// Create Blog (Admin)
export const createBlog = async (req, res) => {
  try {
    const {
      title, excerpt, content, author, category, tags,
      metaTitle, metaDescription, status, readTime, faqs, seo, // NAYA — faqs, seo liya
    } = req.body;

    if (!title || !content) {
      return res.status(400).json({ success: false, message: "Title and content are required" });
    }

    let featuredImage = null;
    if (req.file) {
      featuredImage = await uploadToCloudinary(req.file);
    }

    const slug = title.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");

    const parsedTags = typeof tags === "string" ? JSON.parse(tags) : tags;
    const parsedFaqs = typeof faqs === "string" ? JSON.parse(faqs) : faqs; // NAYA
    const parsedSeo = seo !== undefined ? parseSeo(seo) : undefined; // NAYA

    const isPublished = status === "published";

    // NAYA — transaction ke andar, blog + faqs dono ek saath
    const blog = await prisma.$transaction(async (tx) => {
      const newBlog = await tx.blog.create({
        data: {
          title,
          slug,
          excerpt: excerpt || null,
          content,
          featuredImage,
          author: author || "Admin",
          category: category || null,
          tags: parsedTags || [],
          status: status || "draft",
          metaTitle: metaTitle || title,
          metaDescription: metaDescription || excerpt || null,
          seo: parsedSeo, // NAYA
          readTime: readTime ? parseInt(readTime) : null,
          publishedAt: isPublished ? new Date() : null,
        },
      });

      // NAYA — FAQs create karein agar diए hain
      if (parsedFaqs && parsedFaqs.length > 0) {
        await tx.blogFaq.createMany({
          data: parsedFaqs.map((f, index) => ({
            blogId: newBlog.id,
            question: f.question,
            answer: f.answer,
            displayOrder: f.displayOrder ?? index,
          })),
        });
      }

      return tx.blog.findUnique({
        where: { id: newBlog.id },
        include: { faqs: true }, // NAYA — response mein bhi dikhे
      });
    });

    res.status(201).json({ success: true, blog });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Blogs — Public, sirf published
export const getBlogs = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 10);
    const skip = (page - 1) * limit;
    const category = req.query.category;

    const where = {
      status: "published",
      ...(category && { category }),
      // NAYA — "include" yahaan se HATA DIYA (galat jagah tha)
    };

    const [blogs, total] = await Promise.all([
      prisma.blog.findMany({
        where,
        select: {
          id: true, title: true, slug: true, excerpt: true,
          featuredImage: true, author: true, category: true,
          readTime: true, publishedAt: true,
        },
        orderBy: { publishedAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.blog.count({ where }),
    ]);

    res.json({
      success: true,
      count: blogs.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      blogs,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Blogs — Admin (draft + published dono)
export const getAllBlogsAdmin = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1); // NAYA
    const limit = Math.min(50, Number(req.query.limit) || 20); // NAYA
    const skip = (page - 1) * limit; // NAYA

    const [blogs, total] = await Promise.all([ // NAYA
      prisma.blog.findMany({
        orderBy: { createdAt: "desc" },
        skip, // NAYA
        take: limit, // NAYA
      }),
      prisma.blog.count(), // NAYA
    ]);

    res.json({
      success: true,
      count: blogs.length,
      total, // NAYA
      page, // NAYA
      totalPages: Math.ceil(total / limit), // NAYA
      blogs,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Single Blog (by slug) — Public, view count bhi badhाता hai
export const getBlog = async (req, res) => {
  try {
    const blog = await prisma.blog.findFirst({
      where: { slug: req.params.slug, status: "published" },
    });

    if (!blog) {
      return res.status(404).json({ success: false, message: "Blog not found" });
    }

    // View count badhaएं
    await prisma.blog.update({
      where: { id: blog.id },
      data: { viewCount: { increment: 1 } },
    });

    res.json({ success: true, blog });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Single Blog by ID — Admin (draft bhi dekh sake)
export const getBlogAdmin = async (req, res) => {
  try {
    const blog = await prisma.blog.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { faqs: true }, // NAYA — FAQs bhi saath mein aayenge
    });
    if (!blog) {
      return res.status(404).json({ success: false, message: "Blog not found" });
    }
    res.json({ success: true, blog });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Blog (Admin)
export const updateBlog = async (req, res) => {
  try {
    const blogId = parseInt(req.params.id);
    const existing = await prisma.blog.findUnique({ where: { id: blogId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Blog not found" });
    }

    const {
      title, excerpt, content, author, category, tags,
      metaTitle, metaDescription, status, readTime, faqs, seo, // NAYA — faqs, seo liya
    } = req.body;

    let featuredImage = existing.featuredImage;
    if (req.file) {
      featuredImage = await uploadToCloudinary(req.file);
    }

    const parsedTags = tags !== undefined ? (typeof tags === "string" ? JSON.parse(tags) : tags) : existing.tags;
    const parsedFaqs = faqs !== undefined ? (typeof faqs === "string" ? JSON.parse(faqs) : faqs) : undefined; // NAYA
    const parsedSeo = seo !== undefined ? parseSeo(seo) : undefined; // NAYA — undefined = change nahi

    const wasPublished = existing.status === "published";
    const willBePublished = status === "published";
    const publishedAt = !wasPublished && willBePublished ? new Date() : existing.publishedAt;

    // NAYA — transaction ke andar, blog update + faqs update dono ek saath
    const blog = await prisma.$transaction(async (tx) => {
      await tx.blog.update({
        where: { id: blogId },
        data: {
          title: title || existing.title,
          ...(title && { slug: title.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") }),
          excerpt: excerpt !== undefined ? excerpt : existing.excerpt,
          content: content || existing.content,
          featuredImage,
          author: author || existing.author,
          category: category !== undefined ? category : existing.category,
          tags: parsedTags,
          status: status || existing.status,
          metaTitle: metaTitle !== undefined ? metaTitle : existing.metaTitle,
          metaDescription: metaDescription !== undefined ? metaDescription : existing.metaDescription,
          seo: parsedSeo, // NAYA
          readTime: readTime ? parseInt(readTime) : existing.readTime,
          publishedAt,
        },
      });

      // NAYA — FAQs update karein (agar diए gए hain)
      if (parsedFaqs !== undefined) {
        await tx.blogFaq.deleteMany({ where: { blogId } });
        if (parsedFaqs.length > 0) {
          await tx.blogFaq.createMany({
            data: parsedFaqs.map((f, index) => ({
              blogId,
              question: f.question,
              answer: f.answer,
              displayOrder: f.displayOrder ?? index,
            })),
          });
        }
      }

      return tx.blog.findUnique({
        where: { id: blogId },
        include: { faqs: true }, // NAYA
      });
    });

    res.json({ success: true, blog });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete Blog (Admin)
export const deleteBlog = async (req, res) => {
  try {
    const blog = await prisma.blog.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!blog) {
      return res.status(404).json({ success: false, message: "Blog not found" });
    }
    await prisma.blog.delete({ where: { id: blog.id } });
    res.json({ success: true, message: "Blog deleted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
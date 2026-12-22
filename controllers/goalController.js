import prisma from "../prisma/client.js";
import cloudinary from "../config/cloudinary.js";

const uploadToCloudinary = async (file) => {
  const base64 = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
  const result = await cloudinary.uploader.upload(base64, { folder: "shaktitools/goals" });
  return result.secure_url;
};

// Create Goal (Admin) — jaise "Fat Loss", "Weight Gain"
export const createGoal = async (req, res) => {
  try {
    const { name, description, displayOrder } = req.body;

    if (!name) {
      return res.status(400).json({ success: false, message: "Goal name is required" });
    }

    let image = null;
    if (req.file) {
      image = await uploadToCloudinary(req.file);
    }

    const slug = name.toLowerCase().trim().replace(/\s+/g, "-");

    const goal = await prisma.goal.create({
      data: {
        name,
        slug,
        image,
        description: description || null,
        displayOrder: displayOrder ? parseInt(displayOrder) : 0,
      },
    });

    res.status(201).json({ success: true, goal });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Goals — Public (for homepage "Shop by Goal" section)
export const getGoals = async (req, res) => {
  try {
    const goals = await prisma.goal.findMany({
      where: { isActive: true },
      orderBy: { displayOrder: "asc" },
    });
    res.json({ success: true, goals });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Products By Goal — Public (jab user "Fat Loss" click kare, ye API products deगi)
export const getProductsByGoal = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const goal = await prisma.goal.findUnique({ where: { slug: req.params.slug } });
    if (!goal) {
      return res.status(404).json({ success: false, message: "Goal not found" });
    }

    // NAYA — pehle saare productGoal fetch karein (bina where product ke andar)
    const productGoals = await prisma.productGoal.findMany({
      where: { goalId: goal.id },
      include: {
        product: {
          include: { category: true, variants: true }, // NAYA — where hataya yahaan se
        },
      },
    });

    // NAYA — ab filter karein sirf active products, aur manually pagination karein
    const activeProducts = productGoals
      .map((pg) => pg.product)
      .filter((p) => p && p.status === "active");

    const total = activeProducts.length;
    const paginatedProducts = activeProducts.slice(skip, skip + limit);

    res.json({
      success: true,
      goal,
      count: paginatedProducts.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      products: paginatedProducts,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Goal (Admin)
export const updateGoal = async (req, res) => {
  try {
    const goalId = parseInt(req.params.id);
    const existing = await prisma.goal.findUnique({ where: { id: goalId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Goal not found" });
    }

    const { name, description, displayOrder, isActive } = req.body;

    let image = existing.image;
    if (req.file) {
      image = await uploadToCloudinary(req.file);
    }

    const goal = await prisma.goal.update({
      where: { id: goalId },
      data: {
        name: name || existing.name,
        ...(name && { slug: name.toLowerCase().trim().replace(/\s+/g, "-") }),
        image,
        description: description !== undefined ? description : existing.description,
        displayOrder: displayOrder !== undefined ? parseInt(displayOrder) : existing.displayOrder,
        isActive: isActive !== undefined ? (isActive === "true" || isActive === true) : existing.isActive,
      },
    });

    res.json({ success: true, goal });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete Goal (Admin)
export const deleteGoal = async (req, res) => {
  try {
    const goal = await prisma.goal.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!goal) {
      return res.status(404).json({ success: false, message: "Goal not found" });
    }
    await prisma.goal.delete({ where: { id: goal.id } });
    res.json({ success: true, message: "Goal deleted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Assign Goals To A Product (Admin) — kaunse products kaunse goals mein hain
export const assignGoalsToProduct = async (req, res) => {
  try {
    const { productId, goalIds } = req.body; // goalIds: array, jaise [1, 3]

    if (!productId || !Array.isArray(goalIds)) {
      return res.status(400).json({ success: false, message: "productId and goalIds (array) are required" });
    }

    const product = await prisma.product.findUnique({ where: { id: parseInt(productId) } });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    // Purane assignments hata kar naye set karein
    await prisma.productGoal.deleteMany({ where: { productId: parseInt(productId) } });

    await prisma.productGoal.createMany({
      data: goalIds.map((goalId) => ({
        productId: parseInt(productId),
        goalId: parseInt(goalId),
      })),
      skipDuplicates: true,
    });

    const updatedGoals = await prisma.productGoal.findMany({
      where: { productId: parseInt(productId) },
      include: { goal: true },
    });

    res.json({ success: true, message: "Goals assigned successfully", goals: updatedGoals });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Goals — Admin (active + inactive dono)
export const getAllGoalsAdmin = async (req, res) => {
  try {
    const goals = await prisma.goal.findMany({
      orderBy: { displayOrder: "asc" },
    });
    res.json({ success: true, count: goals.length, goals });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
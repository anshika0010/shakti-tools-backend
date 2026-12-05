import prisma from "../prisma/client.js";

const toSlug = (s) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const createAttribute = async (req, res) => {
  try {
    const { name, unit, displayOrder } = req.body;
    if (!name?.trim())
      return res.status(400).json({ success: false, message: "Name required" });

    const attribute = await prisma.attribute.create({
      data: {
        name: name.trim(),
        slug: toSlug(name),
        unit: unit?.trim() || null,
        displayOrder: displayOrder ?? 0,
      },
    });
    res.status(201).json({ success: true, attribute });
  } catch (error) {
    if (error.code === "P2002")
      return res.status(409).json({ success: false, message: "Attribute already exists" });
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAttributes = async (req, res) => {
  try {
    const attributes = await prisma.attribute.findMany({
      where: { isActive: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
    });
    res.json({ success: true, count: attributes.length, attributes });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateAttribute = async (req, res) => {
  try {
    const { name, unit, displayOrder, isActive } = req.body;
    const attribute = await prisma.attribute.update({
      where: { id: parseInt(req.params.id) },
      data: {
        ...(name && { name: name.trim(), slug: toSlug(name) }),
        ...(unit !== undefined && { unit: unit?.trim() || null }),
        ...(displayOrder !== undefined && { displayOrder }),
        ...(isActive !== undefined && { isActive }),
      },
    });
    res.json({ success: true, attribute });
  } catch (error) {
    if (error.code === "P2025")
      return res.status(404).json({ success: false, message: "Attribute not found" });
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteAttribute = async (req, res) => {
  try {
    await prisma.attribute.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true, message: "Attribute deleted" });
  } catch (error) {
    if (error.code === "P2025")
      return res.status(404).json({ success: false, message: "Attribute not found" });
    res.status(500).json({ success: false, message: error.message });
  }
};
export const getAllAttributesAdmin = async (req, res) => {
  try {
    const attributes = await prisma.attribute.findMany({
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
    });
    res.json({ success: true, count: attributes.length, attributes });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
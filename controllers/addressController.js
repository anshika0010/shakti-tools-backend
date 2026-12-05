import prisma from "../prisma/client.js";

const MAX_ADDRESSES_PER_USER = 10; 

// Create Address
export const createAddress = async (req, res) => {
  try {
    const userId = req.user.id;

    const {
      fullName,
      mobile,
      alternateMobile,
      email,           // NAYA
      addressLine1,
      addressLine2,
      landmark,
      city,
      state,
      country,
      pincode,
      addressType,
      isDefault,
    } = req.body;

    if (!fullName || !mobile || !addressLine1 || !city || !state || !pincode) {
      return res.status(400).json({
        success: false,
        message: "Required address fields are missing",
      });
    }

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit mobile number",
      });
    }

    if (!/^\d{6}$/.test(pincode)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 6-digit pincode",
      });
    }

    // NAYA — email diya hai to format validate karein (optional field hai isliye undefined/empty allowed)
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address",
      });
    }

    const addressCount = await prisma.address.count({ where: { userId } });
    if (addressCount >= MAX_ADDRESSES_PER_USER) {
      return res.status(400).json({
        success: false,
        message: `You can only save up to ${MAX_ADDRESSES_PER_USER} addresses`,
      });
    }

    const isFirstAddress = addressCount === 0;
    const shouldBeDefault = isFirstAddress || isDefault === true;

    if (shouldBeDefault) {
      await prisma.address.updateMany({
        where: { userId },
        data: { isDefault: false },
      });
    }

    const address = await prisma.address.create({
      data: {
        userId,
        fullName,
        mobile,
        alternateMobile,
        email,          // NAYA
        addressLine1,
        addressLine2,
        landmark,
        city,
        state,
        country: country || "India",
        pincode,
        addressType: addressType || "Home",
        isDefault: shouldBeDefault,
      },
    });

    res.status(201).json({
      success: true,
      message: "Address added successfully",
      address,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Get All Addresses
export const getAddresses = async (req, res) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.user.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });

    res.json({
      success: true,
      count: addresses.length,
      addresses,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Get Single Address
export const getAddress = async (req, res) => {
  try {
    const address = await prisma.address.findFirst({
      where: { id: parseInt(req.params.id), userId: req.user.id },
    });

    if (!address) {
      return res.status(404).json({
        success: false,
        message: "Address not found",
      });
    }

    res.json({
      success: true,
      address,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Update Address
export const updateAddress = async (req, res) => {
  try {
    const existing = await prisma.address.findFirst({
      where: { id: parseInt(req.params.id), userId: req.user.id },
    });

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Address not found",
      });
    }

    // userId ko body se accidentally overwrite hone se bachao
    const { userId, ...updateData } = req.body;

    if (updateData.isDefault === true) {
      await prisma.address.updateMany({
        where: { userId: req.user.id },
        data: { isDefault: false },
      });
    }

    const address = await prisma.address.update({
      where: { id: existing.id },
      data: updateData,
    });

    res.json({
      success: true,
      message: "Address updated successfully",
      address,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Delete Address
export const deleteAddress = async (req, res) => {
  try {
    const address = await prisma.address.findFirst({
      where: { id: parseInt(req.params.id), userId: req.user.id },
    });

    if (!address) {
      return res.status(404).json({
        success: false,
        message: "Address not found",
      });
    }

    // Orders ke paas ab apna address snapshot hai, isliye link check ki zaroorat nahi
    await prisma.address.delete({ where: { id: address.id } });

    // Agar deleted address default tha, to kisi aur ko default bana do
    if (address.isDefault) {
      const nextAddress = await prisma.address.findFirst({
        where: { userId: req.user.id },
        orderBy: { createdAt: "desc" },
      });
      if (nextAddress) {
        await prisma.address.update({
          where: { id: nextAddress.id },
          data: { isDefault: true },
        });
      }
    }

    res.json({
      success: true,
      message: "Address deleted successfully",
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// Set Default Address
export const setDefaultAddress = async (req, res) => {
  try {
    const { id } = req.params;

    const address = await prisma.address.findFirst({
      where: { id: parseInt(id), userId: req.user.id },
    });

    if (!address) {
      return res.status(404).json({
        success: false,
        message: "Address not found",
      });
    }

    // Already default hai to unnecessary DB write mat karo
    if (address.isDefault) {
      return res.json({
        success: true,
        message: "This address is already default",
        address,
      });
    }

    await prisma.address.updateMany({
      where: { userId: req.user.id },
      data: { isDefault: false },
    });

    const updatedAddress = await prisma.address.update({
      where: { id: address.id },
      data: { isDefault: true },
    });

    res.json({
      success: true,
      message: "Default address updated successfully",
      address: updatedAddress,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};
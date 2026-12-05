import prisma from "../prisma/client.js";
import razorpay from "../config/razorpay.js";


// Order ka status + shipmentStatus dekh kar user-friendly display stage decide karta hai
function getDisplayStage(order) {
  if (order.status === "cancelled") return "cancelled";
  if (order.status === "delivered") return "delivered";
  if (order.shipmentStatus === "cancelled") return "confirmed";
  if (["in_transit", "out_for_delivery"].includes(order.shipmentStatus)) return "on_the_way";
  if (["awb_generated", "ready_for_pickup", "order_created"].includes(order.shipmentStatus)) return "ready_to_ship";
  if (order.status === "confirmed") return "confirmed";
  if (order.paymentStatus === "paid") return "confirmed";
   if (order.status === "pending") return "pending"; 
  return "placed";
}


// Order number generate karne ka helper — human-readable + unique
const generateOrderNumber = () => {
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.floor(1000 + Math.random() * 9000);
  return `ORD${timestamp}${random}`;
};

const COD_EXTRA_CHARGE = 49; 

// Place Order — Cart se Order banata hai
export const placeOrder = async (req, res) => {
  try {
    const { addressId, paymentMethod } = req.body;
    const userId = req.user.id;

    if (!addressId) {
      return res.status(400).json({ success: false, message: "Address is required" });
    }

    const address = await prisma.address.findFirst({
      where: { id: parseInt(addressId), userId },
    });
    if (!address) {
      return res.status(404).json({ success: false, message: "Address not found" });
    }

    const cart = await prisma.cart.findUnique({
      where: { userId },
      include: { items: { include: { product: true, variant: { include: { attributes: { include: { attribute: true } } } } } } }, 
    });

    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ success: false, message: "Your cart is empty" });
    }

    for (const item of cart.items) {
      if (!item.variantId || !item.variant) {
        return res.status(400).json({ success: false, message: `${item.product.name} has no variant selected` });
      }
      if (item.variant.stockQuantity < item.quantity) {
        return res.status(409).json({
          success: false,
          message: `${item.product.name} (${item.variant.flavour || ""}, ${item.variant.size}) has only ${item.variant.stockQuantity} units left`,
        });
      }
    }

    // NAYA — recalculateAndFetchCart use karke fresh, verified total lein (stale discount se bachne ke liए)
    const freshCart = await recalculateAndFetchCart(cart.id);
    const subtotal = freshCart.items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);

    const isCOD = (paymentMethod || "COD") === "COD";
    const shippingCost = isCOD ? COD_EXTRA_CHARGE : 0;
    const discountAmount = Number(freshCart.discountAmount) || 0; // NAYA — fresh discount
    const couponCode = freshCart.couponCode || null; // NAYA — fresh coupon (agar invalid ho gaya to yahan null hi hoga)
    const totalAmount = subtotal + shippingCost - discountAmount;

    const order = await prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber(),
          userId,
          addressId: address.id,
          shippingFullName: address.fullName,
          shippingMobile: address.mobile,
          shippingAddressLine1: address.addressLine1,
          shippingAddressLine2: address.addressLine2,
          shippingLandmark: address.landmark,
          shippingCity: address.city,
          shippingState: address.state,
          shippingCountry: address.country,
          shippingPincode: address.pincode,
          shippingAddressType: address.addressType,
          subtotal,
          shippingCost,
          couponCode,
          discountAmount,
          totalAmount,
          paymentMethod: isCOD ? "COD" : (paymentMethod || "COD"),
          paymentStatus: "pending",
          status: "pending",
        },
      });

      for (const item of cart.items) {
        const updated = await tx.productVariant.updateMany({
          where: { id: item.variantId, stockQuantity: { gte: item.quantity } },
          data: { stockQuantity: { decrement: item.quantity } },
        });

        if (updated.count === 0) {
          throw new Error(`${item.product.name} is out of stock`);
        }

        await tx.orderItem.create({
          data: {
            orderId: newOrder.id,
            productId: item.productId,
            variantId: item.variantId,
            productName: item.product.name,
            flavour: item.variant.flavour, // NAYA — item.flavour ki jagah item.variant.flavour (zyada reliable)
            size: item.variant.size,
            quantity: item.quantity,
            priceAtPurchase: item.price,
          },
        });
      }

      if (couponCode) {
        await tx.coupon.updateMany({
          where: { code: couponCode },
          data: { usedCount: { increment: 1 } },
        });
      }

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: { totalAmount: 0, couponCode: null, discountAmount: 0, finalAmount: 0 },
      });

      return newOrder;
    });

    const fullOrder = await prisma.order.findUnique({
      where: { id: order.id },
      include: {
        items: {
          include: {
            product: { select: { id: true, name: true, slug: true, featuredimg: true } }, // NAYA
            variant: { select: { id: true, image: true } }, // NAYA
          },
        },
        address: true,
      },
    });

    res.status(201).json({ success: true, message: "Order placed successfully", order: fullOrder });
  } catch (error) {
    if (error.message.includes("out of stock")) {
      return res.status(409).json({ success: false, message: error.message });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get All Orders (logged-in user ki)
export const getMyOrders = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1); // NAYA
    const limit = Math.min(50, Number(req.query.limit) || 10); // NAYA
    const skip = (page - 1) * limit; // NAYA

    const [orders, total] = await Promise.all([ // NAYA
      prisma.order.findMany({
        where: { userId: req.user.id },
        include: {
          items: {
            include: {
              variant: { select: { image: true, flavour: true, size: true } },
              product: { select: { featuredimg: true, slug: true } },
            },
          },
          address: true,
        },
        orderBy: { createdAt: "desc" },
        skip, // NAYA
        take: limit, // NAYA
      }),
      prisma.order.count({ where: { userId: req.user.id } }), // NAYA
    ]);

    const ordersWithStage = orders.map((order) => ({
      ...order,
      displayStage: getDisplayStage(order),
    }));

    res.json({
      success: true,
      count: ordersWithStage.length,
      total, // NAYA
      page, // NAYA
      totalPages: Math.ceil(total / limit), // NAYA
      orders: ordersWithStage,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Single Order
export const getOrder = async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: parseInt(req.params.id), userId: req.user.id },
      include: {
        items: {
          include: {
            variant: { select: { image: true, flavour: true, size: true } },
            product: { select: { featuredimg: true, slug: true } },
          },
        },
        address: true,
      },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // NAYA — displayStage add karein
    const orderWithStage = {
      ...order,
      displayStage: getDisplayStage(order),
    };

    res.json({ success: true, order: orderWithStage });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};



export const cancelOrder = async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: parseInt(req.params.id), userId: req.user.id },
      include: { items: true },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!["pending", "confirmed"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: "Order cannot be cancelled at this stage",
      });
    }

    // NAYA — agar payment ho chuki hai, Razorpay se refund initiate karein
    let refundInfo = null;
    if ((order.paymentStatus === "paid" || order.paymentStatus === "partial_paid") && order.razorpayPaymentId) {
      try {
        const refundAmount = order.paymentStatus === "partial_paid"
          ? Number(order.advanceAmount) // NAYA — COD advance wale case mein sirf advance refund
          : Number(order.totalAmount);

        const refund = await razorpay.payments.refund(order.razorpayPaymentId, {
          amount: Math.round(refundAmount * 100),
          speed: "normal",
          notes: { orderNumber: order.orderNumber, reason: "Order cancelled by customer" },
        });
        refundInfo = { id: refund.id, status: refund.status };
      } catch (refundError) {
        console.error("Refund failed:", refundError?.error ?? refundError);
        return res.status(500).json({
          success: false,
          message: "Order could not be cancelled — refund initiation failed. Please contact support.",
        });
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of order.items) {
        if (item.variantId) {
          await tx.productVariant.update({
            where: { id: item.variantId },
            data: { stockQuantity: { increment: item.quantity } },
          });
        }
      }

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: "cancelled",
          ...(refundInfo && { paymentStatus: "refunded" }), // NAYA
        },
      });
    });

    res.json({
      success: true,
      message: refundInfo ? "Order cancelled and refund initiated successfully" : "Order cancelled successfully",
      refund: refundInfo, // NAYA
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};


// controllers/orderController.js mein add karein
export const getOrderWithTracking = async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { items: true, address: true, user: { select: { name: true, email: true, phone: true } } },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    let tracking = null;
    if (order.awbCode) {
      try {
        const { velocityRequest } = await import("../services/velocityAuth.js");
        const result = await velocityRequest("POST", "/custom/api/v1/order-tracking", {
          awbs: [order.awbCode],
        });
        tracking = result.result[order.awbCode]?.tracking_data || null;
      } catch (err) {
        console.error("Tracking fetch failed:", err.message);
      }
    }

    res.json({ success: true, order, tracking });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ===== ADMIN CONTROLLERS =====

// Get All Orders (Admin)
export const getAllOrders = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const status = req.query.status;
    const paymentStatus = req.query.paymentStatus; // NAYA — payment status se bhi filter
    const where = {
      ...(status && { status }),
      ...(paymentStatus && { paymentStatus }), // NAYA
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          items: {
            include: {
              product: { select: { featuredimg: true, slug: true } }, // NAYA
              variant: { select: { image: true, flavour: true, size: true } }, // NAYA
            },
          },
          address: true,
          user: { select: { name: true, email: true, phone: true } }, // NAYA — phone bhi
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);

    const ordersWithStage = orders.map((order) => ({
      ...order,
      displayStage: getDisplayStage(order),
    }));

    res.json({
      success: true,
      count: ordersWithStage.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      orders: ordersWithStage,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Order Status (Admin)
export const updateOrderStatus = async (req, res) => {
  try {
    const { status, paymentStatus } = req.body;

    const validStatuses = ["pending", "confirmed", "dispatched", "shipped", "delivered", "cancelled"];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status value. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const order = await prisma.order.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // NAYA — agar delivered mark ho raha hai aur COD hai, payment bhi paid mark karein
    const finalPaymentStatus = paymentStatus
      || (status === "delivered" && order.paymentMethod === "COD" ? "paid" : undefined);

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: {
        ...(status && { status }),
        ...(finalPaymentStatus && { paymentStatus: finalPaymentStatus }), // NAYA
      },
    });

    res.json({ success: true, message: "Order status updated", order: updatedOrder });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Search Orders (Admin) by order ID , name and phone number
export const searchOrders = async (req, res) => {
  try {
    const { q } = req.query; // search query
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    if (!q || q.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: "Search query is required",
      });
    }

    const searchTerm = q.trim();

    const where = {
      OR: [
        { orderNumber: { contains: searchTerm, mode: "insensitive" } },
        { shippingFullName: { contains: searchTerm, mode: "insensitive" } },
        { shippingMobile: { contains: searchTerm } },
        { user: { name: { contains: searchTerm, mode: "insensitive" } } },
        { user: { phone: { contains: searchTerm } } },
        { user: { email: { contains: searchTerm, mode: "insensitive" } } },
      ],
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          items: true,
          address: true,
          user: { select: { id: true, name: true, email: true, phone: true } },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);

    res.json({
      success: true,
      count: orders.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      orders,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};






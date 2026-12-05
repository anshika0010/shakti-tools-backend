import mongoose from "mongoose";

const cartItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    quantity: {
      type: Number,
      default: 1,
      min: [1, "Quantity must be at least 1"],
    },
    flavour: String,
    size: String,
    price: {
      type: Number,
      required: true,
    },
  }
  // ⚠️ _id: false HATA diya — har item ko unique _id chahiye
  // taaki same product alag flavour/size ke saath sahi se update/delete ho sake
);

const cartSchema = new mongoose.Schema(
  {
    // Logged-in user ke liye
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    // Guest user ke liye (cookie based UUID)
    guestId: {
      type: String,
      default: null,
    },
    items: [cartItemSchema],
    totalAmount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// Partial unique indexes — ek user ka sirf 1 cart, ek guest ka sirf 1 cart
// ⚠️ $ne partial index filters mein supported nahi hai, isliye $type use kiya
cartSchema.index(
  { user: 1 },
  { unique: true, partialFilterExpression: { user: { $type: "objectId" } } }
);
cartSchema.index(
  { guestId: 1 },
  { unique: true, partialFilterExpression: { guestId: { $type: "string" } } }
);

const Cart = mongoose.model("Cart", cartSchema);
export default Cart;
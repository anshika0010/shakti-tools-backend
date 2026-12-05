import mongoose from "mongoose";

const wishlistSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    guestId: {
      type: String,
      default: null,
    },

    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// ✅ Ek user ka ek product sirf ek baar (partial index — sirf jab user null na ho)
// ⚠️ $ne partial index filters mein supported nahi hai, isliye $type use kiya
wishlistSchema.index(
  { user: 1, product: 1 },
  { unique: true, partialFilterExpression: { user: { $type: "objectId" } } }
);

// ✅ Ek guest ka ek product sirf ek baar
wishlistSchema.index(
  { guestId: 1, product: 1 },
  { unique: true, partialFilterExpression: { guestId: { $type: "string" } } }
);

const Wishlist = mongoose.model("Wishlist", wishlistSchema);
export default Wishlist;
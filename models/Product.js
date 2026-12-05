import mongoose from "mongoose";

const ProductSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
    },

    name: String,

    flipkartLink: String,
    amazonLink: String,
    cost2cost: String,

    category: String,

    title: String,
    description: String,

    seo: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    images: [String],

    featuredimg: String,

    variants: [
      {
        flavour: String,
        size: String,
        price: Number,
        image: String,
      },
    ],

    price: Number,
    discounted: Number,

    servings: [
      {
        size: String,
        price: Number,
      },
    ],

    flavours: [
      {
        name: String,
        images: [String],
      },
    ],

    keyBenefits: [String],

    whychooseus: [String],

    whoShouldUse: [String],

    howToUse: [String],

    whatToAvoid: [String],

    safetyInformation: [String],

    faqs: [
      {
        question: String,
        answer: String,
      },
    ],

    reviews: [
      {
        name: String,
        country: String,
        des: String,
      },
    ],
  },
  {
    timestamps: true,
  }
);

const Product = mongoose.model("Product", ProductSchema);

export default Product;
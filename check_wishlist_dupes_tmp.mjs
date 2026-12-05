import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();
import Wishlist from "./models/Wishlist.js";

await mongoose.connect(process.env.MONGO_URI);

const dupesByUser = await Wishlist.aggregate([
  { $match: { user: { $ne: null } } },
  { $group: { _id: { user: "$user", product: "$product" }, count: { $sum: 1 }, ids: { $push: "$_id" } } },
  { $match: { count: { $gt: 1 } } },
]);

const dupesByGuest = await Wishlist.aggregate([
  { $match: { guestId: { $ne: null } } },
  { $group: { _id: { guestId: "$guestId", product: "$product" }, count: { $sum: 1 }, ids: { $push: "$_id" } } },
  { $match: { count: { $gt: 1 } } },
]);

console.log("Duplicate user+product groups:", JSON.stringify(dupesByUser, null, 2));
console.log("Duplicate guestId+product groups:", JSON.stringify(dupesByGuest, null, 2));
console.log("Total wishlist docs:", await Wishlist.countDocuments());

await mongoose.disconnect();

// updatePrices.mjs
// Chalane ka tareeka:
//   npx tsx updatePrices.mjs          -> DRY RUN (kuch change nahi hoga)
//   npx tsx updatePrices.mjs --run    -> ACTUAL INSERT
//
// Price tumhare schema mein Product par nahi, ProductVariant par hai —
// isliye ye script har product ke liye variant rows banata hai.
//
// - Jin products ke Excel mein variations the (26), unke saare variants banenge
// - Baaki ke liye ek default variant banega (flavour/size null)
//
// Jin products ke variants PEHLE SE hain, unhe haath nahi lagayega.
// Isliye dobara chalana safe hai.

import fs from "fs";
import prisma from "./prisma/client.js";

const DRY_RUN = !process.argv.includes("--run");
const FILE = "./price-import.json";

// Agar tumhare ProductVariant schema mein flavour/size REQUIRED hain
// (String, String? nahi), to yahan null ki jagah "Regular" / "Standard" daal do
const NULL_FLAVOUR = null;
const NULL_SIZE = null;

const main = async () => {
  const rows = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const totalVariants = rows.reduce((n, r) => n + r.variants.length, 0);

  console.log(`\nFile mein ${rows.length} products, ${totalVariants} variants`);
  console.log(DRY_RUN ? "MODE: DRY RUN (DB nahi chhuyenge)\n" : "MODE: LIVE INSERT\n");

  const products = await prisma.product.findMany({
    where: { slug: { in: rows.map((r) => r.slug) } },
    select: {
      id: true,
      slug: true,
      name: true,
      _count: { select: { variants: true } },
    },
  });
  const bySlug = new Map(products.map((p) => [p.slug, p]));

  const toInsert = [];
  const notFound = [];
  const skipped = [];

  for (const row of rows) {
    const p = bySlug.get(row.slug);
    if (!p) {
      notFound.push(row.slug);
      continue;
    }
    if (p._count.variants > 0) {
      skipped.push(row.slug);
      continue;
    }
    toInsert.push({ product: p, variants: row.variants });
  }

  const insertCount = toInsert.reduce((n, t) => n + t.variants.length, 0);

  console.log(`Products DB mein mile:     ${products.length}`);
  console.log(`Variants already hain:     ${skipped.length} products (skip)`);
  console.log(`Products jinke banenge:    ${toInsert.length}`);
  console.log(`Kul variants banenge:      ${insertCount}`);
  console.log(`Product nahi mila:         ${notFound.length}`);

  if (notFound.length) {
    console.log("\n--- Ye slugs DB mein nahi mile ---");
    notFound.slice(0, 10).forEach((s) => console.log(`  ${s}`));
    if (notFound.length > 10) console.log(`  ...aur ${notFound.length - 10}`);
  }

  if (toInsert.length === 0) {
    console.log("\nKuch insert karne ko nahi hai.\n");
    return;
  }

  console.log("\n--- Pehle 5 (preview) ---");
  toInsert.slice(0, 5).forEach((t, i) => {
    console.log(`${i + 1}. ${t.product.name.slice(0, 55)}`);
    t.variants.forEach((v) => {
      const label = [v.flavour, v.size].filter(Boolean).join(" / ") || "(default)";
      const disc = v.discountedPrice ? ` → ₹${v.discountedPrice}` : " (no discount)";
      console.log(`     ${label}:  ₹${v.price}${disc}`);
    });
  });
  if (toInsert.length > 5) console.log(`   ...aur ${toInsert.length - 5} products`);

  if (DRY_RUN) {
    console.log("\nSab theek lage to chalao:  npx tsx updatePrices.mjs --run\n");
    return;
  }

  // Sabhi variants ek hi createMany mein
  const data = [];
  for (const t of toInsert) {
    for (const v of t.variants) {
      data.push({
        productId: t.product.id,
        flavour: v.flavour ?? NULL_FLAVOUR,
        size: v.size ?? NULL_SIZE,
        price: v.price,
        discountedPrice: v.discountedPrice,
        stockQuantity: 0,
      });
    }
  }

  const result = await prisma.productVariant.createMany({ data });
  console.log(`\n✔ ${result.count} variants ban gaye`);

  const withVariants = await prisma.product.count({
    where: { variants: { some: {} } },
  });
  const without = await prisma.product.count({
    where: { variants: { none: {} } },
  });
  console.log(`✔ ${withVariants} products ke variants hain`);
  console.log(`  ${without} products ab bhi bina price ke hain\n`);
};

main()
  .catch((e) => {
    console.error("\n✖ ERROR:", e.message);
    if (e.code) console.error("   Prisma code:", e.code);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

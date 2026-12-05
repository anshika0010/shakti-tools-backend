// importProducts.mjs
// Chalane ka tareeka:
//   node importProducts.mjs          -> DRY RUN (kuch insert nahi hoga, sirf dikhayega)
//   node importProducts.mjs --run    -> ACTUAL INSERT
//
// Dobara chalane par already-inserted products skip ho jayenge (slug se check hota hai)

import fs from "fs";
import prisma from "./prisma/client.js";

const DRY_RUN = !process.argv.includes("--run");
const FILE = "./products-import.json";

const main = async () => {
  const products = JSON.parse(fs.readFileSync(FILE, "utf8"));
  console.log(`\nFile mein ${products.length} products hain`);
  console.log(DRY_RUN ? "MODE: DRY RUN (DB nahi chhuyenge)\n" : "MODE: LIVE INSERT\n");

  // ---- 1. Uncategorized category ----
  let category = await prisma.category.findUnique({
    where: { slug: "uncategorized" },
  });

  if (!category) {
    if (DRY_RUN) {
      console.log('→ "Uncategorized" category banegi');
      category = { id: "<nayi-id>", name: "Uncategorized" };
    } else {
      category = await prisma.category.create({
        data: { name: "Uncategorized", slug: "uncategorized" },
      });
      console.log(`✔ Category bani: ${category.name} (id ${category.id})`);
    }
  } else {
    console.log(`✔ Category mili: ${category.name} (id ${category.id})`);
  }

  // ---- 2. Jo slugs already DB mein hain ----
  const existing = await prisma.product.findMany({
    where: { slug: { in: products.map((p) => p.slug) } },
    select: { slug: true },
  });
  const existingSlugs = new Set(existing.map((p) => p.slug));

  const toInsert = products.filter((p) => !existingSlugs.has(p.slug));

  console.log(`\nAlready DB mein: ${existingSlugs.size}`);
  console.log(`Insert honge:    ${toInsert.length}\n`);

  if (toInsert.length === 0) {
    console.log("Kuch naya nahi hai. Sab already import ho chuka.");
    return;
  }

  console.log("--- Pehle 5 (preview) ---");
  toInsert.slice(0, 5).forEach((p, i) => {
    console.log(`${i + 1}. ${p.name}`);
    console.log(`   slug: ${p.slug} | status: ${p.status}`);
  });
  if (toInsert.length > 5) console.log(`   ...aur ${toInsert.length - 5}\n`);

  if (DRY_RUN) {
    console.log("\nSab theek lage to chalao:  node importProducts.mjs --run\n");
    return;
  }

  // ---- 3. Actual insert ----
  const result = await prisma.product.createMany({
    data: toInsert.map((p) => ({
      name: p.name,
      slug: p.slug,
      description: p.description,
      status: p.status,
      categoryId: category.id,
    })),
    skipDuplicates: true,
  });

  console.log(`\n✔ ${result.count} products insert ho gaye`);

  const total = await prisma.product.count();
  console.log(`✔ DB mein ab kul ${total} products hain\n`);
};

main()
  .catch((e) => {
    console.error("\n✖ ERROR:", e.message);
    if (e.code) console.error("   Prisma code:", e.code);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

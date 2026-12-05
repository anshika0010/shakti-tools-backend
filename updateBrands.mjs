// updateBrands.mjs
// Chalane ka tareeka:
//   npx tsx updateBrands.mjs          -> DRY RUN (kuch change nahi hoga)
//   npx tsx updateBrands.mjs --run    -> ACTUAL UPDATE
//
// Do kaam karta hai:
//   1. 12 brands create karta hai (already hain to chhod deta hai)
//   2. har product ka brandId set karta hai, slug se match karke
//
// Dobara chalane par jinka brand already sahi hai wo skip ho jayenge.

import fs from "fs";
import prisma from "./prisma/client.js";

const DRY_RUN = !process.argv.includes("--run");
const FILE = "./brand-import.json";

const main = async () => {
  const { brands, links } = JSON.parse(fs.readFileSync(FILE, "utf8"));
  console.log(`\nFile mein ${brands.length} brands, ${links.length} product links`);
  console.log(DRY_RUN ? "MODE: DRY RUN (DB nahi chhuyenge)\n" : "MODE: LIVE UPDATE\n");

  // ---- 1. BRANDS ----
  const existingBrands = await prisma.brand.findMany({
    select: { id: true, name: true, slug: true },
  });
  const brandBySlug = new Map(existingBrands.map((b) => [b.slug, b]));

  const newBrands = brands.filter((b) => !brandBySlug.has(b.slug));

  console.log(`Brands already DB mein: ${existingBrands.length}`);
  console.log(`Naye brands banenge:    ${newBrands.length}`);
  if (newBrands.length) {
    newBrands.forEach((b) => console.log(`   + ${b.name}  (${b.slug})`));
  }

  if (!DRY_RUN && newBrands.length) {
    for (const b of newBrands) {
      const created = await prisma.brand.create({
        data: { name: b.name, slug: b.slug },
      });
      brandBySlug.set(created.slug, created);
    }
    console.log(`✔ ${newBrands.length} brands ban gaye`);
  }

  // ---- 2. PRODUCT → BRAND ----
  const products = await prisma.product.findMany({
    where: { slug: { in: links.map((l) => l.slug) } },
    select: { id: true, slug: true, name: true, brandId: true },
  });
  const bySlug = new Map(products.map((p) => [p.slug, p]));

  const toUpdate = [];
  const notFound = [];
  const alreadySet = [];

  for (const l of links) {
    const p = bySlug.get(l.slug);
    const brand = brandBySlug.get(l.brand);

    if (!p) {
      notFound.push(l.slug);
      continue;
    }
    // dry run mein naye brands ki id nahi hoti — count ke liye maan lete hain
    if (!brand) {
      if (DRY_RUN) {
        toUpdate.push({ id: p.id, name: p.name, brandSlug: l.brand, brandId: null });
      } else {
        notFound.push(`${l.slug} (brand ${l.brand} nahi mila)`);
      }
      continue;
    }
    if (p.brandId === brand.id) alreadySet.push(l.slug);
    else
      toUpdate.push({
        id: p.id,
        name: p.name,
        brandSlug: l.brand,
        brandId: brand.id,
      });
  }

  console.log(`\nProducts DB mein mile: ${products.length}`);
  console.log(`Brand already sahi:    ${alreadySet.length}`);
  console.log(`Update honge:          ${toUpdate.length}`);
  console.log(`Nahi mile:             ${notFound.length}`);

  if (notFound.length) {
    console.log("\n--- Ye nahi mile ---");
    notFound.slice(0, 10).forEach((s) => console.log(`  ${s}`));
    if (notFound.length > 10) console.log(`  ...aur ${notFound.length - 10}`);
  }

  if (toUpdate.length === 0) {
    console.log("\nKuch update karne ko nahi hai.\n");
    return;
  }

  console.log("\n--- Pehle 5 (preview) ---");
  toUpdate.slice(0, 5).forEach((p, i) => {
    console.log(`${i + 1}. ${p.name.slice(0, 55)}`);
    console.log(`   brand → ${p.brandSlug}`);
  });
  if (toUpdate.length > 5) console.log(`   ...aur ${toUpdate.length - 5}`);

  if (DRY_RUN) {
    console.log("\nSab theek lage to chalao:  npx tsx updateBrands.mjs --run\n");
    return;
  }

  // Brand ke hisaab se group karke bulk update — 209 alag queries se tez
  const groups = new Map();
  toUpdate.forEach((p) => {
    if (!groups.has(p.brandId)) groups.set(p.brandId, []);
    groups.get(p.brandId).push(p.id);
  });

  let total = 0;
  for (const [brandId, ids] of groups) {
    const r = await prisma.product.updateMany({
      where: { id: { in: ids } },
      data: { brandId },
    });
    total += r.count;
  }

  console.log(`\n✔ ${total} products ka brand set ho gaya`);

  // Summary
  const summary = await prisma.brand.findMany({
    select: { name: true, _count: { select: { products: true } } },
    orderBy: { name: "asc" },
  });
  console.log("\n--- Brand-wise products ---");
  summary.forEach((b) => console.log(`  ${String(b._count.products).padStart(4)}  ${b.name}`));

  const noBrand = await prisma.product.count({ where: { brandId: null } });
  console.log(`\n  ${noBrand} products ka koi brand nahi hai\n`);
};

main()
  .catch((e) => {
    console.error("\n✖ ERROR:", e.message);
    if (e.code) console.error("   Prisma code:", e.code);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

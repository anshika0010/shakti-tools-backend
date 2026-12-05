// updateSku.mjs
// Chalane ka tareeka:
//   npx tsx updateSku.mjs          -> DRY RUN (kuch update nahi hoga)
//   npx tsx updateSku.mjs --run    -> ACTUAL UPDATE
//
// Slug se match karke sirf sku column bharega. Baaki kuch nahi chhuyega.
// Dobara chalane par jinke sku already sahi hain, wo skip ho jayenge.

import fs from "fs";
import prisma from "./prisma/client.js";

const DRY_RUN = !process.argv.includes("--run");
const FILE = "./sku-import.json";

const main = async () => {
  const rows = JSON.parse(fs.readFileSync(FILE, "utf8"));
  console.log(`\nFile mein ${rows.length} SKU mappings hain`);
  console.log(DRY_RUN ? "MODE: DRY RUN (DB nahi chhuyenge)\n" : "MODE: LIVE UPDATE\n");

  // DB se saare relevant products ek hi query mein
  const products = await prisma.product.findMany({
    where: { slug: { in: rows.map((r) => r.slug) } },
    select: { id: true, slug: true, sku: true, name: true },
  });
  const bySlug = new Map(products.map((p) => [p.slug, p]));

  const toUpdate = [];
  const notFound = [];
  const alreadySet = [];

  for (const row of rows) {
    const p = bySlug.get(row.slug);
    if (!p) {
      notFound.push(row);
    } else if (p.sku === row.sku) {
      alreadySet.push(row);
    } else {
      toUpdate.push({ id: p.id, name: p.name, oldSku: p.sku, sku: row.sku });
    }
  }

  console.log(`DB mein mile:        ${products.length}`);
  console.log(`Already sahi hain:   ${alreadySet.length}`);
  console.log(`Update honge:        ${toUpdate.length}`);
  console.log(`Product nahi mila:   ${notFound.length}`);

  if (notFound.length) {
    console.log("\n--- Ye slugs DB mein nahi mile ---");
    notFound.slice(0, 10).forEach((r) => console.log(`  ${r.slug}`));
    if (notFound.length > 10) console.log(`  ...aur ${notFound.length - 10}`);
  }

  if (toUpdate.length === 0) {
    console.log("\nKuch update karne ko nahi hai.\n");
    return;
  }

  console.log("\n--- Pehle 5 (preview) ---");
  toUpdate.slice(0, 5).forEach((p, i) => {
    console.log(`${i + 1}. ${p.name.slice(0, 60)}`);
    console.log(`   sku: ${p.oldSku ?? "(khaali)"}  →  ${p.sku}`);
  });
  if (toUpdate.length > 5) console.log(`   ...aur ${toUpdate.length - 5}`);

  if (DRY_RUN) {
    console.log("\nSab theek lage to chalao:  npx tsx updateSku.mjs --run\n");
    return;
  }

  // Ek-ek karke update — sku unique hai, koi ek fail ho to baaki na ruken
  let ok = 0;
  const failed = [];

  for (const p of toUpdate) {
    try {
      await prisma.product.update({
        where: { id: p.id },
        data: { sku: p.sku },
      });
      ok++;
    } catch (e) {
      failed.push({ ...p, reason: e.code === "P2002" ? "SKU already kisi aur product par hai" : e.message });
    }
  }

  console.log(`\n✔ ${ok} products ke SKU update ho gaye`);

  if (failed.length) {
    console.log(`\n✖ ${failed.length} fail hue:`);
    failed.forEach((f) => console.log(`  ${f.name.slice(0, 55)} | ${f.sku} | ${f.reason}`));
  }
  console.log();
};

main()
  .catch((e) => {
    console.error("\n✖ ERROR:", e.message);
    if (e.code) console.error("   Prisma code:", e.code);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

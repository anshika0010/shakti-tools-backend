import bcrypt from "bcryptjs";
import prisma from "../prisma/client.js";

async function createAdmin() {
  const email = "admin@stah.com";
  const password = "SecurePass123";

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log("User already exists. Updating role to admin...");
    await prisma.user.update({
      where: { email },
      data: { role: "admin" },
    });
    console.log("Done — role updated to admin.");
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const admin = await prisma.user.create({
    data: {
      name: "Admin",
      email,
      phone: "9999999999",
      password: hashedPassword,
      role: "admin",
    },
  });

  console.log("Admin created successfully:", admin.email);
}

createAdmin()
  .catch((e) => console.error(e))
  .finally(() => process.exit());

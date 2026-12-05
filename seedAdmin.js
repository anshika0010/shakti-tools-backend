import "dotenv/config";
import bcrypt from "bcryptjs";
import prisma from "./prisma/client.js";

async function createAdmin() {
  const email = "admin@stah.com";
  const password = "SecurePass123";

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    await prisma.user.update({
      where: { email },
      data: { role: "admin", isVerified: true },
    });
    console.log("Done — role updated to admin.");
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const admin = await prisma.user.create({
    data: {
      name: "Admin",
      email,
      password: hashedPassword,
      role: "admin",
      isVerified: true,
    },
  });

  console.log("Admin created successfully:", admin.email);
}

createAdmin()
  .catch((e) => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
    process.exit();
  });

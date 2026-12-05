import bcrypt from "bcryptjs";
import prisma from "../prisma/client.js";

// Usage: npx tsx scripts/updateAdmin.js <currentEmail> <newEmail> <newPassword>
async function updateAdmin() {
  const [currentEmail, newEmail, newPassword] = process.argv.slice(2);

  if (!currentEmail || !newEmail || !newPassword) {
    console.log("Usage: npx tsx scripts/updateAdmin.js <currentEmail> <newEmail> <newPassword>");
    return;
  }

  if (newPassword.length < 6) {
    console.log("Password kam se kam 6 characters ka hona chahiye.");
    return;
  }

  const admin = await prisma.user.findUnique({ where: { email: currentEmail } });
  if (!admin || admin.role !== "admin") {
    console.log(`Admin user nahi mila: ${currentEmail}`);
    return;
  }

  if (newEmail !== currentEmail) {
    const taken = await prisma.user.findUnique({ where: { email: newEmail } });
    if (taken) {
      console.log(`Ye email pehle se kisi aur user ka hai: ${newEmail}`);
      return;
    }
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);

  await prisma.user.update({
    where: { id: admin.id },
    data: { email: newEmail, password: hashedPassword, loginAttempts: 0, lockUntil: null },
  });

  console.log(`Admin updated — ab ${newEmail} se login karein.`);
}

updateAdmin()
  .catch((e) => console.error(e))
  .finally(() => process.exit());

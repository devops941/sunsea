import "dotenv/config";
import fs from "fs";
import path from "path";
import { livePrisma } from "../config/prisma";
import { bootstrapAdmin } from "../utils/bootstrapAdmin";

async function fullResetDatabase() {
  console.log("🧹 Starting Full Database Reset (Wipe + Re-Bootstrap Admin)...");

  // 1. Drop any leftover isolated restore view schemas (`sunsea_restore_*`)
  const restoreSchemas: { schema_name: string }[] = await livePrisma.$queryRawUnsafe(`
    SELECT schema_name
    FROM information_schema.schemata
    WHERE schema_name LIKE 'sunsea_restore_%'
  `);
  for (const row of restoreSchemas) {
    if (/^[a-zA-Z0-9_]+$/.test(row.schema_name)) {
      await livePrisma.$executeRawUnsafe(
        `DROP SCHEMA IF EXISTS "${row.schema_name}" CASCADE`
      );
      console.log(`  ✔ Dropped restore schema: ${row.schema_name}`);
    }
  }

  // 2. Truncate all tables in `public` except `_prisma_migrations`
  const tables: { tablename: string }[] = await livePrisma.$queryRawUnsafe(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `);

  if (tables.length > 0) {
    const quotedList = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
    await livePrisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${quotedList} RESTART IDENTITY CASCADE`
    );
    console.log(`  ✔ Truncated ${tables.length} tables cleanly with RESTART IDENTITY CASCADE`);
  }

  // 3. Clean up local backup/upload folders under backend/backups if present
  const backupsDir = path.resolve(process.cwd(), "backups");
  if (fs.existsSync(backupsDir)) {
    const entries = await fs.promises.readdir(backupsDir);
    for (const entry of entries) {
      await fs.promises
        .rm(path.join(backupsDir, entry), { recursive: true, force: true })
        .catch(() => {});
    }
    console.log("  ✔ Cleared backup archive/upload files from disk");
  }

  // 4. Re-bootstrap Super Admin, ROLE_ADMIN, and Permissions
  await bootstrapAdmin(livePrisma);
  // Second call maps all seeded permissions onto ROLE_ADMIN
  await bootstrapAdmin(livePrisma);

  const [adminCount, roleCount, permCount] = await Promise.all([
    livePrisma.admin.count(),
    livePrisma.role.count(),
    livePrisma.permission.count(),
  ]);

  console.log("✅ Full Database Reset Complete!");
  console.log(`   - Admins: ${adminCount}`);
  console.log(`   - Roles: ${roleCount}`);
  console.log(`   - Permissions mapped: ${permCount}`);
  console.log(
    `   - Login with: ${process.env.ADMIN_EMAIL || "admin@sunsea.in"} / ${
      process.env.ADMIN_PASSWORD || "admin@123"
    }`
  );
}

fullResetDatabase()
  .catch((err) => {
    console.error("❌ Full Database Reset failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await livePrisma.$disconnect();
  });

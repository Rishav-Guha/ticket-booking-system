import dotenv from "dotenv";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, ensureAdminAccount } from "./app.js";
import { createDatabase } from "./database.js";
import { seedSampleEvents } from "./seed.js";

const apiDirectory = dirname(fileURLToPath(import.meta.url));
const projectDirectory = resolve(apiDirectory, "..");
dotenv.config({ path: resolve(projectDirectory, "../../.env") });
const databasePath = resolve(projectDirectory, process.env.DATABASE_PATH ?? "../../data/events.sqlite");
const jwtSecret = process.env.JWT_SECRET;
const port = Number(process.env.PORT ?? 4000);
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";

if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error("Set JWT_SECRET to a random value of at least 32 characters in your .env file");
}

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port");
}

mkdirSync(dirname(databasePath), { recursive: true });
const database = createDatabase(databasePath);
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  await ensureAdminAccount(
    database,
    process.env.ADMIN_EMAIL,
    process.env.ADMIN_PASSWORD,
    process.env.ADMIN_NAME ?? "Event Admin"
  );
} else if (process.env.ADMIN_EMAIL || process.env.ADMIN_PASSWORD) {
  throw new Error("Set both ADMIN_EMAIL and ADMIN_PASSWORD to bootstrap the administrator");
}

if (process.env.SEED_SAMPLE_EVENTS === "true") {
  const seededCount = seedSampleEvents(database);
  if (seededCount > 0) console.log(`Added ${seededCount} sample events`);
}

const app = createApp(database, jwtSecret, webOrigin);
const server = app.listen(port, () => {
  console.log(`Event Ticket Booking API listening on http://localhost:${port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

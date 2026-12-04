"use strict";

try {
  const Database = require("better-sqlite3");
  const db = new Database(":memory:");
  db.close();
} catch {
  console.error("Skallary could not load its database. Use 64-bit Node.js 22 or newer, then run npm run setup again.");
  process.exitCode = 1;
}

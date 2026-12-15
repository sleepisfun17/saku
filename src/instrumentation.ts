export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;

  const path = await import("node:path");
  const { budgetDatabase } = await import("./db");
  const { autoBackup } = await import("./db/autoBackup");

  const run = () => {
    try {
      const database = budgetDatabase();
      if (database.sqlite.memory) return;
      const directory = process.env.SAKU_BACKUP_DIR || path.join(path.dirname(database.sqlite.name), "backups");
      autoBackup(database, directory, Number(process.env.SAKU_BACKUP_KEEP || 14));
    } catch (error) {
      // A failed backup must never stop the app; it is retried on the next tick.
      console.error("Saku automatic backup failed:", error);
    }
  };

  run();
  setInterval(run, 6 * 60 * 60 * 1000).unref();
}

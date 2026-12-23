export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;

  const { budgetDatabase } = await import("./db");
  const { autoBackup } = await import("./db/autoBackup");
  const { backupDirectory } = await import("./db/safetyBackup");

  const run = () => {
    try {
      const database = budgetDatabase();
      const directory = backupDirectory(database);
      if (!directory) return;
      autoBackup(database, directory, Number(process.env.SAKU_BACKUP_KEEP || 14));
    } catch (error) {
      // A failed backup must never stop the app; it is retried on the next tick.
      console.error("Saku automatic backup failed:", error);
    }
  };

  run();
  setInterval(run, 6 * 60 * 60 * 1000).unref();
}

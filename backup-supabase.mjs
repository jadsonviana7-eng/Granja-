import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { collectAllTablesSnapshot, buildMigrationSql } from "./src/services/backup.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://kbmvwzzdisvefkseztua.supabase.co";
// Para ignorar políticas RLS na exportação via terminal, defina SUPABASE_SERVICE_ROLE_KEY
// ou passe LOGIN_EMAIL / LOGIN_PASSWORD para autenticar como administrador.
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.VITE_SUPABASE_ANON_KEY
    || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtibXZ3enpkaXN2ZWZrc2V6dHVhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODExNDg1NzEsImV4cCI6MjA5NjcyNDU3MX0.9PQuzAC_oxsjM5MnWw_f9a_9B-WpgfWe2IPhogiRGnQ";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

async function run() {
    console.log("Conectando ao Supabase:", SUPABASE_URL);

    if (process.env.LOGIN_EMAIL && process.env.LOGIN_PASSWORD && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
        const { error: authErr } = await supabase.auth.signInWithPassword({
            email: process.env.LOGIN_EMAIL,
            password: process.env.LOGIN_PASSWORD
        });
        if (authErr) {
            console.error("Erro ao autenticar:", authErr.message);
            process.exit(1);
        }
        console.log("Autenticado como:", process.env.LOGIN_EMAIL);
    }

    const snapshot = await collectAllTablesSnapshot(supabase);
    const outDir = path.join(__dirname, "backups");
    fs.mkdirSync(outDir, { recursive: true });

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const jsonPath = path.join(outDir, `granja_backup_${stamp}.json`);
    const sqlPath = path.join(outDir, `granja_migracao_${stamp}.sql`);

    fs.writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2), "utf-8");
    fs.writeFileSync(sqlPath, buildMigrationSql(snapshot, { includeWhatsAppSession: true }), "utf-8");

    console.log("\nResumo de registros exportados:");
    for (const [tbl, total] of Object.entries(snapshot.counts)) {
        console.log(`  - ${tbl}: ${total}`);
    }
    if (snapshot.warnings.length > 0) {
        console.warn("\nAvisos:", snapshot.warnings.join(" | "));
    }
    console.log("\nArquivos gerados:");
    console.log("  JSON:", jsonPath);
    console.log("  SQL: ", sqlPath);
}

run().catch((err) => {
    console.error("Falha no backup:", err);
    process.exit(1);
});

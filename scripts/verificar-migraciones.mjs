// Falla si dos migraciones comparten el mismo número (choque entre dos personas).
// Uso: node scripts/verificar-migraciones.mjs
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Duplicados ya existentes y aceptados (historial). No se renombran.
const EXCEPCIONES = new Set(["140"]);

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const carpeta = join(raiz, "supabase", "migrations");
const porNumero = new Map();
for (const archivo of readdirSync(carpeta)) {
  const m = archivo.match(/^(\d+)_.*\.sql$/);
  if (!m) continue;
  const lista = porNumero.get(m[1]) ?? [];
  lista.push(archivo);
  porNumero.set(m[1], lista);
}

const nuevos = [...porNumero]
  .filter(([numero, archivos]) => archivos.length > 1 && !EXCEPCIONES.has(numero));

if (nuevos.length > 0) {
  console.error("Migraciones con número duplicado:");
  for (const [numero, archivos] of nuevos) console.error(`  ${numero}: ${archivos.join(", ")}`);
  console.error("Renombra la nueva con fecha y hora: YYYYMMDDHHMM_descripcion.sql");
  process.exit(1);
}
console.log(`OK: ${porNumero.size} números de migración, sin duplicados nuevos.`);

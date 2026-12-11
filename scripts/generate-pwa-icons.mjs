/**
 * Genera los iconos y las pantallas de arranque de la PWA en el azul de la marca.
 *
 * Fuente: `scripts/assets/symvora-app-icon.png` (S blanca sobre azul a sangre,
 * 1254×1254). Su azul (#153188) no es exactamente el de la marca, así que no se
 * reescala tal cual: se usa su luminancia como máscara de la S (el azul queda en
 * 0, el blanco en 255) y se pinta en blanco. Así los bordes conservan su
 * antialiasing y el fondo, cuando lo hay, es el azul exacto.
 *
 *   - Iconos `any`: S blanca sobre fondo TRANSPARENTE, al 80% del lienzo. Android
 *     arma el arranque pintando este icono sobre `background_color`; con fondo
 *     opaco, aunque sea del mismo azul, el escalado deja una orilla visible y se
 *     ve un cuadrado contorneado alrededor de la S.
 *   - Iconos `maskable` y `apple-touch-icon.png` (180×180): opacos, S blanca
 *     sobre `BRAND_BG` a sangre. La S ocupa del 25% al 75% del lienzo, dentro de
 *     la zona segura de Android (círculo del 80%); iOS no respeta transparencia.
 *   - Logo de los correos (`public/symvora-logo-email.png`, 288×288): el mismo
 *     icono opaco con esquinas redondeadas (las de un ícono de app). Lo usan
 *     `BRAND.logo` de src/lib/email.ts y las plantillas de Supabase
 *     (`supabase/templates/`); los correos lo muestran a 72 px.
 *   - Pantallas de arranque de iOS (`public/splash/*.png`): AZUL LISO, sin logo
 *     (2026-11-05). El logo y «SYMVORA» los anima el splash de la web al abrir la
 *     app instalada; con logo aquí se veían dos splash seguidos. Se conservan
 *     medidas y nombres (los usa `appleWebApp.startupImage` del layout raíz).
 *
 * `BRAND_BG` es el mismo valor que `background_color` en src/app/manifest.ts.
 *
 * Uso:  node scripts/generate-pwa-icons.mjs
 */

import sharp from "sharp";
import { readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(root, "scripts/assets/symvora-app-icon.png");
const ICONS_DIR = join(root, "public/icons");
const SPLASH_DIR = join(root, "public/splash");

const BRAND_BG = "#1E3A8A";
const LOGO_COLOR = { r: 255, g: 255, b: 255 };
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** Proporción del lienzo que ocupa la S en los iconos `any`. */
const RATIO_ANY = 0.8;

/**
 * Margen sobre el fondo antes de considerar un pixel parte del logo: absorbe el
 * ruido de compresión del fondo para que no quede un velo blanco.
 */
const UMBRAL_FONDO = 12;
const BLANCO = 235;

/**
 * Logo de `input` (claro sobre un fondo liso más oscuro) en blanco con
 * transparencia, al tamaño pedido. El fondo se mide en la esquina superior
 * izquierda de la imagen.
 */
async function logoBlanco(input, width, height) {
  const { data, info } = await sharp(input)
    .resize(width, height, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bajo = data[0] + UMBRAL_FONDO;
  const rango = BLANCO - bajo;
  const alfa = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < alfa.length; i++) {
    const v = ((data[i * info.channels] - bajo) / rango) * 255;
    alfa[i] = Math.max(0, Math.min(255, Math.round(v)));
  }

  return sharp({ create: { width, height, channels: 3, background: LOGO_COLOR } })
    .joinChannel(alfa, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
}

/** El logo de `input` en blanco sobre `BRAND_BG`, mismo encuadre. */
async function sobreAzul(input, width, height) {
  return sharp({ create: { width, height, channels: 3, background: BRAND_BG } })
    .composite([{ input: await logoBlanco(input, width, height) }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** La S recortada a su caja, en blanco y transparente, a resolución completa. */
async function sRecortada() {
  const { width, height } = await sharp(SOURCE).metadata();
  return sharp(await logoBlanco(SOURCE, width, height)).trim().png().toBuffer();
}

async function writeAny(s, size, file) {
  const lado = Math.round(size * RATIO_ANY);
  const logo = await sharp(s).resize(lado, lado, { fit: "contain", background: TRANSPARENT }).toBuffer();
  const offset = Math.round((size - lado) / 2);
  await sharp({ create: { width: size, height: size, channels: 4, background: TRANSPARENT } })
    .composite([{ input: logo, top: offset, left: offset }])
    .png({ compressionLevel: 9 })
    .toFile(join(ICONS_DIR, file));
  console.log(`  ✓ ${file} (${size}px, transparente, S al ${Math.round(RATIO_ANY * 100)}%)`);
}

async function writeOpaco(size, file) {
  await sharp(await sobreAzul(SOURCE, size, size)).toFile(join(ICONS_DIR, file));
  console.log(`  ✓ ${file} (${size}px, fondo ${BRAND_BG})`);
}

async function writeCorreo(size, file) {
  const radio = Math.round(size * 0.22);
  const esquinas = Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radio}" ry="${radio}"/></svg>`
  );
  await sharp(await sobreAzul(SOURCE, size, size))
    .ensureAlpha()
    .composite([{ input: esquinas, blend: "dest-in" }])
    .png({ compressionLevel: 9 })
    .toFile(join(root, "public", file));
  console.log(`  ✓ ${file} (${size}px, esquinas redondeadas)`);
}

/** Proporcion de la S en los favicon: a 16-48 px el 80 % se ve diminuto. */
const RATIO_FAVICON = 0.9;
const AZUL_MARCA = { r: 0x1e, g: 0x3a, b: 0x8a, alpha: 1 };

/**
 * La S como PNG cuadrado de `size` px, transparente alrededor. Con `color`
 * se pinta de ese color (mismo alfa del logo) con `dest-in`.
 */
async function faviconPng(size, color) {
  const lado = Math.round(size * RATIO_FAVICON);
  const logo = await sharp(await sRecortada())
    .resize(lado, lado, { fit: "contain", background: TRANSPARENT })
    .png()
    .toBuffer();
  const pintado = color
    ? await sharp({ create: { width: size, height: size, channels: 4, background: color } })
        .composite([{ input: await sharp(logo).extend({ top: Math.round((size - lado) / 2), bottom: size - lado - Math.round((size - lado) / 2), left: Math.round((size - lado) / 2), right: size - lado - Math.round((size - lado) / 2), background: TRANSPARENT }).png().toBuffer(), blend: "dest-in" }])
        .png()
        .toBuffer()
    : await sharp({ create: { width: size, height: size, channels: 4, background: TRANSPARENT } })
        .composite([{ input: logo, top: Math.round((size - lado) / 2), left: Math.round((size - lado) / 2) }])
        .png({ compressionLevel: 9 })
        .toBuffer();
  return pintado;
}

/** Contenedor .ico con PNG embebidos (Windows Vista+, Chrome, rastreadores). */
function armarIco(imagenes) {
  const cabecera = Buffer.alloc(6 + 16 * imagenes.length);
  cabecera.writeUInt16LE(0, 0);
  cabecera.writeUInt16LE(1, 2);
  cabecera.writeUInt16LE(imagenes.length, 4);
  let offset = cabecera.length;
  imagenes.forEach((img, i) => {
    const e = 6 + 16 * i;
    cabecera.writeUInt8(img.size, e);
    cabecera.writeUInt8(img.size, e + 1);
    cabecera.writeUInt8(0, e + 2);
    cabecera.writeUInt8(0, e + 3);
    cabecera.writeUInt16LE(1, e + 4);
    cabecera.writeUInt16LE(32, e + 6);
    cabecera.writeUInt32LE(img.png.length, e + 8);
    cabecera.writeUInt32LE(offset, e + 12);
    offset += img.png.length;
  });
  return Buffer.concat([cabecera, ...imagenes.map((i) => i.png)]);
}

/** Pestana del navegador: S blanca (tema oscuro) y azul de marca (tema claro). */
async function generarFavicons() {
  console.log("Favicon de la pestana (S sin fondo):");
  for (const size of [32, 48]) {
    await sharp(await faviconPng(size, null)).toFile(join(ICONS_DIR, `favicon-${size}-blanco.png`));
    await sharp(await faviconPng(size, AZUL_MARCA)).toFile(join(ICONS_DIR, `favicon-${size}-azul.png`));
    console.log(`  ✓ favicon-${size}-blanco.png y favicon-${size}-azul.png`);
  }
  const ico = armarIco(
    await Promise.all(
      [16, 32, 48].map(async (size) => ({ size, png: await faviconPng(size, null) }))
    )
  );
  await writeFile(join(root, "public", "favicon.ico"), ico);
  console.log("  ✓ public/favicon.ico (16, 32, 48; blanco)");
}

// `--favicon`: solo genera los favicon; no toca los demas iconos ni las pantallas.
if (process.argv.includes("--favicon")) {
  await generarFavicons();
  console.log("\nListo (solo favicon).");
  process.exit(0);
}

console.log("Iconos desde symvora-app-icon.png:");
const s = await sRecortada();
await writeAny(s, 192, "icon-192.png");
await writeAny(s, 512, "icon-512.png");
await writeOpaco(192, "icon-maskable-192.png");
await writeOpaco(512, "icon-maskable-512.png");
await writeOpaco(180, "apple-touch-icon.png");
await writeCorreo(288, "symvora-logo-email.png");

console.log(`\nPantallas de arranque de iOS, azul liso ${BRAND_BG}:`);
for (const file of (await readdir(SPLASH_DIR)).filter((f) => f.endsWith(".png")).sort()) {
  const ruta = join(SPLASH_DIR, file);
  const { width, height } = await sharp(ruta).metadata();
  // Sin logo: el logo y «SYMVORA» los pone el splash animado de la web (variante `app`),
  // que arranca sobre este mismo azul. Con logo aqui se veian dos splash seguidos.
  await sharp({ create: { width, height, channels: 3, background: BRAND_BG } })
    .png({ compressionLevel: 9 })
    .toFile(ruta);
  console.log(`  ✓ ${file} (${width}×${height})`);
}

console.log("\nListo.");

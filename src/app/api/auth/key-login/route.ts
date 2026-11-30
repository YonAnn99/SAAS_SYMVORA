import { NextResponse } from "next/server";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { nombreCompleto } from "@/lib/nombre-usuario";

// Presupuesto de ejecucion explicito. Sin el, una llamada lenta a un tercero
// deja la funcion ocupada hasta el tope por defecto de la plataforma.
export const maxDuration = 15;

/**
 * Busca un usuario de auth por email, paginando el listado completo.
 *
 * La Admin API de Supabase no expone `getUserByEmail`, y `listUsers()` sin
 * argumentos devuelve SOLO la primera pagina (50 usuarios por defecto). Con
 * mas de 50 cuentas en el proyecto, un empleado que ya existia pero caia
 * fuera de esa primera pagina no se encontraba: el flujo intentaba crearlo de
 * nuevo, chocaba con el email duplicado y devolvia 500, rompiendo el login
 * por clave de todos los empleados sin ningun aviso previo.
 */
/**
 * Resultado de buscar: `ok: false` = la consulta a Auth FALLO (p. ej. la base
 * lenta devuelve «Database error finding users»). No es lo mismo que «no existe»:
 * si se confundieran, el flujo intentaria crear un usuario que ya existe.
 */
type BusquedaUsuario = { ok: true; user: User | null } | { ok: false };

async function findUserByEmail(
  supabase: SupabaseClient,
  email: string
): Promise<BusquedaUsuario> {
  const target = email.toLowerCase();

  // Primero: filtro por correo en la Admin API (una sola cuenta, no el listado
  // completo). Mide 1 fila en vez de recorrer todas las paginas, que es lo que
  // falla cuando la base esta lenta.
  const porFiltro = await buscarPorFiltro(target);
  if (porFiltro.ok) return porFiltro;

  // Respaldo: el listado paginado de siempre.
  return buscarEnListado(supabase, target);
}

/** Busca por correo con el filtro de la Admin API (solo lectura, con tiempo maximo). */
async function buscarPorFiltro(target: string): Promise<BusquedaUsuario> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { ok: false };
  try {
    const res = await fetch(
      `${url}/auth/v1/admin/users?page=1&per_page=5&filter=${encodeURIComponent(target)}`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
    if (!res.ok) {
      console.error("[key-login] filtro de usuarios respondio", res.status);
      return { ok: false };
    }
    const json = (await res.json()) as { users?: User[] };
    const found = (json.users ?? []).find((u) => u.email?.toLowerCase() === target);
    return { ok: true, user: found ?? null };
  } catch (err) {
    console.error("[key-login] filtro de usuarios fallo:", err);
    return { ok: false };
  }
}

/** Respaldo: listado paginado completo (lento con muchas cuentas). */
async function buscarEnListado(
  supabase: SupabaseClient,
  target: string
): Promise<BusquedaUsuario> {
  const PER_PAGE = 1000;
  // Cota dura: evita un bucle infinito si la API devolviera un nextPage ciclico.
  const MAX_PAGES = 100;

  let page = 1;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: PER_PAGE,
    });

    if (error) {
      console.error("[key-login] listUsers error:", error);
      return { ok: false };
    }

    const found = data.users.find((u) => u.email?.toLowerCase() === target);
    if (found) return { ok: true, user: found };

    const nextPage = (data as { nextPage?: number | null }).nextPage;
    if (!nextPage) return { ok: true, user: null };
    page = nextPage;
  }

  console.error(
    `[key-login] findUserByEmail agoto ${MAX_PAGES} paginas sin terminar el listado`
  );
  return { ok: false };
}

const RESPUESTA_REINTENTAR = {
  error: "El sistema está ocupado. Intenta de nuevo en unos segundos.",
} as const;

export async function POST(request: Request) {
  try {
    const { email, key } = await request.json();
    console.log("[key-login] Received:", { email, key: key?.substring(0, 3) + "..." });

    if (!email || !key) {
      return NextResponse.json(
        { error: "Correo y clave son requeridos" },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      console.error("[key-login] Missing env vars");
      return NextResponse.json(
        { error: "Server configuration error" },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Step 1: Validate the invite key
    console.log("[key-login] Validating key for email:", email.toLowerCase());
    const { data: keyData, error: keyError } = await supabase
      .rpc("validate_invite_key", {
        p_email: email.toLowerCase(),
        p_key: key.toUpperCase(),
      });

    if (keyError) {
      console.error("[key-login] RPC error:", keyError);
      return NextResponse.json(
        { error: "Error al validar la clave" },
        { status: 500 }
      );
    }

    console.log("[key-login] RPC result:", JSON.stringify(keyData));

    if (!keyData || keyData.length === 0 || !keyData[0].p_valid) {
      console.log("[key-login] Key invalid or already used");
      return NextResponse.json(
        { error: "Correo o clave incorrectos, o la clave ya fue utilizada" },
        { status: 401 }
      );
    }

    const { p_tenant_id: tenantId, p_role: role } = keyData[0];
    console.log("[key-login] Key valid. tenant:", tenantId, "role:", role);

    // La invitacion completa: nombre (migracion 101) y sucursales (migracion
    // 085). Se lee una vez y la usan los pasos 2 y 3b.
    const { data: invitacion } = await supabase
      .from("user_invite_keys")
      .select("nombre, apellido, sucursal_ids")
      .eq("tenant_id", tenantId)
      .eq("email", email.toLowerCase())
      .eq("key", key.toUpperCase())
      .maybeSingle();

    // El nombre que capturo el dueño al invitar. Va en `nombre`, igual que en
    // el registro con correo: lo leen el saludo, los correos y el historial.
    const nombreInvitado = [invitacion?.nombre, invitacion?.apellido]
      .map((parte) => (typeof parte === "string" ? parte.trim() : ""))
      .filter(Boolean)
      .join(" ");

    // Step 2: Find or create user in Supabase Auth
    let userId: string;
    let password: string;

    const busqueda = await findUserByEmail(supabase, email);
    if (!busqueda.ok) {
      // No sabemos si el usuario existe: NO se intenta crearlo.
      return NextResponse.json(RESPUESTA_REINTENTAR, { status: 503 });
    }
    const existingUser = busqueda.user;
    console.log("[key-login] Existing user found:", existingUser?.id || "none");

    if (existingUser) {
      // User exists - update password and metadata
      userId = existingUser.id;
      password = `Symvora${Date.now()}!`;

      const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
        password,
        user_metadata: {
          ...existingUser.user_metadata,
          tenant_id: tenantId,
          role,
          // Solo si aun no tiene nombre: no se pisa el que la persona haya
          // puesto en Mi perfil. Esta ruta tambien sirve para volver a entrar.
          ...(nombreInvitado && !nombreCompleto(existingUser.user_metadata)
            ? { nombre: nombreInvitado }
            : {}),
        },
      });

      if (updateError) {
        console.error("[key-login] Failed to update user:", updateError);
        return NextResponse.json(
          { error: "Error al actualizar el usuario" },
          { status: 500 }
        );
      }
      console.log("[key-login] Updated existing user:", userId);
    } else {
      // Create new user
      password = `Symvora${Date.now()}!`;
      const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
        email: email.toLowerCase(),
        password,
        email_confirm: true,
        user_metadata: {
          tenant_id: tenantId,
          role,
          ...(nombreInvitado ? { nombre: nombreInvitado } : {}),
        },
      });

      if (createError || !newUser?.user) {
        // Si el correo ya existe, la búsqueda anterior falló o no lo encontró:
        // se vuelve a buscar y, si aparece, se entra con esa cuenta.
        const reintento = (createError as { code?: string } | null)?.code === "email_exists"
          ? await findUserByEmail(supabase, email)
          : null;
        if (reintento?.ok && reintento.user) {
          userId = reintento.user.id;
          password = `Symvora${Date.now()}!`;
          const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
            password,
            user_metadata: { ...reintento.user.user_metadata, tenant_id: tenantId, role },
          });
          if (updateError) {
            console.error("[key-login] Failed to update user (reintento):", updateError);
            return NextResponse.json(RESPUESTA_REINTENTAR, { status: 503 });
          }
        } else {
          console.error("[key-login] Failed to create user:", createError);
          return NextResponse.json(RESPUESTA_REINTENTAR, { status: 503 });
        }
      } else {
        userId = newUser.user.id;
        console.log("[key-login] Created new user:", userId);
      }
    }

    // Step 3: Ensure tenant membership exists
    // Se mira ANTES si ya era miembro: las sucursales de la invitacion solo se
    // aplican al ENTRAR POR PRIMERA VEZ. Esta ruta tambien sirve para volver a
    // entrar con la misma clave, y reaplicarlas en cada entrada pisaria los
    // cambios que el dueño haga despues desde Usuarios.
    const { data: membresiaPrevia } = await supabase
      .from("tenant_memberships")
      .select("id")
      .eq("user_id", userId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const { error: membershipError } = await supabase
      .from("tenant_memberships")
      .upsert(
        {
          user_id: userId,
          tenant_id: tenantId,
          role,
        },
        { onConflict: "user_id,tenant_id" }
      );

    if (membershipError) {
      console.error("[key-login] Membership upsert error:", membershipError);
    } else {
      console.log("[key-login] Membership ensured for user:", userId, "tenant:", tenantId);
    }

    // Step 3b: sucursales asignadas en la invitacion (migracion 085).
    if (!membershipError && !membresiaPrevia) {
      const pedidas = (invitacion?.sucursal_ids ?? []) as string[];
      // Solo las que siguen existiendo en este negocio. Si una se borro entre la
      // invitacion y la entrada, el INSERT entero fallaria y la persona quedaria
      // SIN restriccion: un fallo que deja ver de mas, no de menos.
      const { data: vigentes } = pedidas.length
        ? await supabase.from("sucursales").select("id").eq("tenant_id", tenantId).in("id", pedidas)
        : { data: [] as { id: string }[] };
      const sucursales = (vigentes ?? []).map((s) => s.id as string);
      if (sucursales.length > 0 && role !== "SUPER_ADMIN") {
        // Un trigger de la base comprueba que cada sucursal sea del negocio.
        const { error: asignacionError } = await supabase
          .from("usuario_sucursales")
          .insert(sucursales.map((sucursal_id) => ({ tenant_id: tenantId, user_id: userId, sucursal_id })));
        if (asignacionError) {
          // No se bloquea la entrada por esto: sin filas, la persona puede
          // operar en todas, y el dueño lo corrige desde Usuarios. Pero queda
          // en el log, porque significa que la invitacion no se respeto.
          console.error("[key-login] No se pudieron asignar las sucursales:", asignacionError);
        }
      }
    }

    // Step 4: Return credentials for client to sign in
    console.log("[key-login] Success. Returning credentials.");
    return NextResponse.json({
      success: true,
      email: email.toLowerCase(),
      password,
      tenantId,
      role,
    });
  } catch (error) {
    console.error("[key-login] Unexpected error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

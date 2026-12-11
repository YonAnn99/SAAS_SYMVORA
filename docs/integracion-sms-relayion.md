# Planeación y Guía Paso a Paso: Integración de SMS con Relayion en SYMVORA

> **Objetivo:** Enviar notificaciones automáticas por SMS al dueño del negocio cada vez que entra un **nuevo pedido desde el Catálogo en Línea**, utilizando **Relayion** (Android SMS Gateway) y cuidando el cupo del plan gratuito (**500 SMS/mes**).

---

## 1. Resumen de Planeación y Decisiones de Arquitectura

| Decisión | Configuración Acordada | Motivo |
|---|---|---|
| **Proveedor SMS** | **Relayion** (`POST https://api.relayion.com/api/v1/outbound`) | Reemplaza a Twilio en `src/lib/sms-api.ts`; envía desde tu propia SIM Android sin costos por mensaje de plataforma externa. |
| **Alcance actual** | **Exclusivamente Nuevo Pedido del Catálogo Virtual** | Protege los **500 SMS/mes** del plan Free de Relayion (se desactivó temporalmente el respaldo SMS en *Corte de caja*). |
| **Bandera** | Exige `NEXT_PUBLIC_AVISOS_CELULAR=1` (la misma del interruptor «Recibir avisos»): sin ella no sale ningún SMS, aunque exista la llave. |
| **Destinatario del SMS** | **1°** Celular del dueño (`SUPER_ADMIN` en `contacto_usuarios` / *Mi Perfil*).<br>**2°** Si no registró celular en *Mi Perfil*, usa el número de `catalogos_en_linea.whatsapp`. | Respeta la privacidad: si el dueño apaga el interruptor *"Recibir avisos"* en *Mi Perfil* (`avisos_whatsapp = false`), **no** se le envía SMS. |
| **Formato del mensaje** | **1 solo segmento GSM-7 (`<= 160` caracteres)** sin tildes ni emojis (conserva la `ñ`). **Sin el nombre del cliente final** (es un dato personal que no debe pasar por Relayion). | Un solo acento o emoji fuerza codificación `UCS-2` (70 caracteres por segmento), haciendo que un mensaje cueste 2 o 3 SMS. |
| **Protección de cuota** | **10 SMS por hora por negocio** (`sms-pedido:<tenantId>`), **60 al mes por negocio** (`sms-mes:<tenantId>:<AAAA-MM>`) y **450 al mes en total** (`sms-global:<AAAA-MM>`). | El cupo de 500/mes del plan Free es de TODA la cuenta, no por negocio. Relayion pone en cola (no pierde) lo que pase del ritmo (`1/min`, ráfaga `5`). |
| **Ejecución asíncrona** | En segundo plano con `after(...)` de Next.js y timeout de `5s` | Si el teléfono Android está apagado o sin señal, **nunca** retrasa ni bloquea la confirmación del pedido al cliente final. |
| **Webhooks** | No requeridos en esta fase | Relayion maneja `Opt-Out: On` de fábrica; solo usamos envío saliente (`outbound`). |

---

## 2. Flujo Técnico del Envío

```mermaid
flowchart TD
    A["Cliente confirma pedido en Catálogo Público"] --> B["POST /api/catalogo/[slug]/pedido"]
    B --> C["Validación IP + Honeypot + Turnstile + RPC crear_pedido_publico"]
    C --> D["Responde 200 OK al comprador con su folio"]
    C --> E["after(): avisarDuenosDePedido (Segundo plano)"]
    E --> F["Correo con Resend (hasta 20/hora)"]
    E --> G{"¿Existe RELAYION_API_KEY?"}
    G -- No --> H["No envía SMS (desactivado)"]
    G -- Sí --> I{"¿Dueño tiene celular en Mi Perfil?"}
    I -- "Sí, pero apagó avisos" --> H
    I -- "Sí, con avisos activos" --> J["Usa teléfono de Mi Perfil"]
    I -- "No tiene fila en Mi Perfil" --> K["Respaldo: usa teléfono de Catálogo en línea"]
    J --> L{"¿Rate limit < 10 SMS/hora?"}
    K --> L
    L -- Sí --> M["Formatea texto GSM-7 (<= 160 chars)"]
    M --> N["POST https://api.relayion.com/api/v1/outbound"]
    N --> O["App Relayion en Android envía el SMS por tu SIM"]
```

### Ejemplo real del SMS que recibe el dueño
```text
SYMVORA: Nuevo pedido #14 en Boutique Sofia ($450.00, domicilio). Pedidos: app.symvora.com.mx/es/orders
```
*(108 caracteres en alfabeto GSM-7 = **1 solo SMS**).*

---

## 3. Archivos Integrados en el Proyecto

1. **`src/lib/sms-api.ts`**
   - Motor de envío conectado a `https://api.relayion.com/api/v1/outbound` con autenticación `Authorization: Bearer <RELAYION_API_KEY>` y timeout estricto de 5 segundos (`TIMEOUTS.sms`).
2. **`src/lib/sms-texto.ts`**
   - Función `textoPedidoNuevoSMS(...)` que limpia caracteres a `GSM-7`, elimina `https://` del enlace para ahorrar espacio y recorta nombres largos de negocio o cliente para no exceder nunca los 160 caracteres.
3. **`src/lib/avisos-pedido-sms.ts`** (antes dentro de `route.ts`)
   - `enviarSmsPedidoNuevo(...)`, llamada en paralelo al correo dentro de `after(...)` desde `app/api/catalogo/[slug]/pedido/route.ts`. Aplica la bandera, la prioridad de teléfono del dueño, el respeto de baja de avisos y los tres topes.
4. **`src/lib/avisos-celular.ts` y `src/lib/avisos-celular-flag.ts`**
   - Desactivación temporal de SMS en *Corte de caja* para reservar la cuota mensual a pedidos del catálogo y actualización de bandera `NEXT_PUBLIC_AVISOS_CELULAR`.
5. **`src/__tests__/sms.test.ts`**
   - Pruebas unitarias de `aGSM7`, `textoPedidoNuevoSMS` (sin cliente) y cliente HTTP de Relayion (incluido `limite_mensual` por `MONTHLY_LIMIT_EXCEEDED`).

---

## 4. Guía Paso a Paso: Obtener tu API Key en Relayion y Activarla

### Paso 1 · Preparar y vincular tu celular Android (`Add Device`)
Relayion utiliza un teléfono Android físico con tarjeta SIM activa para despachar los mensajes:

1. Entra a tu panel web de **Relayion** e inicia sesión (`symvora.mx@gmail.com`).
2. Haz clic en el botón azul **Add Device** (en el Dashboard central o en el menú lateral izquierdo **Devices**).
3. En el teléfono Android que funcionará como gateway (debe tener una SIM con plan de SMS activos en México):
   - Descarga e instala la **app de Relayion para Android** desde el enlace o código QR que te muestra el panel.
4. Abre la app en el Android y concede los **3 permisos obligatorios**:
   - **SMS** (enviar y ver mensajes SMS).
   - **Teléfono / Phone State** (necesario para identificar la ranura SIM, especialmente en equipos Dual-SIM).
   - **Notificaciones** (permite que el servicio persistente en primer plano no sea cerrado por Android).
5. **Ajuste crítico de batería en Android:**
   - En tu celular ve a **Ajustes → Aplicaciones → Relayion → Batería** y selecciona **"Sin restricciones"** (desactiva la optimización de batería).
   - Mantén el equipo con conexión estable (Wi-Fi o datos móviles) y preferentemente conectado a corriente.
6. Escribe en la app del celular el **código de vinculación (Pairing Code)** que aparece en el panel web de Relayion.
7. Verifica en **Relayion → Devices** que el teléfono aparezca como **Connected / Online**.

---

### Paso 2 · Generar tu `RELAYION_API_KEY` (`API Keys`)
1. En el menú lateral izquierdo de Relayion haz clic en **API Keys** (o en *Quick Actions → Create API Key*).
2. Presiona **Create API Key**.
3. Asígnale un nombre claro, por ejemplo: `symvora-pedidos-prod`.
4. Si deseas acotar permisos (*Scope*), selecciona el **dispositivo Android** y la **SIM** que vinculaste en el Paso 1.
5. Confirma la creación y **copia inmediatamente la llave completa** (empieza con `rlyn_...`).
   > **Importante:** Por seguridad, Relayion guarda la llave encriptada y **solo te la mostrará completa una vez**. Guárdala en un lugar seguro.

---

### Paso 3 · Configurar Variables de Entorno en SYMVORA

#### A) En desarrollo local (`.env.local`)
Abre `/home/yonann/Documentos/symvora-saas/.env.local` y agrega las siguientes líneas:

```env
# Relayion SMS Gateway (Avisos de nuevos pedidos del catálogo en línea)
RELAYION_API_KEY=rlyn_pega_aqui_tu_llave_real

# Habilita en la interfaz (Mi Perfil) el interruptor "Recibir avisos al celular"
NEXT_PUBLIC_AVISOS_CELULAR=1
```
*(Reinicia `npm run dev` después de guardar `.env.local`).*

#### B) En producción (Vercel)
1. Entra a tu proyecto en **Vercel → Settings → Environment Variables**.
2. Crea las dos variables para el entorno **Production** (y *Preview* si deseas probar en ramas):
   - `RELAYION_API_KEY` = `rlyn_...`
   - `NEXT_PUBLIC_AVISOS_CELULAR` = `1`
3. Realiza un **Redeploy** (o haz `git push` de estos cambios) para que Next.js compile con `NEXT_PUBLIC_AVISOS_CELULAR=1` y cargue la llave en el servidor.

---

### Paso 4 · Checklist de Prueba de Extremo a Extremo
1. [ ] Inicia sesión en SYMVORA con una cuenta dueña de negocio (**Plan Pro o Premium**, que incluyen pedidos en catálogo).
2. [ ] Ve a **Mi Perfil** y confirma que tienes tu número celular (`+52...`) guardado y el interruptor de **Recibir avisos** encendido (o bien un número válido en **Catálogo en línea → Personalizar**).
3. [ ] En **Catálogo en línea → Personalizar**, asegúrate de tener activados **Catálogo activo** y **Recibir pedidos en la página**.
4. [ ] Abre el enlace público de tu catálogo desde otra ventana/celular y envía un pedido de prueba.
5. [ ] Revisa en el panel de **Relayion → Messages / Dashboard**:
   - El contador **SMS SENT** subirá en `+1` con estado `DISPATCHED` / `SENT`.
6. [ ] Confirma en tu teléfono receptor que llegó el SMS en un solo mensaje con el folio, monto, nombre del cliente y enlace a `/es/orders`.

---

## 5. Solución Rápida de Problemas (Troubleshooting)

- **El pedido se crea bien pero no sale ningún SMS en Relayion:**
  - Verifica que `RELAYION_API_KEY` esté definida sin espacios extra y que hayas hecho redeploy en Vercel.
  - Revisa en **Mi Perfil** que el dueño (`SUPER_ADMIN`) tenga número celular guardado y no haya apagado el interruptor de avisos.
- **En Relayion aparece `FAILED` o `No active device`:**
  - Revisa que el teléfono Android tenga pantalla o servicio activo, conexión a internet y saldo/plan vigente con SMS incluidos.
  - Confirma en Android que la optimización de batería para la app Relayion siga en **"Sin restricciones"**.
- **Llegan muchos pedidos de golpe y algunos no disparan SMS:**
  - Revisa los topes de SYMVORA (**10 SMS/hora**, **60/mes por negocio**, **450/mes global**) y el de Relayion Free (**1 SMS/min sostenido, ráfaga de 5, 500/mes en la cuenta**). Si Relayion responde `MONTHLY_LIMIT_EXCEEDED`, el log dice «cupo mensual agotado». El aviso en la campana del sistema y el correo electrónico siguen llegando siempre.
- **Plan:** Free es solo para pruebas. Para clientes reales, Starter (US$9.90/mes, sin tope mensual, ráfaga 50, 20/min).

## Fase 2: interruptor por negocio (migración 170)
- `catalogos_en_linea.sms_pedidos` (boolean, default `false`): el dueño lo activa en Catálogo en línea → Personalizar, debajo de «Recibir pedidos en la página». Solo aparece con pedidos activos, el plan que los incluye y `NEXT_PUBLIC_AVISOS_CELULAR=1`.
- El SMS exige: negocio con `sms_pedidos`, bandera encendida, `RELAYION_API_KEY` y que el dueño no haya apagado sus avisos. Así el cupo de 500/mes solo lo consumen los negocios que lo piden.

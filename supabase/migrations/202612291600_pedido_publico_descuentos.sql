-- ---------------------------------------------------------------------------
-- Seguimiento público del pedido: mostrar los descuentos (producto y ticket completo).
-- ---------------------------------------------------------------------------
-- `pedido_publico` solo AGREGA claves (CREATE OR REPLACE, mismos GRANT, sin cambio de firma):
--   items[].descuento        = descuento PROPIO del producto (descuento total del renglón - la parte del ticket)
--   descuento_ticket         = suma de lo que vino del descuento de TODO el ticket
--   descuento_ticket_tipo/_valor = el descuento del ticket tal como se capturó ('porcentaje' | 'monto')
-- Se ocultan (NULL) cuando el negocio no muestra precios. Un pedido sin descuentos devuelve 0 y se ve igual que antes.
-- Cuerpo tomado de la 184 (última definición en el repo): si la función viva difiere, rehacer sobre pg_get_functiondef.
-- Sigue sin exponer teléfono, dirección ni notas.

CREATE OR REPLACE FUNCTION public.pedido_publico(p_codigo text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'folio', p.folio, 'estado', p.estado, 'estado_nombre', coalesce(p.estado_nombre, p.estado), 'estado_color', p.estado_color,
    'entrega', p.entrega, 'pagado', p.pagado, 'creado_en', p.creado_en, 'actualizado_en', p.actualizado_en,
    'negocio', t.nombre_comercial, 'logo_url', t.logo_url, 'direccion_negocio', NULLIF(btrim(t.direccion), ''),
    'moneda', t.moneda, 'color', c.color, 'slug', c.slug, 'whatsapp', c.whatsapp, 'costo_envio', p.costo_envio,
    'plazo_retiro_dias', c.plazo_retiro_dias, 'mensaje_cliente', p.mensaje_cliente,
    'total', CASE WHEN coalesce(c.mostrar_precios, true) THEN p.total END,
    'pago_preferido', p.pago_preferido,
    'pago_plazo_nombre', p.pago_plazo_nombre,
    'pago_plazo_dias', p.pago_plazo_dias,
    'pago_adelanto', CASE WHEN coalesce(c.mostrar_precios, true) THEN p.pago_adelanto END,
    'descuento_ticket', CASE WHEN coalesce(c.mostrar_precios, true)
      THEN coalesce((SELECT sum(x.descuento_ticket) FROM public.pedido_items x WHERE x.pedido_id = p.id), 0) END,
    'descuento_ticket_tipo', CASE WHEN coalesce(c.mostrar_precios, true) THEN p.descuento_ticket_tipo END,
    'descuento_ticket_valor', CASE WHEN coalesce(c.mostrar_precios, true) THEN p.descuento_ticket_valor END,
    'instrucciones_transferencia', CASE
      WHEN p.pago_preferido = 'TRANSFERENCIA' OR (p.pago_preferido = 'DIFERIDO' AND p.entrega = 'domicilio')
        THEN NULLIF(btrim(c.instrucciones_transferencia), '')
    END,
    'eventos', coalesce((SELECT jsonb_agg(jsonb_build_object('etiqueta', coalesce(e.etiqueta, e.estado), 'color', e.color, 'tipo', e.tipo, 'en', e.creado_en) ORDER BY e.creado_en)
      FROM public.pedido_eventos e WHERE e.pedido_id = p.id AND e.tipo <> 'mensaje'), '[]'::jsonb),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('nombre', i.nombre, 'variante', i.variante, 'unidad', i.unidad, 'cantidad', i.cantidad,
        'precio', CASE WHEN coalesce(c.mostrar_precios, true) THEN i.precio_unitario END,
        'descuento', CASE WHEN coalesce(c.mostrar_precios, true) THEN greatest(i.descuento - i.descuento_ticket, 0) END,
        'imagen', pr.imagen_url) ORDER BY i.nombre)
      FROM public.pedido_items i LEFT JOIN public.productos pr ON pr.id = i.producto_id WHERE i.pedido_id = p.id), '[]'::jsonb)
  )
  FROM public.pedidos_catalogo p
  JOIN public.tenants t ON t.id = p.tenant_id
  LEFT JOIN public.catalogos_en_linea c ON c.tenant_id = p.tenant_id
  WHERE p.codigo_seguimiento = upper(btrim(coalesce(p_codigo, '')))
    AND p_codigo ~* '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{12}$';
$function$;

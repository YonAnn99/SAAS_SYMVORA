# Cómo contribuir a SYMVORA

SYMVORA tiene negocios reales en producción. Lo que se sube a `main` se despliega solo, así que el flujo es estricto.

## Reglas
- **Nunca** subas directo a `main`. Todo cambio entra por Pull Request con revisión de la otra persona.
- Una rama por tarea, corta (máximo 2 días): `feat/nombre-corto`, `fix/nombre-corto` o `chore/nombre-corto`.
- Commits en español con prefijo: `feat:`, `fix:`, `chore:`. Un tema por commit.
- Merge por **squash** en GitHub. Nunca `push --force` a `main`.
- La base de datos es **una sola** (la de `localhost` es la de producción): no ejecutes migraciones ni `UPDATE`/`DELETE` contra ella sin revisión. Las migraciones van numeradas y se prueban primero con `begin; … rollback;`.

## Configuración única (una vez por computadora)
Estas opciones no viajan con el repo; cada persona las corre en su copia:
```bash
git config --local pull.rebase true
git config --local fetch.prune true
git config --local rebase.autoStash true
git config --local alias.sync '!git fetch --prune origin && git pull --rebase --autostash'
git config --local alias.nuevos 'log --oneline HEAD..origin/main'
```
Luego `git sync` trae lo último sin pisar tu trabajo, y `git nuevos` muestra qué cambió en `main`.

## Flujo diario
```bash
git switch main && git pull --rebase --autostash      # al empezar el día
git switch -c feat/nombre-corto                       # una rama por tarea
git add -p && git commit -m "feat: descripción"        # commits pequeños
git fetch origin && git rebase origin/main            # antes del PR y cada día
git push -u origin feat/nombre-corto                  # abre el PR en GitHub
git log --oneline HEAD..origin/main                   # qué cambió el otro mientras trabajo
```

## Antes de abrir un PR
- `npx tsc --noEmit`, `npm run test` y `npm run lint` en verde.
- Si tocas `supabase/migrations/`, cobro (`src/app/api/conekta/`), RLS o `CLAUDE.md`: avisa en el PR; la revisión es obligatoria.
- Si el cambio lo ve todo el equipo (cobro, caja, legal), avísale al dueño antes de mergear.

## Migraciones
- Nombre nuevo: `YYYYMMDDHHMM_descripcion.sql` (con fecha y hora). Así dos personas no eligen el mismo número.
- `scripts/verificar-migraciones.mjs` (corre en CI) falla si aparece un número duplicado. El `140` repetido ya existe y está en la lista de excepciones.
- Aditivas: `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE`. Nada de `DROP` ni renombrar sin plan de dos pasos.

## Datos y llaves
- Usa tu propia base de desarrollo / Supabase de staging. Nunca tus cambios de prueba en un negocio real.
- Las llaves de Conekta en `.env.local` son de **producción**: no las compartas ni pagues para probar.

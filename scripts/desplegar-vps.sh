#!/usr/bin/env bash
# Despliega el commit actual (HEAD) de Geriatría en el VPS.
#
#   bash scripts/desplegar-vps.sh
#
#   0. Corre typecheck, lint y tests en la PC; si alguno falla, no sube nada.
#   1. Sube `git archive HEAD`: sólo lo commiteado viaja.
#   2. Instala y compila en una carpeta NUEVA; si algo falla, lo que corre no se tocó.
#   3. Revisa las migraciones PENDIENTES: si alguna puede editar o borrar datos
#      (DROP, DELETE, TRUNCATE, UPDATE, cambio de tipo), se detiene. Es la regla
#      de CLAUDE.local.md: un despliegue sólo agrega estructura. Para aplicarla
#      igual, después de revisarla: FORZAR_MIGRACION=1 bash scripts/desplegar-vps.sh
#   4. Respaldo (base + estudios) ANTES de `prisma migrate deploy`.
#   5. Cambia `current` y reinicia. Quedan las últimas 3 versiones.
#
# Requiere la clave ~/.ssh/technow_vps (la del VPS de Hostinger). Tiene
# passphrase: en Windows va cargada en el ssh-agent de Windows, que el ssh de
# Git Bash no ve; por eso ahí se usan ssh.exe/scp.exe de Windows.
# Otra clave: GERIATRIA_VPS_CLAVE=~/.ssh/otra bash scripts/desplegar-vps.sh
set -euo pipefail

SERVIDOR="${GERIATRIA_VPS:-root@179.197.76.228}"
CLAVE="${GERIATRIA_VPS_CLAVE:-$HOME/.ssh/technow_vps}"

SSH=ssh SCP=scp
ruta() { printf '%s' "$1"; }
if [ -x /c/Windows/System32/OpenSSH/ssh.exe ] && command -v cygpath >/dev/null; then
  SSH=/c/Windows/System32/OpenSSH/ssh.exe SCP=/c/Windows/System32/OpenSSH/scp.exe
  ruta() { cygpath -w "$1"; }
fi
[ -f "$CLAVE" ] || { echo "✗ No existe la clave $CLAVE" >&2; exit 1; }

cd "$(git rev-parse --show-toplevel)"

# Sin CI en GitHub, esta es la única verificación antes de producción.
# Se verifica la copia de trabajo pero se despliega HEAD: para que lo verificado
# sea lo que viaja, la copia tiene que estar limpia (incluidos los archivos
# nuevos sin agregar, que podrían hacer pasar tests que HEAD no pasa).
# De a un paquete por vez: en paralelo, api y web recompilan
# packages/schemas/dist al mismo tiempo y en Windows chocan (EPERM).
# CI=1: ningún test runner queda en modo watch esperando.
# Sólo para una urgencia: SALTEAR_VERIFICACION=1 bash scripts/desplegar-vps.sh
SUCIOS=$(git status --porcelain)
if [ "${SALTEAR_VERIFICACION:-0}" = 1 ]; then
  echo "⚠ SALTEAR_VERIFICACION=1: se despliega SIN typecheck, lint ni tests." >&2
  [ -z "$SUCIOS" ] || echo "⚠ Hay cambios sin commitear: NO se despliegan (sólo viaja HEAD)." >&2
else
  if [ -n "$SUCIOS" ]; then
    printf '%s\n' "$SUCIOS" >&2
    echo "✗ Hay cambios sin commitear: la verificación no probaría lo que se despliega." >&2
    echo "  Commitealos o guardalos (git stash -u) y volvé a correr el script." >&2
    exit 1
  fi
  LOGS=$(mktemp -d)
  for paso in typecheck lint test; do
    echo "→ Verificando: $paso (detalle en $LOGS/$paso.log)"
    if ! CI=1 pnpm -r --workspace-concurrency=1 run "$paso" >"$LOGS/$paso.log" 2>&1; then
      tail -n 60 "$LOGS/$paso.log" >&2
      echo "✗ Falló '$paso': no se despliega nada. Salida completa: $LOGS/$paso.log" >&2
      exit 1
    fi
    rm -f "$LOGS/$paso.log"
  done
  rmdir "$LOGS"
fi

SHA=$(git rev-parse --short HEAD)
PAQUETE="$(mktemp -d)/geriatria-$SHA.tgz"
git archive --format=tar.gz -o "$PAQUETE" HEAD
echo "→ Subiendo $SHA"
"$SCP" -q -i "$(ruta "$CLAVE")" "$(ruta "$PAQUETE")" "$SERVIDOR:/tmp/geriatria-$SHA.tgz"
rm -f "$PAQUETE"

"$SSH" -i "$(ruta "$CLAVE")" -o BatchMode=yes "$SERVIDOR" "SHA=$SHA FORZAR_MIGRACION=${FORZAR_MIGRACION:-0} bash -s" <<'REMOTO'
set -euo pipefail
BASE=/opt/geriatria
R=$BASE/releases/$SHA-$(date +%Y%m%d%H%M%S)
SERV="geriatria-api geriatria-web"
run() {
  sudo -u geriatria -H bash -c 'set -a; . /opt/geriatria/shared/.env; set +a; cd "$0" && exec env HOME=/opt/geriatria COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=1 "$@"' "$R" "$@"
}

install -d -o geriatria -g geriatria "$R"
tar -xzf "/tmp/geriatria-$SHA.tgz" -C "$R"; rm -f "/tmp/geriatria-$SHA.tgz"
for d in . apps/api apps/web; do ln -sf $BASE/shared/.env "$R/$d/.env"; done
# En producción no se siembra NUNCA: los seeds borran registros para ser
# idempotentes. Sin los archivos, `db:seed` y compañía no tienen qué correr,
# aunque alguien los tipee a mano. (seed.ts además se niega con NODE_ENV=production.)
rm -f "$R"/apps/api/prisma/seed*.ts
if ls "$R"/apps/api/prisma/seed*.ts >/dev/null 2>&1; then echo "✗ quedaron seeds en el release"; exit 1; fi
chown -R geriatria:geriatria "$R"

echo "→ Instalando dependencias"
# NODE_ENV=production (del .env) haría que pnpm se saltee las devDependencies,
# que son las que compilan (tsup, typescript, prisma).
run env NODE_ENV=development corepack pnpm install --frozen-lockfile 2>&1 | tail -1
run corepack pnpm --filter @geriatria/api run db:generate 2>&1 | grep -iE "generated|error" | head -1

echo "→ Compilando"
run corepack pnpm build 2>&1 | grep -iE "error|✓ Compiled" | tail -3
test -f "$R/apps/api/dist/index.cjs" && test -f "$R/apps/web/.next/BUILD_ID"

echo "→ Revisando migraciones pendientes"
APLICADAS=$(sudo -u postgres /usr/pgsql-18/bin/psql -d geriatria -Atc "select migration_name from _prisma_migrations where finished_at is not null")
PELIGROSAS=""
for m in "$R"/apps/api/prisma/migrations/*/; do
  n=$(basename "$m"); grep -qxF "$n" <<<"$APLICADAS" && continue
  echo "  pendiente: $n"
  if grep -qiE '\b(DROP|DELETE|TRUNCATE|UPDATE)\b|ALTER COLUMN .* TYPE' "$m/migration.sql"; then
    PELIGROSAS="$PELIGROSAS $n"
  fi
done
if [ -n "$PELIGROSAS" ] && [ "$FORZAR_MIGRACION" != 1 ]; then
  echo "✗ Estas migraciones pueden editar o borrar datos:$PELIGROSAS"
  echo "  Revisalas. Si son seguras: FORZAR_MIGRACION=1 bash scripts/desplegar-vps.sh"
  echo "  (Si borran una tabla, la base lo va a rechazar igual: ver geriatria-proteccion.sql)"
  rm -rf "$R"; exit 1
fi

echo "→ Respaldo previo a migrar"
/usr/local/bin/geriatria-respaldo

echo "→ Migraciones"
sudo -u geriatria -H bash -c 'set -a; . /opt/geriatria/shared/.env; set +a; cd "$0/apps/api" && exec env HOME=/opt/geriatria ./node_modules/.bin/prisma migrate deploy' "$R" 2>&1 | grep -iE "applied|no pending|error" | tail -3

echo "→ Activando"
ln -sfn "$R" $BASE/current
systemctl restart $SERV
sleep 8
for s in $SERV; do systemctl is-active --quiet "$s" || { echo "✗ $s no arrancó"; exit 1; }; done
curl -fsS -o /dev/null http://127.0.0.1:13027/health

ACTUAL=$(readlink -f $BASE/current)
ls -1dt $BASE/releases/*/ | sed 's#/$##' | grep -vxF "$ACTUAL" | tail -n +3 | xargs -r rm -rf
echo "✓ Desplegado $(basename "$R")"
REMOTO

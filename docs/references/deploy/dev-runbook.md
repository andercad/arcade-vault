# Runbook: entorno dev (Vercel + Neon `develop`) y prueba en el móvil

SPEC 37. Dev es la rama `develop` publicada en `https://arkade-vault-dev.vercel.app` (Preview del mismo proyecto de Vercel que producción), contra Neon `develop` (datos y Neon Auth). Acceso solo para el dueño del proyecto (Vercel Authentication).

Producción sigue en `prod-runbook.md`: manual y de solo lectura para Claude.

Placeholders: `<DEV_URL>` = `https://arkade-vault-dev.vercel.app` (sin `/` final), `<DEV_HOST>` = `arkade-vault-dev.vercel.app`.

> Nunca pegues claves ni tokens en el repo, en este archivo ni en el chat con Claude. Los valores reales viven solo en los paneles de Vercel y Neon. Si alguno se expone, rótalo.

## 1. Flujo de ramas (gitflow ligero)

| Rama                | Sale de   | PR a      | Despliega                                |
| ------------------- | --------- | --------- | ---------------------------------------- |
| `feature/<NN-slug>` | `develop` | `develop` | no                                       |
| `develop`           | `master`  | `master`  | `<DEV_URL>` (Preview)                    |
| `hotfix/<slug>`     | `master`  | `master`  | no                                       |
| `master`            | –         | –         | producción                               |

- `vercel.json` (`ignoreCommand`) solo construye `master` y `develop`; el resto de ramas sale como _Ignored_.
- Sin previews por rama `feature/*`: cada URL distinta exigiría su `SITE_URL` y su `trusted_origin`.
- **Hotfix:** tras mergear `hotfix/<slug>` en `master`, mergear `master` en `develop` (paso obligatorio; si no, `develop` pierde el arreglo).
- **Migraciones:** se aplican a Neon `develop` al implementar; a `production` a mano con `prod-runbook.md` al pasar a `master`.
- Rama por defecto de GitHub = `develop` (Settings → Default branch).

## 2. Vercel

1. **Dominio:** Settings → Domains → añadir `<DEV_HOST>` asignado a la rama `develop` (la rama debe existir en el remoto).
2. **Variables** (Settings → Environment Variables): entorno **Preview**, acotadas a la rama `develop`. No tocar las de Production.

   | Variable             | Valor                                                            |
   | -------------------- | ---------------------------------------------------------------- |
   | `DATABASE_URL`       | cadena _pooled_ de `arcade_app` en Neon `develop`; **Sensitive** |
   | `NEON_AUTH_BASE_URL` | Base URL de Neon Auth de `develop`                               |
   | `NEON_API_KEY`       | key de plataforma de ámbito mínimo; **Sensitive**                |
   | `NEON_PROJECT_ID`    | id del proyecto                                                  |
   | `NEON_BRANCH_ID`     | `br-shy-butterfly-bh290qvr`                                      |
   | `SITE_URL`           | `<DEV_URL>`                                                      |
   | `NG_ALLOWED_HOSTS`   | `<DEV_HOST>`                                                     |
   | `RESEND_API_KEY`     | la de local; **Sensitive**                                       |
   | `CONTACT_TO_EMAIL`   | la de local                                                      |
   | `CONTACT_FROM_EMAIL` | la de local                                                      |

   Revisar `DATABASE_URL` antes del primer deploy: debe apuntar a `develop`, nunca a `production`.

3. **Deployment Protection:** Vercel Authentication activa (_Standard Protection_). Solo entra quien inicie sesión con la cuenta de Vercel del proyecto. En el móvil: abrir `<DEV_URL>` e iniciar sesión de Vercel una vez. (La contraseña de despliegue es de pago; no se usa.)
4. **Indexación:** `vercel.json` envía `X-Robots-Tag: noindex, nofollow` solo en `<DEV_HOST>`.

## 3. Neon Auth (rama `develop`)

- Añadir `<DEV_URL>` a `trusted_origins` (panel de Neon → Auth, o `add_auth_trusted_domain` con `branch_id` explícito).
- `SITE_URL`, el dominio y `trusted_origins` deben ser **exactamente el mismo valor**, sin `/` final; si no, CSRF 403 o `INVALID_ORIGIN`.
- **OAuth no cambia:** el callback de Google y GitHub es el de Neon Auth, no el de la app. No hay que tocar las apps OAuth.

## 4. Comprobaciones con `curl`

```sh
# Sin sesión de Vercel: 401
curl -s -o /dev/null -w "%{http_code}\n" https://arkade-vault-dev.vercel.app/

# noindex en dev
curl -sI https://arkade-vault-dev.vercel.app/ | grep -i x-robots-tag

# Producción: 200 y sin x-robots-tag
curl -sI https://arkade-vault-eight.vercel.app/ | grep -iE "^HTTP|x-robots-tag"
```

- Push a una rama `feature/*`: el despliegue debe aparecer como _Ignored_ en Vercel.
- Con `develop` verificar que no cambió ninguna variable de Production.

## 5. Prueba local en el móvil

El acceso por IP de LAN (`ng serve --host 0.0.0.0`) no sirve para probar auth ni PWA (sin HTTPS, `SITE_URL` y `trusted_origins` no casan). Dos alternativas:

### Android por USB (`adb reverse`)

`localhost` es un origen seguro: service worker y PWA funcionan, y coincide con `SITE_URL=http://localhost:4200` del `.env`.

1. En el móvil: activar _Opciones de desarrollador_ y _Depuración USB_; conectar por cable.
2. `adb devices` debe listar el dispositivo autorizado.
3. `adb reverse tcp:4200 tcp:4200`
4. `npm start` en el PC.
5. En el móvil, Chrome → `http://localhost:4200`.
6. Depurar desde el PC: `chrome://inspect/#devices`.

### Túnel (iOS o sin cable)

1. `npm start`.
2. `cloudflared tunnel --url http://localhost:4200` → copiar la URL `https://<algo>.trycloudflare.com`.
3. `.env`: `SITE_URL=<URL del túnel>` (sin `/` final) y reiniciar `npm start`.
4. Permitir el host: `NG_ALLOWED_HOSTS=<host del túnel>` o `npx ng serve --allowed-hosts <host del túnel>`.
5. Neon `develop` → Auth → `trusted_origins`: añadir la URL del túnel.
6. Abrir la URL del túnel en el móvil.
7. **Al terminar:** quitar la URL del túnel de `trusted_origins`, y volver `SITE_URL` a `http://localhost:4200`.

## 6. Verificación manual en dev (desde el móvil)

Con la sesión de Vercel iniciada en `<DEV_URL>`:

- Login por email y por Google.
- Guardar una puntuación; debe aparecer en Neon `develop` (`scores`).
- Instalar la PWA.
- Pantalla completa en el reproductor.
- Formulario de contacto.

Limitaciones:

- Sin _Protection Bypass_ (plan gratuito), `npm run perf`, Lighthouse y `security-auditor` no pueden ir contra dev: usar local (`:4200`) o el build servido.
- La PWA instalada en iOS no comparte la cookie de Vercel y pide login otra vez: iniciar sesión de Vercel dentro de la PWA o probar en el navegador.

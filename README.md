# Divider

**La cuenta es de la mesa.** Fotografía la boleta, comparte el link y cada uno toca lo que consumió.

Construido en el Supabase Builder Day Santiago (90 min, desde cero).

## Cómo funciona
1. El anfitrión fotografía la boleta (se comprime en el navegador y se sube a Supabase Storage).
2. La Edge Function `parse-receipt` la envía a Amazon Bedrock (Converse API, Claude Haiku 4.5). El modelo **solo transcribe**.
3. El código normaliza los montos y valida que ítems − descuentos = total. Si no cuadra, se ajusta a mano.
4. Los datos viven en Postgres con RLS: solo los miembros de la cuenta pueden leerla.
5. Una mesa puede tener varias boletas, cada una por ítem o en partes iguales. Todas suman a un solo monto por persona. El anfitrión marca quién pagó cada una y la mesa calcula quién le transfiere a quién.

## Stack
Vite · React · TypeScript · supabase-js · Supabase (Postgres, Auth anónimo, Storage, Edge Functions, Realtime) · Vercel

## Desarrollo

Requisitos: Node.js 24 y npm. Para Supabase local y Playwright, necesitas Docker en ejecución.

```bash
npm ci
cp .env.example .env.local   # completa la URL y la clave pública de Supabase
npm run dev
```

## Verificaciones

```bash
npm run lint
npm run build                # comprueba tipos y genera dist/
npm test
npx playwright install chromium
npx supabase start -x edge-runtime,studio,pgadmin-schema-diff,imgproxy,mailpit,logflare,vector,supavisor
npm run test:e2e
npx supabase stop
```

Si ya tenías Supabase local en ejecución antes de añadir una migración, aplica las pendientes con `npx supabase migration up --local`. Playwright lee la URL y clave pública del Supabase local y sirve su propia compilación, sin usar credenciales remotas. La suite comprueba Auth anónimo, Postgres, Realtime y Storage reales; solo simula la función de lectura de boletas.

## Despliegue

1. En Supabase, habilita Auth anónimo, vincula el proyecto con `npx supabase link --project-ref <ref>` y aplica las migraciones con `npx supabase db push`.
2. Configura los secretos de la Edge Function (`AWS_BEARER_TOKEN_BEDROCK`, `BEDROCK_REGION` y, opcionalmente, `BEDROCK_MODEL_ID`) en Supabase y ejecuta `npx supabase functions deploy parse-receipt`.
3. En Vercel, usa Node.js 24, comando de compilación `npm run build` y directorio de salida `dist`. Define `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` antes de compilar. No agregues secretos de Bedrock al frontend.
   Al publicar un cambio que toca las tres partes, sigue este orden: migraciones, Edge Function y frontend.
4. En un entorno de staging, comprueba una boleta real con Bedrock y el flujo entre dos dispositivos antes de promover el despliegue.

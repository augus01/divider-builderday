# Divider

**La cuenta es de la mesa.** Fotografía la boleta, comparte el link y cada uno toca lo que consumió.

Construido en el Supabase Builder Day Santiago (90 min, desde cero).

## Cómo funciona
1. El anfitrión fotografía la boleta (se comprime en el navegador y se sube a Supabase Storage).
2. La Edge Function `parse-receipt` la envía a Amazon Bedrock (Converse API, Claude Haiku 4.5). El modelo **solo transcribe**.
3. El código normaliza los montos y valida que ítems − descuentos = total. Si no cuadra, se ajusta a mano.
4. Los datos viven en Postgres con RLS: solo los miembros de la cuenta pueden leerla.

## Stack
Vite · React · TypeScript · supabase-js · Supabase (Postgres, Auth anónimo, Storage, Edge Functions, Realtime) · Vercel

## Desarrollo
```bash
cp .env.example .env.local   # URL y publishable key del proyecto
npm install
npm run dev
```

Secrets de la Edge Function: `AWS_BEARER_TOKEN_BEDROCK`, `BEDROCK_REGION` y, de forma opcional, `BEDROCK_MODEL_ID`.

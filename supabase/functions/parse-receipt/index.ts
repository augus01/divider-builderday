// parse-receipt: transcribe una boleta con Bedrock (Converse, Claude Haiku 4.5).
// El modelo SOLO transcribe; aquí se normalizan montos y se valida que cuadre.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { normalize, type RawReceipt } from "./normalize.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = `Eres un transcriptor de boletas de restaurante. Tu único trabajo es copiar lo que está impreso.
- No calcules, no corrijas, no sumes, no infieras precios que no se ven.
- Copia cada monto como texto, exactamente como aparece (por ejemplo "12.990" o "$ 3.500").
- Una línea por ítem consumido. Si la boleta muestra cantidad, cópiala; si no, usa "1".
- Los descuentos, promociones o cortesías van en "discounts", no en "items".
- "total" es el total a pagar impreso SIN propina. La propina sugerida va en "tip_suggested".
- Si un campo no aparece, déjalo vacío.
Usa la herramienta record_receipt.`;

const TOOL = {
  toolSpec: {
    name: "record_receipt",
    description: "Registra la transcripción literal de la boleta.",
    inputSchema: {
      json: {
        type: "object",
        properties: {
          merchant: { type: "string" },
          currency: { type: "string", description: "Código ISO, por ejemplo CLP" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                qty: { type: "string" },
                unit_price: { type: "string" },
                line_total: { type: "string" },
              },
              required: ["name", "line_total"],
            },
          },
          discounts: {
            type: "array",
            items: {
              type: "object",
              properties: { name: { type: "string" }, amount: { type: "string" } },
              required: ["name", "amount"],
            },
          },
          subtotal: { type: "string" },
          tip_suggested: { type: "string" },
          total: { type: "string" },
        },
        required: ["items", "total"],
      },
    },
  },
};

async function transcribe(bytes: Uint8Array, format: "jpeg" | "png" | "webp"): Promise<RawReceipt> {
  const region = Deno.env.get("BEDROCK_REGION") ?? "us-east-1";
  const model = Deno.env.get("BEDROCK_MODEL_ID") ?? "global.anthropic.claude-haiku-4-5-20251001-v1:0";
  const key = Deno.env.get("AWS_BEARER_TOKEN_BEDROCK");
  if (!key) throw new Error("Falta el secret AWS_BEARER_TOKEN_BEDROCK");

  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));

  const res = await fetch(
    `https://bedrock-runtime.${region}.amazonaws.com/model/${encodeURIComponent(model)}/converse`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        system: [{ text: SYSTEM }],
        messages: [{
          role: "user",
          content: [
            { image: { format, source: { bytes: btoa(bin) } } },
            { text: "Transcribe esta boleta." },
          ],
        }],
        inferenceConfig: { maxTokens: 4096, temperature: 0 },
        toolConfig: { tools: [TOOL], toolChoice: { tool: { name: "record_receipt" } } },
      }),
    },
  );
  if (!res.ok) throw new Error(`Bedrock ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const out = await res.json();
  const block = out?.output?.message?.content?.find((c: { toolUse?: unknown }) => c.toolUse);
  if (!block) throw new Error("El modelo no devolvió la transcripción");
  return block.toolUse.input as RawReceipt;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "no autenticado" }, 401);

    // `receipt` agrega o reemplaza una boleta puntual; solo `bill_id` lee la primera boleta de la mesa.
    const { bill_id, receipt } = await req.json();
    const { data: bill } = await userClient.from("bills").select("id, host_id, receipt_path").eq("id", receipt?.bill_id ?? bill_id).single();
    if (!bill || bill.host_id !== user.id) return json({ error: "solo el anfitrión puede leer la boleta" }, 403);
    const path = receipt ? receipt.path : bill.receipt_path;
    if (receipt && !String(path).startsWith(`${user.id}/`)) return json({ error: "boleta inválida" }, 400);
    if (!path) return json({ error: "la cuenta no tiene boleta" }, 400);

    const { data: file, error: dlErr } = await admin.storage.from("receipts").download(path);
    if (dlErr || !file) return json({ error: "no se pudo descargar la boleta" }, 500);
    const type = file.type.includes("png") ? "png" : file.type.includes("webp") ? "webp" : "jpeg";

    const raw = await transcribe(new Uint8Array(await file.arrayBuffer()), type);
    const n = normalize(raw);

    const rows = [
      ...n.items.map((it, i) => ({ kind: "item", position: i, ...it })),
      ...n.discounts.map((d, i) => ({
        kind: "discount", position: 1000 + i, name: d.name, qty: 1, unit_price: null, line_total: d.amount,
      })),
    ];
    const { error } = await userClient.rpc("replace_receipt", {
      p_bill_id: bill.id,
      p_receipt_id: receipt?.id ?? null,
      p_items: rows,
      p_receipt: {
        status: "review",
        merchant: n.merchant,
        currency: n.currency,
        subtotal: n.subtotal,
        discount_total: n.discount_total,
        total: n.total,
        parse_ok: n.ok,
        raw_parse: raw,
      },
    });
    if (error) throw new Error(error.message);

    return json({ ok: n.ok, computed: n.computed, total: n.total, items: rows.length });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

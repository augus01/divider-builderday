import { expect, test } from "@playwright/test";

const user = { id: "fixture-host", aud: "authenticated", app_metadata: {}, user_metadata: {} };
const bill = { id: "fixture-bill", code: "ABC123", host_id: user.id, status: "open", merchant: "Cena de prueba", currency: "CLP", total: 10000, tip_pct: 0 };

test.beforeEach(async ({ page }) => {
  await page.route("**/auth/v1/signup", (route) => route.fulfill({
    json: { user, access_token: "fixture", refresh_token: "fixture", expires_in: 3600, token_type: "bearer" },
  }));
});

test("Mesa moves focus into the QR sheet, traps it and restores it after dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/rest/v1/bills?*", (route) => route.fulfill({ json: bill }));
  await page.route("**/rest/v1/bill_members?*", (route) => route.fulfill({ json: [{ user_id: user.id, name: "Cata" }] }));
  await page.route("**/rest/v1/items?*", (route) => route.fulfill({
    json: [{ id: "pizza", kind: "item", name: "Pizza", qty: 1, line_total: 10000 }],
  }));
  await page.route("**/rest/v1/claims?*", (route) => route.fulfill({ json: [] }));
  await page.routeWebSocket("**/realtime/v1/websocket?*", () => {});
  await page.goto(`/#/b/${bill.id}`);

  const trigger = page.getByRole("button", { name: "Mostrar QR para invitar" });
  const sheet = page.getByRole("dialog", { name: "Entra con tu teléfono" });
  const close = sheet.getByRole("button", { name: "Listo" });
  const share = sheet.getByRole("button", { name: "Compartir link" });

  await trigger.press("Enter");
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(share).toBeFocused();
  const backgroundTrigger = page.getByRole("button", { name: "Mostrar QR para invitar", includeHidden: true });
  await backgroundTrigger.evaluate((button) => (button as HTMLButtonElement).focus());
  await expect(share).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  for (const dismiss of [
    () => close.click(),
    () => sheet.click({ position: { x: 5, y: 5 } }),
  ]) {
    await trigger.press("Enter");
    await dismiss();
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});

test("Home focuses the name field and restores the exact opener without dismissing a pending submission", async ({ page }) => {
  const response = Promise.withResolvers<void>();
  await page.route("**/rest/v1/rpc/create_bill", async (route) => {
    await response.promise;
    await route.fulfill({ status: 400, json: { message: "No se pudo abrir la mesa." } });
  });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Crear una cuenta" }).last();
  await trigger.click();

  const sheet = page.getByRole("dialog", { name: "¿Cómo te llamas?" });
  const name = sheet.getByRole("textbox", { name: "Tu nombre" });
  const cancel = sheet.getByRole("button", { name: "Cancelar" });
  const submit = sheet.getByRole("button", { name: "Abrir la mesa" });
  await expect(name).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet.getByText(/Escribe tu nombre/)).toBeVisible();

  try {
    await name.fill("Cata");
    await submit.click();
    await expect(cancel).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeVisible();
  } finally {
    response.resolve();
  }
  await expect(sheet.getByText("No se pudo abrir la mesa.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
});

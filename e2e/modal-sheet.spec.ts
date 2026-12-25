import { expect, test } from "@playwright/test";

const user = { id: "fixture-host", aud: "authenticated", app_metadata: {}, user_metadata: {} };

test.beforeEach(async ({ page }) => {
  await page.route("**/auth/v1/signup", (route) => route.fulfill({
    json: { user, access_token: "fixture", refresh_token: "fixture", expires_in: 3600, token_type: "bearer" },
  }));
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

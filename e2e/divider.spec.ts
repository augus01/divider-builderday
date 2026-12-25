import { expect, test, type Page } from "@playwright/test";

const picture = {
  name: "boleta.png",
  mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR4AexROQoAMAhL/P+f286B1iEWHAxkEMEcxjIRMNHwAEmQd2ri+gjnKXjxvwNVyOb6DjJF3Y8DwO5gAwAA//8sXAUwAAAABklEQVQDADuLV+Fe3/nSAAAAAElFTkSuQmCC", "base64"),
};

async function createBill(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Crear una cuenta", exact: true }).first().click();
  await page.getByLabel("Tu nombre").fill("Cata");
  await page.getByRole("button", { name: "Abrir la mesa" }).click();
  await expect(page.getByRole("heading", { name: "Sube la foto de la boleta" })).toBeVisible();
}

async function fillItem(page: Page, name: string, amount: string) {
  await page.getByLabel("Detalle").fill(name);
  await page.getByLabel("Monto", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Listo", exact: true }).click();
}

function item(page: Page, name: string) {
  return page.locator(".list-row").filter({ has: page.getByText(name, { exact: true }) });
}

test("Review blocks negative totals but allows a fully discounted receipt", async ({ page }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await fillItem(page, "Pizza", "1000");
  await page.getByRole("button", { name: "Descuento", exact: true }).click();
  await page.getByLabel("Monto", { exact: true }).fill("1500");
  await page.getByRole("button", { name: "Listo", exact: true }).click();

  const total = page.getByLabel("Total impreso en la boleta");
  const save = page.getByRole("button", { name: "Todo bien, crear la salida" });
  await total.fill("-500");
  await expect(save).toBeDisabled();
  await expect(page.getByRole("status")).toHaveText("El descuento no puede superar la suma de los ítems.");

  await expect(page.getByRole("button", { name: "Editar Descuento" })).toBeVisible();
  await page.getByRole("button", { name: "Editar Descuento" }).click();
  await page.getByLabel("Monto", { exact: true }).fill("1000");
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("El total impreso no puede ser negativo.");
  await expect(save).toBeDisabled();

  await total.fill("0");
  await expect(page.getByRole("status")).toHaveText("Cuadra con la boleta");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("img", { name: /Código QR para entrar/ })).toBeVisible();
});

test("Review blocks named items without an amount but saves with a blank row", async ({ page }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Cena de prueba");
  await fillItem(page, "Pizza", "8000");

  const total = page.getByLabel("Total impreso en la boleta");
  const add = page.getByRole("button", { name: "Agregar un ítem que falta" });
  const save = page.getByRole("button", { name: "Todo bien, crear la salida" });
  await total.fill("8000");
  await add.click();
  await page.getByLabel("Detalle").fill("Jugo");
  await expect(save).toBeDisabled();
  await expect(page.getByLabel("Monto", { exact: true })).toHaveAccessibleDescription("Falta el monto");

  await page.getByLabel("Monto", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  const jugo = page.getByRole("button", { name: "Editar Jugo" });
  await expect(jugo).toHaveAccessibleDescription("Falta el monto");
  await expect(save).toBeDisabled();
  await jugo.click();
  await fillItem(page, "Jugo", "2000");
  await total.fill("10000");
  await expect(save).toBeEnabled();

  await add.click();
  await page.getByLabel("Detalle").fill("Postre");
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "Quitar" }).click();
  await expect(save).toBeEnabled();
  await add.click();
  await save.click();
  await expect(page.getByRole("img", { name: "Código QR para entrar a Cena de prueba" })).toBeVisible();
  await page.getByRole("link", { name: "Volver a revisar la boleta" }).click();
  await expect(page.getByRole("button", { name: "Editar Pizza" })).toBeVisible();
  await expect(jugo).toBeVisible();
  await expect(page.getByText("2 ítems", { exact: true })).toBeVisible();
});

test("manual bill, live claims between two people, closure and persistent history", async ({ page, browser, baseURL }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Cena de prueba");
  await fillItem(page, "Pizza", "8000");
  await page.getByRole("button", { name: "Agregar un ítem que falta" }).click();
  await fillItem(page, "Jugo", "2000");
  const total = page.getByLabel("Total impreso en la boleta");
  const save = page.getByRole("button", { name: "Todo bien, crear la salida" });
  await total.fill("11000");
  await expect(page.getByText(/Faltan .* para cuadrar/)).toBeVisible();
  await expect(save).toBeDisabled();
  await total.fill("10000");
  await expect(page.getByText("Cuadra con la boleta")).toBeVisible();
  await save.click();

  await expect(page.getByRole("img", { name: "Código QR para entrar a Cena de prueba" })).toBeVisible();
  const code = await page.locator(".qr-code").textContent();
  expect(code).toMatch(/^[A-F0-9]{6}$/);
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(`${baseURL}/#/m/${code}`);
    await guest.getByLabel("Tu nombre").fill("Pablo");
    await guest.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText("Pablo", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ir a la cuenta" }).click();

    const guestPizza = item(guest, "Pizza");
    const hostPizza = item(page, "Pizza");
    await guest.route("**/rest/v1/claims**", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({ status: 400, json: { message: "No se pudo guardar" } });
    });
    await guestPizza.getByRole("button", { name: "Reclamar" }).click();
    await expect(guest.getByText("No pudimos actualizar el reclamo: No se pudo guardar")).toBeVisible();
    await expect(guestPizza.getByRole("button", { name: "Reclamar" })).toBeEnabled();
    await expect(hostPizza.getByText("Sin dueño")).toBeVisible();
    await guest.unroute("**/rest/v1/claims**");

    await guestPizza.getByRole("button", { name: "Reclamar" }).click();
    await expect(hostPizza.getByRole("button", { name: "Sumarme a Pizza, que tiene Pablo" })).toBeVisible();
    await guestPizza.getByRole("button", { name: "Soltar Pizza" }).click();
    await expect(hostPizza.getByRole("button", { name: "Reclamar" })).toBeVisible();
    await hostPizza.getByRole("button", { name: "Reclamar" }).click();
    await expect(guestPizza.getByRole("button", { name: "Sumarme a Pizza, que tiene Cata" })).toBeVisible();
    await item(guest, "Jugo").getByRole("button", { name: "Reclamar" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Cerrar mesa" }).click();
    for (const [person, paid] of [[page, /Pagaste .*8\.800/], [guest, /Pagaste .*2\.200/]] as const) {
      await expect(person.getByRole("heading", { name: "La cuenta quedó cerrada." })).toBeVisible();
      await person.getByRole("link", { name: "Ver mis salidas" }).click();
      await person.reload();
      await expect(person.getByRole("heading", { name: "Mis salidas" })).toBeVisible();
      const entry = person.getByRole("region", { name: "Anteriores" }).getByRole("link", { name: /Cena de prueba/ });
      await expect(entry).toContainText(paid);

      const landing = person.getByRole("heading", { name: /La cuenta es de todos/ });
      await person.getByRole("link", { name: "Divider, inicio" }).click();
      await expect(landing).toBeVisible();

      await person.goto("/");
      await person.reload();
      await expect(landing).toBeVisible();
      await person.getByRole("link", { name: "Ver mis salidas" }).click();
      await expect(entry).toContainText(paid);
    }
  } finally {
    await guestContext.close();
  }
});

test("receipt edits preserve claims and require confirmation to remove a claimed item", async ({ page, browser, baseURL }, testInfo) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Cena compartida");
  await fillItem(page, "Pizza", "8000");
  const add = page.getByRole("button", { name: "Agregar un ítem que falta" });
  await add.click();
  await fillItem(page, "Jugo", "2000");
  const total = page.getByLabel("Total impreso en la boleta");
  const save = page.getByRole("button", { name: "Todo bien, crear la salida" });
  const back = page.getByRole("link", { name: "Volver a revisar la boleta" });
  await total.fill("10000");
  await save.click();
  const code = await page.locator(".qr-code").textContent();

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(`${baseURL}/#/m/${code}`);
    await guest.getByLabel("Tu nombre").fill("Pablo");
    await guest.getByRole("button", { name: "Entrar", exact: true }).click();
    const claim = async (name: string) => {
      const saved = guest.waitForResponse((res) => res.request().method() === "POST" && res.url().includes("/rest/v1/claims"));
      await item(guest, name).getByRole("button", { name: "Reclamar" }).click();
      expect((await saved).ok()).toBeTruthy();
    };
    await claim("Pizza");

    await back.click();
    await page.getByRole("button", { name: "Editar Pizza" }).click();
    await fillItem(page, "Pizza familiar", "8000");
    await save.click();
    await expect(back).toBeVisible();
    await guest.reload();
    await expect(item(guest, "Pizza familiar").getByRole("button", { name: "Soltar Pizza familiar" })).toBeVisible();
    await guest.screenshot({ path: testInfo.outputPath("claims-preserved.png") });

    await back.click();
    await page.getByRole("button", { name: "Editar Jugo" }).click();
    await page.getByRole("button", { name: "Quitar" }).click();
    await add.click();
    await fillItem(page, "Agua", "3000");
    await total.fill("11000");
    await claim("Jugo");
    await save.click();
    const warning = page.getByRole("dialog", { name: "¿Quitar ítems con reclamos?" });
    await expect(warning).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("confirm-claim-removal.png") });
    await warning.getByRole("button", { name: "Cancelar" }).click();
    await expect(warning).toBeHidden();
    await guest.reload();
    await expect(item(guest, "Jugo").getByRole("button", { name: "Soltar Jugo" })).toBeVisible();
    await expect(item(guest, "Agua")).toHaveCount(0);

    await save.click();
    await warning.getByRole("button", { name: "Quitar ítems y guardar" }).click();
    await expect(back).toBeVisible();
    await guest.reload();
    await expect(item(guest, "Agua")).toBeVisible();
    await expect(item(guest, "Jugo")).toHaveCount(0);
    await expect(item(guest, "Pizza familiar").getByRole("button", { name: "Soltar Pizza familiar" })).toBeVisible();
  } finally {
    await guestContext.close();
  }
});

for (const ordering of ["close first", "unclaim sole owner first", "unclaim shared owner first"] as const) {
  test(`close and unclaim use the same claim state: ${ordering}`, async ({ page, browser, baseURL }) => {
    await createBill(page);
    await page.getByRole("link", { name: "Anotar a mano" }).click();
    await fillItem(page, "Pizza", "8000");
    await page.getByLabel("Total impreso en la boleta").fill("8000");
    await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
    const code = await page.locator(".qr-code").textContent();
    expect(code).toMatch(/^[A-F0-9]{6}$/);

    const guestContext = await browser.newContext();
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    try {
      const guest = await guestContext.newPage();
      await guest.goto(`${baseURL}/#/m/${code}`);
      await guest.getByLabel("Tu nombre").fill("Pablo");
      await guest.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page.getByText("Pablo", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Ir a la cuenta" }).click();

      const hostPizza = item(page, "Pizza");
      const guestPizza = item(guest, "Pizza");
      await guestPizza.getByRole("button", { name: "Reclamar" }).click();
      await expect(hostPizza.getByRole("button", { name: "Sumarme a Pizza, que tiene Pablo" })).toBeVisible();
      if (ordering === "unclaim shared owner first") {
        await hostPizza.getByRole("button", { name: "Sumarme a Pizza, que tiene Pablo" }).click();
        await expect(guestPizza.getByRole("button", { name: "Entre 2 personas" })).toBeVisible();
        await expect(hostPizza.getByRole("button", { name: "Entre 2 personas" })).toBeVisible();
      }

      const unclaim = guestPizza.getByRole("button", { name: "Soltar Pizza" });
      const close = page.getByRole("button", { name: "Cerrar mesa" });
      const closeFirst = ordering === "close first";
      const claimsURL = "**/rest/v1/claims**";
      const closeURL = "**/rest/v1/rpc/close_bill";
      await (closeFirst ? guest : page).route(closeFirst ? claimsURL : closeURL, async (route) => {
        if (route.request().method() === (closeFirst ? "DELETE" : "POST")) {
          held.resolve();
          await release.promise;
        }
        await route.continue();
      });
      const unclaimResponse = guest.waitForResponse((res) => res.url().includes("/rest/v1/claims?") && res.request().method() === "DELETE");
      const closeResponse = page.waitForResponse(closeURL);
      page.once("dialog", (dialog) => dialog.accept());
      if (closeFirst) {
        await unclaim.click();
        await held.promise;
        await close.click();
        expect((await closeResponse).ok()).toBe(true);
        release.resolve();
        const response = await unclaimResponse;
        expect(response.status()).toBe(400);
        expect(await response.json()).toMatchObject({ message: "bill closed" });
        await expect(guest.getByRole("alert")).toHaveText("La mesa ya está cerrada.");
        await guest.reload();
        await expect(guest.getByRole("heading", { name: "La cuenta quedó cerrada." })).toBeVisible();
        await expect(guestPizza.getByText("Sin dueño")).not.toBeVisible();
      } else {
        await close.click();
        await held.promise;
        await unclaim.click();
        expect((await unclaimResponse).ok()).toBe(true);
        release.resolve();
        const response = await closeResponse;
        expect(response.status()).toBe(400);
        expect(await response.json()).toMatchObject({
          message: ordering === "unclaim sole owner first" ? "unclaimed items" : "claims changed",
        });
        await expect(page.getByRole("alert")).toBeVisible();
        await expect(page.getByRole("heading", { name: "La cuenta quedó cerrada." })).not.toBeVisible();
      }
    } finally {
      release.resolve();
      await guestContext.close();
    }
  });
}

test("cannot close an open bill with no items", async ({ page, request }) => {
  const created = page.waitForResponse("**/rest/v1/rpc/create_bill");
  await createBill(page);
  const response = await created;
  const { id, host_id } = await response.json();
  const { authorization, apikey } = await response.request().allHeaders();
  const headers = { authorization, apikey };
  const receiptURL = new URL("/rest/v1/rpc/replace_receipt", response.url());
  const opened = await request.post(receiptURL.href, {
    headers,
    data: { p_bill_id: id, p_items: [], p_receipt: { status: "open", currency: "CLP", discount_total: 0, total: 0 } },
  });
  expect(opened.ok()).toBe(true);

  const closeURL = new URL("/rest/v1/rpc/close_bill", receiptURL);
  const closed = await request.post(closeURL.href, {
    headers,
    data: { b: id, amounts: { [host_id]: 0 }, claim_snapshot: {} },
  });
  expect(closed.status()).toBe(400);
  expect(await closed.json()).toMatchObject({ message: "unclaimed items" });
});

test("the landing page and empty history are both reachable without any outings", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Ver mis salidas" }).click();
  await expect(page.getByRole("heading", { name: "Mis salidas" })).toBeVisible();
  await expect(page.getByText("Todavía no tienes salidas.")).toBeVisible();
  await page.getByRole("link", { name: "Divider, inicio" }).click();
  await expect(page.getByRole("heading", { name: /La cuenta es de todos/ })).toBeVisible();
});

test("closes with the latest completed surcharge and ignores scores submitted after close", async ({ page, browser, baseURL }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Cena con recargo");
  await fillItem(page, "Pizza", "8000");
  await page.getByRole("button", { name: "Agregar un ítem que falta" }).click();
  await fillItem(page, "Jugo", "2000");
  await page.getByLabel("Total impreso en la boleta").fill("10000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();
  await expect(page.getByRole("heading", { name: "Todos reclaman, la cuenta se arma." })).toBeVisible();
  const mesa = page.url();
  const ranking = `${mesa}/minijuegos`;
  const billId = mesa.split("/").at(-1);

  async function rpcAs(p: Page) {
    const [req] = await Promise.all([
      p.waitForRequest((r) => r.url().includes("/rest/v1/game_scores")),
      p.goto(ranking),
    ]);
    const { authorization, apikey } = await req.allHeaders();
    return async (name: string, data: object) => {
      const url = new URL(`/rest/v1/rpc/${name}`, req.url()).href;
      const res = await p.request.post(url, { data, headers: { authorization, apikey } });
      expect(res.ok()).toBe(true);
      return res.json();
    };
  }

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(`${baseURL}/#/m/${code}`);
    await guest.getByLabel("Tu nombre").fill("Pablo");
    await guest.getByRole("button", { name: "Entrar", exact: true }).click();
    await item(page, "Pizza").getByRole("button", { name: "Reclamar" }).click();
    await item(guest, "Jugo").getByRole("button", { name: "Reclamar" }).click();

    const [hostRpc, guestRpc] = await Promise.all([rpcAs(page), rpcAs(guest)]);
    const round = { p_bill_id: billId, p_game: "reflejos", p_castigo_kind: "recargo", p_castigo_pct: 10 };
    const first = await hostRpc("create_game_round", round);
    await hostRpc("submit_game_score", { p_round_id: first.id, p_score_ms: 200 });
    await guestRpc("submit_game_score", { p_round_id: first.id, p_score_ms: 400 });
    const second = await hostRpc("create_game_round", round);
    await hostRpc("submit_game_score", { p_round_id: second.id, p_score_ms: 400 });

    const payout = guest.getByRole("region", { name: "Resultado del recargo" });
    await guest.reload();
    await expect(payout).toContainText("+$200");
    const before = await payout.innerText();
    await page.goto(mesa);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Cerrar mesa" }).click();
    const paid = page.getByRole("region", { name: "Cada uno pagó" });
    await expect(paid.locator(".debe-row").filter({ hasText: "Tú" })).toContainText("$8.600");
    await expect(paid.locator(".debe-row").filter({ hasText: "Pablo" })).toContainText("$2.400");

    await guest.reload();
    await expect.poll(() => payout.innerText()).toBe(before);
    await guestRpc("submit_game_score", { p_round_id: second.id, p_score_ms: 200 });
    const third = await hostRpc("create_game_round", round);
    await hostRpc("submit_game_score", { p_round_id: third.id, p_score_ms: 400 });
    await guestRpc("submit_game_score", { p_round_id: third.id, p_score_ms: 200 });
    await guest.reload();
    await expect.poll(() => payout.innerText()).toBe(before);
    await page.reload();
    await expect(paid.locator(".debe-row").filter({ hasText: "Tú" })).toContainText("$8.600");
  } finally {
    await guestContext.close();
  }
});

test("outing history shows a load error and can be retried", async ({ page }) => {
  let attempts = 0;
  await page.route("**/rest/v1/bill_members?**", async (route) => {
    if (!new URL(route.request().url()).searchParams.has("user_id")) return route.continue();
    attempts += 1;
    if (attempts === 1) {
      return route.fulfill({ status: 400, json: { message: "No se pudieron consultar las membresías" } });
    }
    await route.fulfill({ json: [{
      is_host: true, amount_due: 8000, joined_at: "2025-01-01T11:00:00Z",
      bill: {
        id: "00000000-0000-0000-0000-000000000001", code: "ABCDEF", merchant: "Cena de prueba",
        status: "closed", total: 8000, currency: "CLP", tip_pct: 0,
        created_at: "2025-01-01T11:00:00Z", closed_at: "2025-01-01T12:00:00Z", members: [{ count: 1 }],
      },
    }] });
  });

  await page.goto("/#/salidas");
  await expect(page.getByRole("heading", { name: "Mis salidas" })).toBeVisible();
  await expect(page.getByText("Todavía no tienes salidas.")).toBeHidden();
  await expect(page.getByRole("alert")).toHaveText("No pudimos cargar tus salidas.");

  await page.getByRole("button", { name: "Reintentar", exact: true }).click();
  await expect(page.getByRole("region", { name: "Anteriores" }).getByRole("link", { name: /Cena de prueba/ })).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
  expect(attempts).toBe(2);
});

test("the landing page is reachable when session initialization fails", async ({ page }) => {
  await page.route("**/auth/v1/signup", (route) =>
    route.fulfill({ status: 400, json: { message: "No se pudo iniciar sesión" } }),
  );
  await page.goto("/#/salidas");
  await expect(page.getByText("No se pudo iniciar sesión")).toBeVisible();
  await page.getByRole("link", { name: "Volver al inicio" }).click();
  await expect(page.getByRole("heading", { name: /La cuenta es de todos/ })).toBeVisible();
});

test("keeps the mobile QR invite available after the last claim until the bill closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await fillItem(page, "Pizza", "8000");
  await page.getByLabel("Total impreso en la boleta").fill("8000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();

  const invite = page.getByRole("button", { name: "Mostrar QR para invitar" });
  await expect(invite).toBeVisible();
  await item(page, "Pizza").getByRole("button", { name: "Reclamar" }).click();
  const close = page.getByRole("button", { name: "Cerrar mesa" });
  await expect(close).toBeEnabled();
  await expect(invite).toBeInViewport();
  await invite.click();
  await expect(page.getByText("Salida lista · en vivo")).toBeVisible();
  await expect(page.getByRole("img", { name: /Código QR para entrar a / })).toBeVisible();
  await expect(page.locator(".qr-code")).toHaveText(code!);
  await expect(page.getByRole("button", { name: "Copiar código" })).toBeVisible();
  await page.getByRole("link", { name: "Volver a la mesa" }).click();
  await expect(invite).toBeVisible();

  const qrName = `Código QR para entrar a la mesa ${code}`;
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(invite).toBeHidden();
  await expect(page.getByRole("img", { name: qrName })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  page.once("dialog", (confirmation) => confirmation.accept());
  await close.click();
  await expect(page.getByText("Mesa cerrada", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(invite).toHaveCount(0);
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(page.getByRole("img", { name: qrName })).toHaveCount(0);
});

test("submits the latest invite code after changing links in the same tab", async ({ page }) => {
  await page.route("**/auth/v1/signup", (route) =>
    route.fulfill({
      json: {
        access_token: "test-access-token",
        refresh_token: "test-refresh-token",
        expires_in: 3600,
        token_type: "bearer",
        user: { id: "11111111-1111-4111-8111-111111111111" },
      },
    }),
  );
  await page.route("**/rest/v1/rpc/join_bill", (route) =>
    route.fulfill({ status: 400, json: { message: "not found" } }),
  );

  await page.goto("/#/m/A1B2C3");
  await expect(page.getByText("Mesa A1B2C3", { exact: true })).toBeVisible();
  await page.getByLabel("Tu nombre").fill("Pablo");

  await page.evaluate(() => { location.hash = "/m/D4E5F6"; });
  await expect(page.getByText("Mesa D4E5F6", { exact: true })).toBeVisible();

  const submission = page.waitForRequest("**/rest/v1/rpc/join_bill");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  expect((await submission).postDataJSON()).toEqual({ bill_code: "D4E5F6", member_name: "Pablo" });
});

test("aligns split and claim actions beside long item titles on mobile", async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  const sharedName = "GitHub Copilot Business";
  const guestName = "Midjourney Standard";
  await fillItem(page, sharedName, "8000");
  await page.getByRole("button", { name: "Agregar un ítem que falta" }).click();
  await fillItem(page, guestName, "2000");
  await page.getByLabel("Total impreso en la boleta").fill("10000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();
  expect(code).toMatch(/^[A-F0-9]{6}$/);

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(`${baseURL}/#/m/${code}`);
    await guest.getByLabel("Tu nombre").fill("Pablo");
    await guest.getByRole("button", { name: "Entrar", exact: true }).click();
    await item(guest, guestName).getByRole("button", { name: "Reclamar" }).click();
    await expect(page.getByText("Pablo", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ir a la cuenta" }).click();

    const shared = item(page, sharedName);
    await shared.getByRole("button", { name: `Dividir ${sharedName}` }).click();
    const editor = shared.getByRole("group", { name: `¿Quiénes comparten ${sharedName}?` });
    await editor.getByRole("button", { name: "Seleccionar a todos" }).click();
    await editor.getByRole("button", { name: "Guardar división" }).click();

    const variants = [
      [shared, sharedName, [`Soltar ${sharedName}`, `Editar división de ${sharedName}`]],
      [item(page, guestName), guestName, [`Sumarme a ${guestName}, que tiene Pablo`, `Dividir ${guestName}`]],
    ] as const;
    for (const [row, title, labels] of variants) {
      const actions = labels.map((name) => row.getByRole("button", { name, exact: true }));
      for (const action of actions) await expect(action).toBeVisible();
      const titleBox = (await row.getByText(title, { exact: true }).boundingBox())!;
      const boxes = await Promise.all(actions.map((action) => action.boundingBox()));
      for (const box of boxes) {
        expect(box!.x).toBeGreaterThan(titleBox.x + titleBox.width);
        expect(box!.y).toBeCloseTo(titleBox.y, 0);
      }
    }
  } finally {
    await guestContext.close();
  }
});

test("only the host previews and edits a three-person split and other members update live", async ({ page, browser, baseURL, request }) => {
  await createBill(page);
  await page.getByRole("link", { name: /Anotar a mano/ }).click();
  await page.getByLabel("Nombre de la salida").fill("Pizza entre amigos");
  await fillItem(page, "Pizza", "8000");
  await page.getByLabel("Total impreso en la boleta").fill("8000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();
  expect(code).toMatch(/^[A-F0-9]{6}$/);

  const guestContexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const [{ guest: pablo, items: pabloItems }] = await Promise.all(guestContexts.map(async (context, i) => {
      const guest = await context.newPage();
      await guest.goto(`${baseURL}/#/m/${code}`);
      await guest.getByLabel("Tu nombre").fill(i === 0 ? "Pablo" : "Sofi");
      const items = guest.waitForResponse((res) => res.url().includes("/rest/v1/items?") && res.ok());
      await guest.getByRole("button", { name: "Entrar", exact: true }).click();
      return { guest, items: await items };
    }));
    await expect(page.getByText("Sofi", { exact: true })).toBeVisible();
    await expect(page.getByText("Pablo", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ir a la cuenta" }).click();

    const hostPizza = item(page, "Pizza");
    const guestPizza = item(pablo, "Pizza");
    const parts = hostPizza.getByRole("list", { name: "Partes de Pizza" });
    await expect(guestPizza.getByText("Sin dueño")).toBeVisible();
    await expect(guestPizza.getByRole("button", { name: "Dividir Pizza" })).toHaveCount(0);
    const [pizza] = await pabloItems.json();
    const { authorization, apikey } = await pabloItems.request().allHeaders();
    const headers = { authorization, apikey };
    const claimsURL = new URL("/rest/v1/claims", pabloItems.url());
    const weightedClaim = await request.post(claimsURL.href, {
      headers,
      data: { item_id: pizza.id, bill_id: pizza.bill_id, shares: 2 },
    });
    expect(weightedClaim.status()).toBe(403);

    await hostPizza.getByRole("button", { name: "Dividir Pizza" }).click();
    const editor = hostPizza.getByRole("group", { name: "¿Quiénes comparten Pizza?" });
    await expect(editor.getByRole("checkbox", { name: /Tú/ })).toBeChecked();
    await editor.getByRole("button", { name: "Seleccionar a todos" }).click();
    await expect(editor.getByText(/2\.667/)).toHaveCount(2);
    await expect(editor.getByText(/2\.666/)).toHaveCount(1);
    await expect(guestPizza.getByText("Sin dueño")).toBeVisible();
    const hostSplit = page.waitForResponse((res) => res.url().endsWith("/rest/v1/rpc/split_item"));
    await editor.getByRole("button", { name: "Guardar división" }).click();
    await expect(guestPizza.getByText("Entre 3 personas")).toBeVisible();
    const hostShares = hostPizza.getByRole("button", { name: "Entre 3 personas" });
    const guestShares = guestPizza.getByRole("button", { name: "Entre 3 personas" });
    const guestParts = guestPizza.getByRole("list", { name: "Partes de Pizza" });
    await expect(guestShares).toHaveAttribute("aria-expanded", "false");
    await expect(guestParts).toBeHidden();
    await guestShares.click();
    await expect(guestShares).toHaveAttribute("aria-expanded", "true");
    await expect(guestParts.getByRole("listitem")).toHaveCount(3);
    await expect(guestParts).toContainText("Cata");
    await expect(guestParts).toContainText("Sofi");
    await expect(guestParts).toContainText("Tú");
    await guestShares.click();
    await expect(guestShares).toHaveAttribute("aria-expanded", "false");
    await expect(guestParts).toBeHidden();
    await expect(parts).toBeHidden();
    await hostShares.click();
    await expect(parts.getByRole("listitem")).toHaveCount(3);
    await expect(parts.getByText(/2\.667/)).toHaveCount(2);
    await expect(parts.getByText(/2\.666/)).toHaveCount(1);
    await expect(guestPizza.getByRole("button", { name: "Editar división de Pizza" })).toHaveCount(0);

    const { users } = (await hostSplit).request().postDataJSON();
    const denied = await request.post(new URL("/rest/v1/rpc/split_item", pabloItems.url()).href, {
      headers,
      data: { it: pizza.id, users: users.slice(0, 1) },
    });
    expect(denied.status()).toBe(400);
    expect(await denied.json()).toMatchObject({ message: "not host" });
    claimsURL.searchParams.set("item_id", `eq.${pizza.id}`);
    const reweighted = await request.patch(claimsURL.href, {
      headers: { ...headers, prefer: "return=representation" },
      data: { shares: 2 },
    });
    expect(reweighted.ok()).toBeTruthy();
    expect(await reweighted.json()).toEqual([]);

    await hostPizza.getByRole("button", { name: "Editar división de Pizza" }).click();
    await editor.getByRole("checkbox", { name: /Sofi/ }).uncheck();
    await editor.getByRole("button", { name: "Cancelar" }).click();
    await expect(parts.getByRole("listitem")).toHaveCount(3);
    await hostPizza.getByRole("button", { name: "Editar división de Pizza" }).click();
    await expect(editor.getByRole("checkbox", { name: /Sofi/ })).toBeChecked();
    await editor.getByRole("checkbox", { name: /Sofi/ }).uncheck();
    await editor.getByRole("button", { name: "Guardar división" }).click();
    await expect(guestPizza.getByText("Entre 2 personas")).toBeVisible();
    await expect(parts.getByText(/4\.000/)).toHaveCount(2);

    await guestPizza.getByRole("button", { name: "Soltar Pizza" }).click();
    await expect(parts.getByRole("listitem")).toHaveCount(1);
    await expect(parts).toContainText(/8\.000/);
    await expect(hostPizza.getByRole("button", { name: /Entre .* personas/ })).toHaveCount(0);
    await guestPizza.getByRole("button", { name: "Sumarme a Pizza, que tiene Cata" }).click();
    await expect(parts.getByText(/4\.000/)).toHaveCount(2);
  } finally {
    await Promise.all(guestContexts.map((context) => context.close()));
  }
});

test("uploads a receipt and reviews the mocked transcription", async ({ page, request }) => {
  await createBill(page);
  await page.route("**/functions/v1/parse-receipt", async (route) => {
    const req = route.request();
    const { bill_id } = req.postDataJSON();
    const { authorization, apikey } = req.headers();
    const rpcURL = new URL("/rest/v1/rpc/replace_receipt", req.url()).href;
    const rows = [{ kind: "item", name: "Empanada", qty: 1, unit_price: 4500, line_total: 4500, position: 0 }];
    const receipt = { status: "review", merchant: "Mercado", currency: "CLP", subtotal: 4500, discount_total: 0, total: 4500, parse_ok: true };
    const response = await request.post(rpcURL, {
      headers: { authorization, apikey },
      data: { p_bill_id: bill_id, p_items: rows, p_receipt: receipt },
    });
    expect(response.ok()).toBeTruthy();
    const invalid = await request.post(rpcURL, {
      headers: { authorization, apikey },
      data: {
        p_bill_id: bill_id,
        p_items: [{ ...rows[0], name: "No guardado" }],
        p_receipt: { ...receipt, merchant: "No guardado", discount_total: null },
      },
    });
    expect(invalid.ok()).toBeFalsy();
    await route.fulfill({ json: { ok: true } });
  });
  const uploaded = page.waitForResponse((res) => res.request().method() === "POST" && res.url().includes("/storage/v1/object/receipts/"), { timeout: 10_000 });
  await page.locator('input[type="file"]').setInputFiles(picture);
  expect((await uploaded).ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: "¿Cómo la dividen?" })).toBeVisible();
  await expect(page.getByText("$4.500")).toBeVisible();
  await page.getByRole("button", { name: /^Por ítem/ }).click();
  await expect(page.getByRole("heading", { name: "Revisa la boleta" })).toBeVisible();
  await expect(page.getByLabel("Nombre de la salida")).toHaveValue("Mercado");
  await expect(page.getByRole("button", { name: "Editar Empanada" })).toBeVisible();
  await expect(page.getByText("Cuadra con la boleta")).toBeVisible();
});

test("shows OCR failure and lets the host switch to manual entry", async ({ page }) => {
  await createBill(page);
  await page.route("**/functions/v1/parse-receipt", (route) =>
    route.fulfill({ status: 500, json: { error: "El lector no está disponible" } }));
  await page.locator('input[type="file"]').setInputFiles(picture);
  await expect(page.getByRole("alert")).toContainText("El lector no está disponible");
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await expect(page.getByRole("heading", { name: "Anota los gastos" })).toBeVisible();
});

test("creates games, plays multiplayer rounds and persists leaderboards", async ({ page, browser, baseURL }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Noche de juegos");
  await fillItem(page, "Pizza", "8000");
  await page.getByRole("button", { name: "Agregar un ítem que falta" }).click();
  await fillItem(page, "Jugo", "2000");
  await page.getByLabel("Total impreso en la boleta").fill("10000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();

  const code = await page.locator(".qr-code").textContent();
  expect(code).toMatch(/^[A-F0-9]{6}$/);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Compartir link" }).click();
  await expect(page.getByRole("status")).toHaveText("Link copiado");
  const inviteLink = await page.evaluate(() => navigator.clipboard.readText());

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(`${baseURL}/#/m/${code}`);
    await guest.getByLabel("Tu nombre").fill("Pablo");
    await guest.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText("Pablo", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Ir a la cuenta" }).click();

    await guest.getByRole("button", { name: "Minijuegos", exact: true }).click();
    await expect(guest.getByRole("heading", { name: "Ranking" })).toBeVisible();
    await expect(guest.getByText("Todavía no han jugado ninguna ronda en esta mesa.")).toBeVisible();
    await expect(guest.getByRole("button", { name: /Iniciar juego|Ir a minijuegos/ })).toHaveCount(0);
    await guest.getByRole("button", { name: "Volver a la cuenta" }).click();

    await item(page, "Pizza").getByRole("button", { name: "Reclamar" }).click();
    await item(guest, "Jugo").getByRole("button", { name: "Reclamar" }).click();

    await page.getByRole("button", { name: "¿Una ronda?" }).click();
    await expect(page.getByRole("heading", { name: "¿Una ronda?" })).toBeVisible();

    // Ronda 1: Pulso con recargo 10%
    await page.getByText("Pulso", { exact: true }).click();
    await page.getByText("Recargo", { exact: true }).click();
    await page.getByRole("button", { name: "Iniciar juego" }).click();

    // Ambos jugadores entran al juego (Pablo automáticamente por Realtime).
    await expect(page.locator(".game")).toBeVisible();
    await expect(guest.locator(".game")).toBeVisible({ timeout: 10_000 });

    // Cata juega Pulso (para más tarde -> menor error) y Pablo para apenas arranca (mayor error).
    await page.locator(".game").click();
    await guest.locator(".game").click();
    await expect(page.locator(".game.go")).toBeVisible({ timeout: 5_000 });
    await expect(guest.locator(".game.go")).toBeVisible({ timeout: 5_000 });

    await guest.locator(".game.go").click();
    await page.waitForTimeout(450);
    await page.locator(".game.go").click();

    await expect(page.getByRole("button", { name: "Ver ranking" })).toBeVisible();
    await expect(guest.getByRole("button", { name: "Ver ranking" })).toBeVisible();
    await page.getByRole("button", { name: "Ver ranking" }).click();
    await guest.getByRole("button", { name: "Ver ranking" }).click();

    for (const p of [page, guest]) {
      await expect(p.getByRole("heading", { name: "Ranking" })).toBeVisible();
      await expect(p.getByText("Último", { exact: true })).toBeVisible({ timeout: 10_000 });
      await expect(p.getByText(/Castigo · Recargo 10%/)).toBeVisible();
    }

    // Recargar confirma que la ronda y los puntajes persisten en la base de datos.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Ranking" })).toBeVisible();
    await expect(page.getByText("Pablo", { exact: true })).toBeVisible();
    await expect(page.getByText("Último", { exact: true })).toBeVisible();

    // Ronda 2: Latido de mesa (cooperativo) + Tabla general acumulada.
    await page.getByRole("button", { name: "Elegir juego" }).click();
    await page.getByText("Latido de mesa", { exact: true }).click();
    await page.getByRole("button", { name: "Iniciar juego" }).click();

    await expect(page.locator(".game")).toBeVisible();
    await expect(guest.locator(".game")).toBeVisible({ timeout: 10_000 });

    await page.locator(".game").click();
    await guest.locator(".game").click();
    await expect(page.locator(".game.go")).toBeVisible({ timeout: 5_000 });
    await expect(guest.locator(".game.go")).toBeVisible({ timeout: 5_000 });

    for (let i = 0; i < 8; i++) {
      await page.locator(".game.go").click();
      await guest.locator(".game.go").click();
      await page.waitForTimeout(100);
    }

    await expect(page.getByRole("button", { name: "Ver resultado de la mesa" })).toBeVisible({ timeout: 10_000 });
    await expect(guest.getByRole("button", { name: "Ver resultado de la mesa" })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Ver resultado de la mesa" }).click();

    await expect(page.getByText(/Sincronía de la mesa/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("tab", { name: "Tabla general (2)" }).click();
    const tableList = page.getByRole("list", { name: "Tabla general de la mesa" });
    await expect(tableList).toContainText("Tú");
    await expect(tableList).toContainText("Pablo");
    await expect(tableList).toContainText("2 rondas");
    await expect(page.getByText("Historial de rondas")).toBeVisible();

    await guest.getByRole("button", { name: "Ver resultado de la mesa" }).click();
    await guest.getByRole("button", { name: "Ver la cuenta final" }).click();
    await guest.getByRole("button", { name: "Minijuegos", exact: true }).click();
    const guestPayout = guest.getByRole("region", { name: "Resultado del recargo" });
    await expect(guestPayout).toContainText("Ronda 1 · Pulso");
    await expect(guestPayout).toContainText("Pablo (tú)");
    await expect(guestPayout).toContainText("+$200");
    await guest.getByRole("tab", { name: "Tabla general (2)" }).click();
    await expect(guestPayout).toContainText("+$200");
    const guestTableList = guest.getByRole("list", { name: "Tabla general de la mesa" });
    await expect(guestTableList).toContainText("Cata");
    await expect(guestTableList).toContainText("Tú");
    await expect(guestTableList).toContainText("2 rondas");
    await guest.getByRole("button", { name: /Ronda 1 · Pulso/ }).click();
    const lastPlace = guest.getByRole("listitem").filter({ hasText: "Último" });
    await expect(lastPlace).toContainText("Tú");
    await expect(guest.getByRole("button", { name: /Iniciar juego|Elegir juego|Otra ronda/ })).toHaveCount(0);

    // La vista de resultados se actualiza sin llevar al invitado a jugar.
    await page.getByRole("button", { name: "Otra ronda" }).click();
    await expect(guest.getByRole("tab", { name: "Tabla general (3)" })).toBeVisible();
    await guest.getByRole("tab", { name: "Tabla general (3)" }).click();
    await guest.getByRole("button", { name: /Ronda 3 · Latido de mesa/ }).click();
    await expect(guest.getByRole("tab", { name: "Ronda 3" })).toBeVisible();
    await expect(guest.getByRole("button", { name: /^Jugar/ })).toHaveCount(0);

    const lateGuestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const lateGuest = await lateGuestContext.newPage();
      await lateGuest.goto(inviteLink);
      await lateGuest.getByLabel("Tu nombre").fill("Vale");
      await Promise.all([
        lateGuest.waitForResponse((res) => res.url().includes("/rest/v1/game_scores") && res.request().method() === "GET"),
        lateGuest.getByRole("button", { name: "Entrar", exact: true }).click(),
      ]);
      const minigames = lateGuest.getByRole("button", { name: "Minijuegos", exact: true });
      await expect(minigames).toBeInViewport();
      await minigames.click();
      const lateGuestPayout = lateGuest.getByRole("region", { name: "Resultado del recargo" });
      await expect(lateGuestPayout).toContainText("Ronda 1 · Pulso");
      await expect(lateGuestPayout).toContainText("Pablo");
      await expect(lateGuestPayout).toContainText("+$200");
      await lateGuest.getByRole("tab", { name: "Tabla general (3)" }).click();
      await lateGuest.getByRole("button", { name: /Ronda 1 · Pulso/ }).click();
      await expect(lateGuest.getByRole("listitem").filter({ hasText: "Último" })).toContainText("Pablo");
    } finally {
      await lateGuestContext.close();
    }
  } finally {
    await guestContext.close();
  }
});

async function joinAs(page: Page, baseURL: string | undefined, code: string | null, name: string) {
  await page.goto(`${baseURL}/#/m/${code}`);
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

function yourPart(page: Page) {
  return page.getByRole("region", { name: "Tu parte", exact: true, includeHidden: true });
}

test("an equal split needs only the total, follows new members and can be closed without claims", async ({ page, browser, baseURL }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
  await expect(page.getByRole("heading", { name: "Partes iguales" })).toBeVisible();
  const save = page.getByRole("button", { name: "Todo bien, crear la salida" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Nombre de la salida").fill("Asado");
  await page.getByLabel("Total de la boleta").fill("30000");
  await save.click();
  const code = await page.locator(".qr-code").textContent();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();
  await expect(yourPart(page)).toContainText("$30.000");

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await joinAs(guest, baseURL, code, "Pablo");
    await expect(yourPart(guest)).toContainText("$15.000");
    await expect(yourPart(page)).toContainText("$15.000");
    await expect(page.getByRole("button", { name: "¿Una ronda?" })).toBeVisible();
    await expect(guest.getByRole("button", { name: "Reclamar" })).toHaveCount(0);

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Cerrar mesa" }).click();
    await expect(page.getByRole("heading", { name: "La cuenta quedó cerrada." })).toBeVisible();
    await page.getByRole("link", { name: "Ver mis salidas" }).click();
    await expect(page.getByText("Pagaste $16.500")).toBeVisible();
  } finally {
    await guestContext.close();
  }
});

test("one table adds up several receipts into a single amount per person", async ({ page, browser, baseURL }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Pizzería");
  await fillItem(page, "Pizza", "10000");
  await page.getByLabel("Total impreso en la boleta").fill("10000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await joinAs(guest, baseURL, code, "Pablo");
    await item(guest, "Pizza").getByRole("button", { name: "Reclamar" }).click();
    await expect(yourPart(guest)).toContainText("$10.000");

    await page.getByRole("button", { name: "Agregar otra boleta" }).click();
    await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
    await page.getByLabel("Nombre de la boleta").fill("Bebidas");
    await page.getByLabel("Total de la boleta").fill("6000");
    await page.getByRole("button", { name: "Agregar a la salida" }).click();

    await expect(page.getByRole("region", { name: "Bebidas" })).toBeVisible();
    await expect(page.getByText(`Mesa ${code}`)).toBeVisible();
    await expect(yourPart(guest)).toContainText("$13.000");
    await expect(yourPart(page)).toContainText("$3.000");
    await expect(guest.getByRole("button", { name: "Agregar otra boleta" })).toHaveCount(0);
    await expect(guest.getByText("Todos le transfieren a Cata.").filter({ visible: true })).toBeVisible();

    // Editar una boleta no toca la otra ni sus reclamos.
    await page.getByRole("link", { name: "Ver boleta Bebidas" }).click();
    await page.getByRole("link", { name: "Editar boleta Bebidas" }).click();
    await page.getByLabel("Total de la boleta").fill("8000");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(yourPart(guest)).toContainText("$14.000");

    await page.getByRole("link", { name: "Ver boleta Bebidas" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Quitar boleta Bebidas" }).click();
    await expect(page.getByRole("region", { name: "Bebidas" })).toHaveCount(0);
    await expect(yourPart(guest)).toContainText("$10.000");

    await page.getByRole("button", { name: "Agregar otra boleta" }).click();
    await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
    await page.getByLabel("Nombre de la boleta").fill("Helados");
    await page.getByLabel("Total de la boleta").fill("4000");
    await page.getByRole("button", { name: "Agregar a la salida" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Cerrar mesa" }).click();
    await expect(guest.getByRole("heading", { name: "La cuenta quedó cerrada." })).toBeVisible();
    await guest.goto(`${baseURL}/#/salidas`);
    await expect(guest.getByText("Pagaste $13.200")).toBeVisible();
    await expect(guest.getByText("Pizzería")).toBeVisible();
  } finally {
    await guestContext.close();
  }
});

test("each receipt shows who paid it and the table settles between several payers", async ({ page, browser, baseURL, request }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Anotar a mano" }).click();
  await page.getByLabel("Nombre de la salida").fill("Pizzería");
  await fillItem(page, "Pizza", "10000");
  await page.getByLabel("Total impreso en la boleta").fill("10000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    const joined = guest.waitForRequest("**/rest/v1/rpc/join_bill");
    await joinAs(guest, baseURL, code, "Pablo");
    await expect(guest.getByRole("region", { name: "Pizzería" })).toContainText("Pagó Cata");

    await page.getByRole("button", { name: "Agregar otra boleta" }).click();
    await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
    await page.getByLabel("Nombre de la boleta").fill("Bebidas");
    await page.getByLabel("Total de la boleta").fill("6000");
    await page.getByRole("button", { name: "Agregar a la salida" }).click();

    // La mesa lista las boletas; los ítems están dentro de cada una.
    await expect(page.getByRole("region", { name: "Pizzería" })).toContainText("1 sin dueño");
    await expect(item(page, "Pizza")).toHaveCount(0);
    const payer = page.getByRole("combobox", { name: "Quién pagó Bebidas" });
    const saved = page.waitForRequest("**/rest/v1/rpc/set_receipt_payer");
    await payer.selectOption({ label: "Pablo" });
    await expect(guest.getByRole("region", { name: "Bebidas" })).toContainText("Pagó Tú");
    await expect(guest.getByRole("region", { name: "Pizzería" })).toContainText("Pagó Cata");
    await expect(guest.getByRole("combobox")).toHaveCount(0);
    await expect(page.getByText("Cuando todo tenga dueño verás quién le transfiere a quién.").filter({ visible: true })).toBeVisible();

    // Solo el anfitrión elige quién pagó, y solo entre los miembros.
    const setPayer = await saved;
    const { p_receipt_id } = setPayer.postDataJSON();
    const outsider = { p_receipt_id, p_user_id: crypto.randomUUID() };
    for (const [req, message] of [[await joined, "not host"], [setPayer, "not member"]] as const) {
      const { authorization, apikey } = await req.allHeaders();
      const res = await request.post(setPayer.url(), { headers: { authorization, apikey }, data: outsider });
      expect(await res.json()).toMatchObject({ message });
    }

    await guest.getByRole("link", { name: "Ver boleta Pizzería" }).click();
    await item(guest, "Pizza").getByRole("button", { name: "Reclamar" }).click();
    await expect(yourPart(guest)).toContainText("$13.000");
    await guest.getByRole("link", { name: "Todas las boletas" }).click();
    await expect(guest.getByRole("region", { name: "Bebidas" })).toBeVisible();

    // Pablo consumió 13.000 y pagó 6.000; con propina de 10% le debe 7.700 a Cata.
    await expect(page.getByRole("group", { name: "Transferencias" })).toContainText("Pablo te transfiere$7.700");
    await expect(guest.getByRole("group", { name: "Transferencias" })).toContainText("Le transfieres a Cata$7.700");

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Cerrar mesa" }).click();
    await expect(guest.getByRole("heading", { name: "La cuenta quedó cerrada." })).toBeVisible();
    await expect(guest.getByRole("group", { name: "Transferencias" })).toContainText("Le transfieres a Cata$7.700");
    await expect(page.getByRole("region", { name: "Bebidas" })).toContainText("Pagó Pablo");
    await expect(page.getByRole("combobox")).toHaveCount(0);
  } finally {
    await guestContext.close();
  }
});

test("an unfinished extra receipt stays out of the total and blocks closing until it is removed", async ({ page }) => {
  await createBill(page);
  await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
  await page.getByLabel("Total de la boleta").fill("5000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();
  await page.getByRole("button", { name: "Agregar otra boleta" }).click();
  await page.getByRole("button", { name: /Probar sin boleta/ }).click();
  await expect(page.getByRole("heading", { name: "¿Cómo la dividen?" })).toBeVisible();
  await page.evaluate(() => { location.hash = location.hash.replace(/\/division.*/, ""); });

  const pending = page.getByRole("region", { name: /sin terminar/ });
  await expect(pending).toBeVisible();
  await expect(yourPart(page)).toContainText("$5.000");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cerrar mesa" }).click();
  await expect(page.getByText("Hay una boleta sin terminar. Termínala o quítala antes de cerrar.")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await pending.getByRole("button", { name: /Quitar boleta/ }).click();
  await expect(pending).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cerrar mesa" }).click();
  await expect(page.getByRole("heading", { name: "La cuenta quedó cerrada." })).toBeVisible();
});

test("after a scan, an equal split goes straight to the QR, or to the table for an extra receipt", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createBill(page);
  await page.getByRole("button", { name: /Probar sin boleta/ }).click();
  await expect(page.getByRole("heading", { name: "¿Cómo la dividen?" })).toBeVisible();
  await expect(page.getByText("$378.000")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("split-choice.png") });
  await page.getByRole("button", { name: /^Partes iguales/ }).click();
  await expect(page.getByRole("img", { name: "Código QR para entrar a Suscripciones de IA" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("split-choice-qr.png") });

  // Se puede volver y cambiar a por ítem sin perder lo leído.
  await page.getByRole("link", { name: "Volver a revisar la boleta" }).click();
  await expect(page.getByLabel("Total de la boleta")).toHaveValue("378000");
  await page.getByRole("link", { name: "Volver a elegir cómo dividir" }).click();
  await page.getByRole("button", { name: /^Por ítem/ }).click();
  await expect(page.getByRole("button", { name: "Editar Claude Max" })).toBeVisible();
  await expect(page.getByText("Cuadra con la boleta")).toBeVisible();
  await expect(page.getByRole("group", { name: "Cómo se divide" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("split-choice-items.png") });
  await page.getByRole("link", { name: "Volver a elegir cómo dividir" }).click();
  await page.getByRole("button", { name: /^Partes iguales/ }).click();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();
  await expect(yourPart(page)).toContainText("$378.000");

  await page.getByRole("button", { name: "Agregar otra boleta" }).click();
  await page.getByRole("button", { name: /Probar sin boleta/ }).click();
  await expect(page.getByText("Otra boleta", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Partes iguales/ }).click();
  await expect(yourPart(page)).toContainText("$756.000");
  await page.screenshot({ path: testInfo.outputPath("split-choice-extra.png") });
});

test("a scan without a readable total asks for it before splitting equally", async ({ page }) => {
  await createBill(page);
  await page.route("**/rest/v1/rpc/replace_receipt", async (route) => {
    const body = route.request().postDataJSON();
    if (body.p_receipt.status === "review") Object.assign(body.p_receipt, { total: null, parse_ok: false });
    await route.continue({ postData: JSON.stringify(body) });
  });
  await page.getByRole("button", { name: /Probar sin boleta/ }).click();
  await expect(page.getByText("No pudimos leer el total.")).toBeVisible();
  await page.getByRole("button", { name: /^Partes iguales/ }).click();
  await page.getByLabel("Total de la boleta").fill("9000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();
  await expect(yourPart(page)).toContainText("$9.000");
});

test("only the host can write receipts", async ({ page, browser, baseURL, request }) => {
  const created = page.waitForResponse("**/rest/v1/rpc/create_bill");
  await createBill(page);
  const { id } = await (await created).json();
  await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
  await page.getByLabel("Total de la boleta").fill("5000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  const code = await page.locator(".qr-code").textContent();

  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    const joined = guest.waitForRequest("**/rest/v1/rpc/join_bill");
    await joinAs(guest, baseURL, code, "Pablo");
    const { authorization, apikey } = await (await joined).allHeaders();
    const headers = { authorization, apikey };
    const rest = (await joined).url().replace("/rpc/join_bill", "");
    const [receipt] = await (await request.get(`${rest}/receipts?bill_id=eq.${id}`, { headers })).json();
    expect(receipt.total).toBe(5000);

    for (const [rpc, data] of [
      ["replace_receipt", { p_bill_id: id, p_items: [], p_receipt: { status: "open", discount_total: 0, total: 1 } }],
      ["delete_receipt", { p_receipt_id: receipt.id }],
    ] as const) {
      const res = await request.post(`${rest}/rpc/${rpc}`, { headers, data });
      expect(await res.json()).toMatchObject({ message: "not host" });
    }
    const patched = await request.patch(`${rest}/receipts?id=eq.${receipt.id}`, { headers, data: { total: 1 } });
    expect(patched.ok()).toBe(false);
  } finally {
    await guestContext.close();
  }
});

test("the outings loader spins the logo and then opens to both sides", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Ver mis salidas" })).toBeVisible();
  const release = Promise.withResolvers<void>();
  await page.route("**/rest/v1/bill_members?*", async (route) => {
    await release.promise;
    await route.continue();
  });
  await page.getByRole("link", { name: "Ver mis salidas" }).click();
  const loader = page.locator(".logo-loader");
  await expect(loader).toHaveClass(/spin/);
  await expect(page.getByRole("status")).toHaveText("Cargando tus salidas…");
  release.resolve();
  await expect(loader).toHaveClass(/open/);
  await expect(loader).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Mis salidas" })).toBeVisible();
});

test("moving between the screens of a table never shows a loading state", async ({ page }) => {
  await createBill(page);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { loaders: string[] }).loaders = seen;
    new MutationObserver(() => {
      const loader = document.querySelector(".logo-loader");
      if (loader) seen.push(`${location.hash} ${loader.textContent}`);
    }).observe(document.body, { childList: true, subtree: true });
  });
  // Con la red lenta, una pantalla que espera sus datos se notaría.
  await page.route("**/rest/v1/**", async (route) => {
    await new Promise((done) => setTimeout(done, 300));
    await route.continue();
  });
  await page.waitForTimeout(1000);

  await page.getByRole("link", { name: "Partes iguales, solo con el total" }).click();
  await page.getByLabel("Total de la boleta").fill("9000");
  await page.getByRole("button", { name: "Todo bien, crear la salida" }).click();
  await page.getByRole("button", { name: "Ir a la cuenta" }).click();
  await page.getByRole("link", { name: /Editar boleta/ }).click();
  await expect(page.getByLabel("Total de la boleta")).toHaveValue("9000");
  await page.getByLabel("Total de la boleta").fill("12000");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(yourPart(page)).toContainText("$12.000");
  await page.getByRole("button", { name: "¿Una ronda?" }).click();
  await expect(page.getByRole("button", { name: "Iniciar juego" })).toBeVisible();
  await page.evaluate(() => { location.hash = location.hash.replace("ronda", "ranking"); });
  await expect(page.getByRole("heading", { name: "Ranking" })).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(yourPart(page)).toContainText("$12.000");
  expect(await page.evaluate(() => (window as unknown as { loaders: string[] }).loaders)).toEqual([]);
});

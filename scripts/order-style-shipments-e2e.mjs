// Read-only, controlled APIs for style-to-shipment navigation and preview.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const page = await browser.newPage({ viewport: { width: 1372, height: 1100 } });
page.setDefaultTimeout(10000);
const errors = [],
  requests = [],
  writes = [];
page.on("pageerror", (error) => errors.push(error.message));
const keys = [
  "JCD-195-18-12",
  "JCD-369-1-08",
  "JCD-422-3-02",
  "JCD-422-1-06",
  "JCD-252-7-01",
  "JCD-195-19-02",
];
const styles = keys.map((key, index) => ({
  key,
  developmentNo: key,
  upperMaterials: index === 0 ? ["羊皮", "绒面羊皮"] : [],
  liningMaterials: index === 0 ? ["猪皮里\n羊皮垫脚"] : [],
  outsoles: index === 0 ? ["橡胶底"] : [],
  quantity: index === 2 ? 32 : 16,
  shippedQuantity: index < 2 ? 0 : 16,
  unshippedQuantity: index < 3 ? 16 : 0,
  orderCount: 1,
  sizeColumns: [],
  orders: Array.from({ length: index === 2 ? 2 : 1 }, (_, part) => ({
    key: `DETAIL:${index * 10 + part + 1}`,
    detailId: index * 10 + part + 1,
    order: { id: 1, orderNo: "E2680", customerId: 1 },
    developmentNo: key,
    partNo: 1,
    lineNo: index + 1,
    quantity: 16,
    shipmentStatus: index < 2 || part ? "UNSHIPPED" : "SHIPPED",
    hasSizeQuantities: false,
    sizeQuantities: {},
  })),
}));
const head = (id) => ({
  id,
  taskNo: `SH20261128-${id}`,
  printNo: `SH20261128-${id}`,
  recipientName: "达为鞋业",
  shippingDate: "2026-11-28",
  invoiceNos: "E2680, E2681",
  itemCount: 2,
  totalCartonCount: 4,
  totalPairs: 40,
  items: [],
});
const full = (id) => ({
  ...head(id),
  items: [keys[2], "OTHER-STYLE"].map((developmentNo, index) => ({
    sourceDetailId: index + 21,
    orderId: index + 1,
    orderNo: `E268${index}`,
    developmentNo,
    totalPairs: index ? 24 : 16,
    cartonCount: 2,
    packingItems: [
      {
        sourceDetailId: index + 121,
        orderId: index + 1,
        orderNo: `E268${index}`,
        developmentNo,
        totalPairs: index ? 24 : 16,
        pairCount: index ? 12 : 8,
        cartonCount: 2,
        cartonStart: `3345${index * 2}`,
        cartonEnd: `3345${index * 2 + 1}`,
        sizeQuantities: { 8: index ? 6 : 4, 9: index ? 6 : 4 },
      },
    ],
  })),
});
let failing = false,
  slow = false,
  release,
  started;
const gate = new Promise((resolve) => {
  release = resolve;
});
const start = new Promise((resolve) => {
  started = resolve;
});
await page.route("**/api/**", async (route) => {
  const url = new URL(route.request().url()),
    path = url.pathname;
  if (!path.startsWith("/api/")) return route.continue();
  if (route.request().method() !== "GET") writes.push(path);
  const ok = (data) => route.fulfill({ json: { success: true, data } });
  if (path === "/api/customer-configs") return ok([{ id: 1, code: "DAWEI", name: "达为" }]);
  if (path === "/api/orders/development-options") return ok([]);
  if (path === "/api/orders/styles") return ok({ records: styles, total: 26, page: 2, size: 20 });
  if (path === "/api/orders/styles/detail")
    return ok(styles.find((row) => row.key === url.searchParams.get("key")));
  if (path === "/api/orders/styles/shipping-notes") {
    const key = url.searchParams.get("key"),
      p = Number(url.searchParams.get("page"));
    requests.push({
      key,
      p,
      orderNo: url.searchParams.get("orderNo"),
      customerId: url.searchParams.get("customerId"),
    });
    assert.equal(url.searchParams.get("orderNo"), "E2680");
    assert.equal(url.searchParams.get("customerId"), "1");
    assert.equal(url.searchParams.get("size"), "20");
    const shouldFail = failing;
    if (slow && key === keys[2]) {
      started();
      await gate;
    }
    try {
      if (shouldFail) {
        return await route.fulfill({
          status: 500,
          json: { success: false, message: "出货单暂时不可用" },
        });
      }
      if (key === keys[5]) return ok({ records: [], total: 0, page: p, size: 20 });
      const rows = key === keys[2] ? [head(501), head(502)] : Array.from({ length: 21 }, (_, i) => head(601 + i));
      return await ok({ records: rows.slice((p - 1) * 20, p * 20), total: rows.length, page: p, size: 20 });
    } catch {
      /* Closing a drawer aborts its request. */
    }
    return;
  }
  if (path === "/api/shipping-note-tasks")
    return ok({ records: [head(501)], total: 1, page: 1, size: 20 });
  if (path === "/api/shipping-note-tasks/501") return ok(full(501));
  if (path === "/api/shipping-note-tasks/502")
    return ok({ ...head(502), items: [{ sourceDetailId: 21, packingItems: [] }] });
  return ok([]);
});
const listPath = "/order-styles?customerId=1&orderNo=E2680&page=2";
const origin = process.env.WEB_URL || "http://127.0.0.1:25773";
const styleRow = (index) => page.locator(".ant-table-row").filter({ hasText: keys[index] });
const drawer = page.locator(".order-style-shipments-drawer");
try {
  await page.goto(origin + listPath);
  await styleRow(0).waitFor();
  assert.equal(requests.length, 0, "do not fetch shipments per style while loading the list");
  for (const name of ["面料", "里料/垫脚", "大底"]) {
    assert.equal(await page.getByRole("columnheader", { name, exact: true }).count(), 0);
  }
  assert.equal(await page.locator(".ant-table-content").evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
  await page.getByRole("button", { name: /显示列/ }).click();
  for (const name of ["面料", "里料/垫脚", "大底"]) {
    await page.getByRole("checkbox", { name, exact: true }).check();
  }
  await page.getByRole("heading", { name: "款号列表", exact: true }).click();
  assert.equal(await page.getByRole("columnheader", { name: "面料", exact: true }).count(), 1);
  assert.equal(await page.getByRole("columnheader", { name: "里料/垫脚", exact: true }).count(), 1);
  assert.ok((await styleRow(0).innerText()).includes("绒面羊皮"));
  assert.ok((await styleRow(0).innerText()).includes("猪皮里\n羊皮垫脚"));
  assert.equal(await styleRow(0).getByRole("cell", { name: "橡胶底", exact: true }).count(), 1);
  assert.equal(await styleRow(1).getByRole("cell", { name: "—", exact: true }).count(), 3);
  assert.equal(await page.getByRole("columnheader", { name: "相关单据", exact: true }).count(), 1);
  assert.equal(
    await styleRow(0).getByRole("button", { name: /查看出货单/ }).isDisabled(),
    true,
  );
  assert.equal(
    await styleRow(2).getByRole("button", { name: /查看出货单/ }).isEnabled(),
    true,
  );
  assert.equal(
    await page.locator(".ant-table-content").evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    true,
  );
  await page.screenshot({
    path: process.env.STYLE_SCREENSHOT || "/private/tmp/shoe-style-shipments-list.png",
    fullPage: true, animations: "disabled",
  });
  await page.getByRole("button", { name: /显示列/ }).click();
  await page.getByRole("checkbox", { name: "面料", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "里料/垫脚", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "大底", exact: true }).uncheck();
  await page.getByRole("heading", { name: "款号列表", exact: true }).click();
  assert.equal(await page.getByRole("columnheader", { name: "面料", exact: true }).count(), 0);
  assert.equal(await page.getByRole("columnheader", { name: "里料/垫脚", exact: true }).count(), 0);
  assert.equal(
    await page.locator(".ant-table-content").evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    false,
  );
  await styleRow(2).getByRole("button", { name: /查看出货单/ }).click();
  await drawer.getByText("共 2 张出货单", { exact: true }).waitFor();
  assert.equal(await drawer.locator(".ant-list-item").count(), 2);
  assert.ok((await drawer.innerText()).includes("整单 4 箱 · 40 双"));
  await page.screenshot({
    path: process.env.DRAWER_SCREENSHOT || "/private/tmp/shoe-style-shipments-drawer.png",
    fullPage: true, animations: "disabled",
  });
  await drawer
    .locator(".ant-list-item")
    .first()
    .getByRole("button", { name: /查看出货单/ })
    .click();
  await page.waitForURL("**/tasks/shipping-note?previewTask=501");
  const preview = page
    .locator(".ant-modal-content")
    .filter({ hasText: "出货单预览：SH20261128-501" });
  await preview.waitFor();
  assert.ok(
    (await preview.locator(".shipping-note-preview").innerText()).includes("OTHER-STYLE"),
    "open the full original shipment, including its other styles",
  );
  assert.equal(await preview.getByRole("button", { name: /编辑出货单/ }).count(), 1);
  assert.equal(await preview.getByRole("button", { name: /打\s*印/, exact: true }).count(), 1);
  await page.goBack();
  await styleRow(2).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("page"), "2");
  assert.equal(await page.getByPlaceholder("搜索订单流水号").inputValue(), "E2680");
  await styleRow(2)
    .getByRole("button", { name: /查看订单/ })
    .click();
  await page.waitForURL("**/order-styles/orders?*");
  assert.equal(new URL(page.url()).searchParams.get("style"), keys[2]);
  assert.equal(new URL(page.url()).searchParams.get("orderNo"), "E2680");
  await page.goBack();
  await styleRow(2).waitFor();
  slow = true;
  await styleRow(2).getByRole("button", { name: /查看出货单/ }).click();
  await start;
  await drawer.locator(".ant-drawer-close").click();
  await styleRow(3).getByRole("button", { name: /查看出货单/ }).click();
  await drawer.getByText("SH20261128-601", { exact: true }).waitFor();
  release();
  slow = false;
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(await drawer.getByText("SH20261128-501", { exact: true }).count(), 0);
  await drawer.locator(".ant-drawer-close").click();
  failing = true;
  await styleRow(3).getByRole("button", { name: /查看出货单/ }).click();
  await drawer.getByText("出货单暂时不可用", { exact: true }).waitFor();
  failing = false;
  await drawer.getByRole("button", { name: /重\s*试/ }).click();
  await drawer.getByText("SH20261128-601", { exact: true }).waitFor();
  await drawer.locator(".ant-pagination-item-2").click();
  await drawer.getByText("SH20261128-621", { exact: true }).waitFor();
  assert.equal(await drawer.locator(".ant-list-item").count(), 1);
  await drawer.locator(".ant-pagination-item-1").click();
  await drawer.getByText("SH20261128-601", { exact: true }).waitFor();
  await drawer.locator(".ant-drawer-close").click();
  await styleRow(5).getByRole("button", { name: /查看出货单/ }).click();
  await drawer.getByText("暂无关联出货单", { exact: true }).waitFor();
  await drawer.locator(".ant-drawer-close").click();
  await page.goto(origin + "/tasks/shipping-note?previewTask=502");
  await page.getByText("出货单明细必须有对应的装箱单明细，不能预览打印", { exact: true }).waitFor();
  assert.equal(await page.locator(".shipping-note-preview").count(), 0);
  assert.deepEqual(writes, [], "viewing shipments must never create, edit or mark printing");
  assert.deepEqual(errors, []);
  console.log(
    "PASS material columns, multiline and empty values, column visibility, related-document layout, no eager requests, current scope, exact selected preview, full shipment contents, filter/page return, original order link, close/response isolation, retry, server pagination, empty/manual history and packing guards; no writes",
  );
} finally {
  release();
  await browser.close();
}

// Browser print calls are intercepted: this test never sends anything to a printer.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.setDefaultTimeout(10000);
const errors = [], requests = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.addInitScript(() => {
  const key = "shoe-factory:table-columns:style-order-details:v2";
  if (window === window.top && !localStorage.getItem(key)) {
    localStorage.setItem(key, JSON.stringify({ hiddenKeys: ["size:8"], hideSizes: false }));
  }
  window.__printCalls = [];
  window.print = () => {
    const image = document.querySelector("img");
    const bounds = image?.getBoundingClientRect();
    window.top.__printCalls.push({ title: document.title, bodyText: document.body.innerText,
      imageCount: document.images.length, ready: image?.complete && image?.naturalWidth > 0,
      sourceWidth: image?.naturalWidth, sourceHeight: image?.naturalHeight,
      width: bounds?.width, height: bounds?.height,
      pageRule: [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText).join("\n") });
  };
});
const style = "JCD-195-24-01";
const filename = `${style}_未出货尺码汇总<打印>&.png`;
let png;
await page.route("**/api/**", async (route) => {
  const request = route.request(), path = new URL(request.url()).pathname;
  if (!path.startsWith("/api/")) return route.continue();
  const ok = (data) => route.fulfill({ json: { success: true, data } });
  if (request.method() !== "GET") requests.push({ path, body: request.postDataJSON() });
  if (path === "/api/orders/styles/size-summary") return route.fulfill({
    contentType: "image/png", body: png,
    headers: { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}` },
  });
  if (path === "/api/orders/styles/detail") return ok({ key: style, developmentNo: style,
    quantity: 12, shippedQuantity: 0, unshippedQuantity: 12, orderCount: 1,
    sizeColumns: [{ key: "7", label: "7", doubleLabel: "37" }, { key: "8", label: "8", doubleLabel: "38" }, { key: "9", label: "9" }],
    orders: [{ key: "DETAIL:11", detailId: 11, order: { id: 1, orderNo: "示例订单" },
      developmentNo: style, partNo: 1, lineNo: 1, quantity: 12, shipmentStatus: "UNSHIPPED",
      upperMaterial: "羊皮", liningMaterial: "猪皮里/羊皮垫脚", outsole: "橡胶底", hasSizeQuantities: true, sizeQuantities: { 7: 8, 8: 4 } }],
  });
  return ok([]);
});
const origin = process.env.WEB_URL || "http://127.0.0.1:25773";
const modal = page.locator(".ant-modal-content").filter({ hasText: "未出货尺码汇总图" });
const printFrame = () => page.frames().find((frame) => frame.parentFrame() === page.mainFrame());
async function generate(height) {
  const data = await page.evaluate((height) => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400; canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, canvas.width, height);
    ctx.fillStyle = "#1f4e78"; ctx.fillRect(0, 0, canvas.width, 76);
    ctx.fillStyle = "#172f45"; ctx.font = "24px sans-serif";
    ctx.fillText("面料 / 里料/垫脚 / 尺码汇总", 20, 120);
    ctx.fillText("完整图片末尾", 20, height - 20);
    return canvas.toDataURL("image/png").split(",")[1];
  }, height);
  png = Buffer.from(data, "base64");
  await page.getByRole("button", { name: /生成未出货尺码汇总图/ }).click();
  await modal.waitFor();
  await modal.locator("img").evaluate((image) => image.decode());
}
async function startPrint(expectedCount, sourceHeight) {
  await modal.getByRole("button", { name: /打\s*印/, exact: false }).click();
  await page.waitForFunction((count) => window.__printCalls.length === count, expectedCount);
  const call = await page.evaluate(() => window.__printCalls.at(-1));
  assert.equal(call.title, filename);
  assert.equal(call.bodyText, "");
  assert.equal(call.imageCount, 1);
  assert.equal(call.ready, true);
  assert.equal(call.sourceWidth, 2400);
  assert.equal(call.sourceHeight, sourceHeight);
  assert.ok(call.width <= 276 * 96 / 25.4 + 1);
  assert.ok(call.height <= 189 * 96 / 25.4 + 1);
  assert.ok(Math.abs(call.width / call.height - 2400 / sourceHeight) < 0.01, "keep image proportions");
  assert.match(call.pageRule, /size: a4 landscape/i);
  return printFrame();
}
try {
  await page.goto(`${origin}/order-styles/orders?style=${style}`);
  await page.getByRole("button", { name: /生成未出货尺码汇总图/ }).waitFor();
  for (const name of ["面料", "里料/垫脚", "大底"]) {
    assert.equal(await page.getByRole("columnheader", { name, exact: true }).count(), 0);
  }
  const defaultColumns = ["orderNo", "developmentNo", "sizeType", "size:7", "size:9", "quantity", "shipmentStatus"];
  await generate(600);
  assert.deepEqual(requests[0].body.visibleColumns, defaultColumns);
  const first = await startPrint(1, 600);
  await modal.getByRole("button", { name: /关\s*闭/ }).click();
  assert.equal(await first.locator("img").evaluate((image) => image.complete && image.naturalWidth > 0), true);
  await page.evaluate(() => document.querySelector('iframe[title="汇总图打印"]').contentWindow.dispatchEvent(new Event("afterprint")));
  await page.waitForFunction(() => !document.querySelector('iframe[title="汇总图打印"]'));
  await page.getByRole("button", { name: /显示列/ }).click();
  await page.getByRole("checkbox", { name: "大底", exact: true }).check();
  await page.getByRole("checkbox", { name: "9", exact: true }).uncheck();
  await page.getByRole("heading", { name: /关联订单/ }).click();
  await generate(8000);
  const outsoleColumns = ["orderNo", "developmentNo", "outsole", "sizeType", "size:7", "quantity", "shipmentStatus"];
  assert.deepEqual(requests[1].body.visibleColumns, outsoleColumns);
  await startPrint(2, 8000);
  await page.evaluate(() => document.querySelector('iframe[title="汇总图打印"]').contentWindow.dispatchEvent(new Event("afterprint")));
  await page.waitForFunction(() => !document.querySelector('iframe[title="汇总图打印"]'));
  const third = await startPrint(3, 8000);
  assert.ok(third, "repeat printing after cancellation remains available");
  await modal.getByRole("button", { name: /关\s*闭/ }).click();
  await page.getByRole("button", { name: /返回款号列表/ }).click();
  await page.waitForFunction(() => !document.querySelector('iframe[title="汇总图打印"]'));
  await page.goBack();
  await page.getByRole("button", { name: /生成未出货尺码汇总图/ }).waitFor();
  assert.equal(await page.getByRole("columnheader", { name: "大底", exact: true }).count(), 1);
  await page.getByRole("button", { name: /显示列/ }).click();
  assert.equal(await page.getByRole("checkbox", { name: "8 / 38", exact: true }).count(), 0);
  assert.equal(await page.getByRole("checkbox", { name: "38 / 8", exact: true }).isChecked(), false);
  assert.equal(await page.getByRole("checkbox", { name: "9", exact: true }).isChecked(), false);
  await page.getByRole("button", { name: "恢复默认", exact: true }).click();
  for (const name of ["面料", "里料/垫脚", "大底"]) {
    assert.equal(await page.getByRole("checkbox", { name, exact: true }).isChecked(), false);
  }
  assert.equal(await page.getByRole("checkbox", { name: "38 / 8", exact: true }).isChecked(), true);
  await page.getByRole("checkbox", { name: "全部尺码列", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "款号", exact: true }).uncheck();
  await page.getByRole("heading", { name: /关联订单/ }).click();
  await generate(600);
  assert.deepEqual(requests[2].body.visibleColumns, ["orderNo", "sizeType", "quantity", "shipmentStatus"]);
  await startPrint(4, 600);
  await page.evaluate(() => document.querySelector('iframe[title="汇总图打印"]').contentWindow.dispatchEvent(new Event("afterprint")));
  await page.waitForFunction(() => !document.querySelector('iframe[title="汇总图打印"]'));
  await modal.getByRole("button", { name: /关\s*闭/ }).click();
  png = Buffer.from("invalid PNG");
  await page.getByRole("button", { name: /生成未出货尺码汇总图/ }).click();
  await modal.waitFor();
  await modal.getByRole("button", { name: /打\s*印/, exact: false }).click();
  await page.getByText("汇总图片加载或打印失败，请重新生成后再试", { exact: true }).waitFor();
  assert.equal(await page.locator('iframe[title="汇总图打印"]').count(), 0);
  assert.equal(await page.evaluate(() => window.__printCalls.length), 4);
  assert.equal(requests.length, 4);
  assert.ok(requests.every(({ path, body }) => path === "/api/orders/styles/size-summary"
    && body.developmentNo === style && JSON.stringify(body.detailIds) === "[11]"));
  assert.deepEqual(errors, []);
  console.log("PASS optional materials/outsole hidden by default, preference migration/persistence/reset, selected columns in image requests, hidden size columns, print snapshot load and A4 fit, long image, cancellation/retry, route cleanup and bad image handling; no print-status writes or physical printing");
} catch (error) {
  console.error(JSON.stringify({ url: page.url(), errors, text: (await page.locator("body").innerText()).slice(0, 3000) }));
  await page.screenshot({ path: "/private/tmp/shoe-style-print-error.png", fullPage: true });
  throw error;
} finally {
  await browser.close();
}

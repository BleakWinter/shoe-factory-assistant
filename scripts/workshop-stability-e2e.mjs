// Real scrolling and input with controlled API responses; no production connection or writes.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const base = process.env.MOBILE_URL || "http://127.0.0.1:25774/mobile/";
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {}),
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const frame = () =>
  page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
const requests = [],
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript(() => {
  window.contentScrollCalls = 0;
  const original = Element.prototype.scrollTo;
  Element.prototype.scrollTo = function (...args) {
    if (this.classList.contains("content")) window.contentScrollCalls++;
    return original.apply(this, args);
  };
});
const orders = Array.from({ length: 65 }, (_, i) => ({
  id: i + 1,
  no: `ORDER-${i + 1}`,
  customer: "测试客户",
  due: "2027-01-01",
  lines: [
    {
      id: `${i + 1}-1`,
      dev: "STYLE",
      pairs: 20,
      sizes: { 40: 20 },
      shipped: false,
      boxes: [
        { no: `${i + 1}001`, exp: 10, act: 10, reason: "" },
        { no: `${i + 1}002`, exp: 10, act: 10, reason: "" },
      ],
    },
  ],
}));
let hold = false,
  failRefresh = false;
let gates = [deferred(), deferred()],
  started = [deferred(), deferred()];
await page.route("**/api/workshop/orders?*", async (route) => {
  const url = new URL(route.request().url()),
    p = Number(url.searchParams.get("page")),
    q = url.searchParams.get("keyword") || "";
  requests.push({ page: p, q, boxes: url.searchParams.get("includeCartons") });
  if (hold && q === "ORDER" && p <= 2) {
    started[p - 1].resolve();
    await gates[p - 1].promise;
  }
  if (failRefresh && q === "ORDER" && p === 1) {
    await route.fulfill({
      status: 500,
      json: { success: false, message: "刷新暂时不可用" },
    });
    return;
  }
  const matched = q
    ? orders.filter((o) => o.no.toLowerCase().includes(q.toLowerCase()))
    : orders;
  try {
    await route.fulfill({
      json: {
        success: true,
        data: {
          records: matched.slice((p - 1) * 20, p * 20),
          total: matched.length,
          page: p,
          size: 20,
        },
      },
    });
  } catch {
    /* A superseded query is aborted. */
  }
});
await page.route("**/api/receiving-records?*", (route) =>
  route.fulfill({ json: { success: true, data: { records: [], total: 0 } } }),
);
const scroll = () =>
  page.locator(".content").evaluate((el) => ({
    top: el.scrollTop,
    rows: el.querySelectorAll(".receiving-lines").length,
  }));
const focus = () =>
  page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
  });
try {
  await page.goto(base);
  await page.getByText("ORDER-1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "收货", exact: true }).click();
  await page.locator(".chips .chip").first().waitFor();
  await frame();
  await frame();
  assert.equal(
    requests.filter((r) => r.boxes === "true" && r.page > 1).length,
    0,
    "empty receiving screen must not drain every page",
  );
  assert.equal(
    await page.locator(".infinite-scroll-sentinel").count(),
    0,
    "no vertical pager under horizontal recent-order chips",
  );
  const search = page.getByPlaceholder("输入箱号或订单号");
  const width = await search.evaluate((el) => el.getBoundingClientRect().width);
  const calls = await page.evaluate(() => window.contentScrollCalls);
  await search.fill("ORD");
  await search.fill("ORDER-1");
  await page.locator(".boxgrid button").filter({ hasText: /^1001/ }).click();
  assert.equal(
    await page.evaluate(() => window.contentScrollCalls),
    calls,
    "typing must not repeatedly scroll the container",
  );
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("spinbutton", { name: "实收双数" }).fill("7");
  await dialog.getByRole("button", { name: "缺双", exact: true }).click();
  await page.evaluate(() => document.activeElement?.blur());
  const beforeDialog = requests.length;
  await focus();
  await frame();
  assert.equal(
    requests.length,
    beforeDialog,
    "focus must not interrupt the receipt sheet",
  );
  assert.equal(
    await dialog.getByRole("spinbutton", { name: "实收双数" }).inputValue(),
    "7",
  );
  await dialog.getByRole("button", { name: "确认已收", exact: true }).click();
  const draft = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("shoe-factory-receiving-draft-v1")),
  );
  await search.fill("ORDER");
  await page.getByText("ORDER-20", { exact: true }).waitFor();
  assert.ok(
    Math.abs(
      (await search.evaluate((el) => el.getBoundingClientRect().width)) - width,
    ) <= 1,
    "scrollbar changes must not move the search field sideways",
  );
  await page.locator(".content").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.getByText("ORDER-40", { exact: true }).waitFor();
  await page.locator(".content").evaluate((el) => {
    el.scrollTop = 500;
  });
  const editingCount = requests.length;
  await focus();
  await frame();
  assert.equal(
    requests.length,
    editingCount,
    "editing a search must not restart the list",
  );
  await page.evaluate(() => document.activeElement?.blur());
  const before = await scroll();
  assert.equal(before.rows, 40);
  assert.ok(before.top > 0);
  hold = true;
  const start = requests.length;
  await focus();
  await started[0].promise;
  await frame();
  assert.deepEqual(
    await scroll(),
    before,
    "foreground refresh must not clear rows or reset scroll",
  );
  assert.deepEqual(
    requests.slice(start).map((r) => r.page),
    [1],
    "a burst of focus events shares one refresh",
  );
  gates[0].resolve();
  await started[1].promise;
  await frame();
  assert.deepEqual(await scroll(), before, "keep rows between refresh pages");
  gates[1].resolve();
  hold = false;
  await page
    .getByText("正在加载…", { exact: true })
    .waitFor({ state: "hidden" });
  await frame();
  assert.deepEqual(await scroll(), before);
  assert.deepEqual(
    requests.slice(start).map((r) => r.page),
    [1, 2],
    "refresh only already loaded pages",
  );
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("shoe-factory-receiving-draft-v1")),
    ),
    draft,
  );
  const afterRefresh = requests.length;
  await page.locator(".content").evaluate((el) => {
    el.scrollTop = 0;
  });
  await search.focus();
  const inputTop = await search.evaluate(
    (el) => el.getBoundingClientRect().top,
  );
  await page.setViewportSize({ width: 390, height: 500 });
  await focus();
  await frame();
  assert.ok(
    Math.abs(
      (await search.evaluate((el) => el.getBoundingClientRect().top)) -
        inputTop,
    ) <= 1,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await focus();
  await frame();
  assert.equal(
    requests.length,
    afterRefresh,
    "keyboard/viewport changes while editing must not refresh",
  );
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator(".content").evaluate((el) => {
    el.scrollTop = 500;
  });
  failRefresh = true;
  await focus();
  await page.getByRole("alert").filter({ hasText: "刷新暂时不可用" }).waitFor();
  assert.equal((await scroll()).rows, 40);
  failRefresh = false;
  hold = true;
  gates = [deferred(), deferred()];
  started = [deferred(), deferred()];
  const retryStart = requests.length;
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await started[0].promise;
  assert.equal(
    requests[retryStart].page,
    1,
    "retrying a failed refresh must not skip to the next unrequested page",
  );
  gates[0].resolve();
  await started[1].promise;
  gates[1].resolve();
  hold = false;
  await page.getByRole("alert").waitFor({ state: "hidden" });
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("shoe-factory-receiving-draft-v1")),
    ),
    draft,
  );
  // With the keyboard dismissed, a foreground refresh between pointer down/up must not
  // remove the tapped box or send the user back to the search field at the top.
  await search.blur();
  const box = page.locator(".boxgrid button").filter({ hasText: /^21001/ });
  await box.scrollIntoViewIfNeeded();
  const boxPosition = await scroll();
  assert.ok(
    boxPosition.top > 500,
    "exercise a box deep inside the search results",
  );
  const bounds = await box.boundingBox();
  assert.ok(bounds);
  gates = [deferred(), deferred()];
  started = [deferred(), deferred()];
  hold = true;
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await focus();
  await started[0].promise;
  await frame();
  assert.deepEqual(
    await scroll(),
    boxPosition,
    "keep the box under the pending first tap",
  );
  await page.mouse.up();
  const boxDialog = page.getByRole("dialog", { name: "箱 21001", exact: true });
  await boxDialog.waitFor();
  assert.deepEqual(
    await scroll(),
    boxPosition,
    "opening the right box preserves scroll",
  );
  await boxDialog.getByRole("button", { name: "取消", exact: true }).tap();
  assert.deepEqual(
    await scroll(),
    boxPosition,
    "cancel returns to the original box",
  );
  gates[0].resolve();
  await started[1].promise;
  gates[1].resolve();
  hold = false;
  await page
    .getByText("正在加载…", { exact: true })
    .waitFor({ state: "hidden" });
  await frame();
  assert.deepEqual(
    await scroll(),
    boxPosition,
    "the completed refresh preserves the same box",
  );
  await box.tap();
  await boxDialog.getByRole("button", { name: "确认已收", exact: true }).tap();
  await frame();
  assert.deepEqual(
    await scroll(),
    boxPosition,
    "confirming receipt keeps the search position",
  );
  const nextBox = page.locator(".boxgrid button").filter({ hasText: /^21002/ });
  await nextBox.tap();
  await page.getByRole("dialog", { name: "箱 21002", exact: true }).waitFor();
  assert.deepEqual(
    await scroll(),
    boxPosition,
    "continue with the next box without scrolling back",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "取消", exact: true })
    .tap();
  assert.equal(await search.inputValue(), "ORDER");
  assert.equal(
    await page.evaluate(() => {
      const saved = JSON.parse(
        localStorage.getItem("shoe-factory-receiving-draft-v1"),
      );
      return saved.boxes.filter(
        (item) => item.orderId === 21 && item.boxNo === "21001",
      ).length;
    }),
    1,
    "the tapped box is received exactly once",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS no empty-screen autopaging, stable refresh rows/scroll/width, focus burst deduplication, input and receipt-sheet protection, keyboard resize, draft preservation, refresh retry and first-tap box/cancel/confirm scroll stability",
  );
} catch (error) {
  console.error(await page.locator("body").innerText());
  throw error;
} finally {
  await browser.close();
}

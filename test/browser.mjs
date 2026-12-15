import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const browser = await chromium.launch(
  process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: "chrome" },
);
try {
  for (const arg of process.argv.slice(2)) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 940 },
    });
    const errors = [];
    page.setDefaultTimeout(4500);
    page.on("pageerror", (e) => {
      console.error(e);
      errors.push(e.message);
    });
    page.on("console", (m) => {
      if (["warning", "error"].includes(m.type())) {
        console.log(m.text().slice(0, 200));
        errors.push(m.text());
      }
    });
    await page.goto(
      arg.startsWith("http:") ? arg : pathToFileURL(resolve(arg)).href,
    );
    const data = await page
      .locator("#graph")
      .evaluate((el) => JSON.parse(el.textContent));
    await page.waitForTimeout(600);
    const count = async () => [
      await page.locator(".react-flow__node").count(),
      await page.locator(".react-flow__edge").count(),
    ];
    console.log(data.project, await count(), await page.title());
    if (process.env.SHOTS)
      await page.screenshot({
        path: resolve(
          process.env.SHOTS,
          data.project.split("/").pop() + ".png",
        ),
      });
    assert.equal((await count())[0], data.packages.length);
    assert.ok((await count())[1] <= data.links.length);
    assert.ok(
      await page
        .locator("header small")
        .textContent()
        .then((t) => t.includes(data.links.length + " links")),
    );
    const clipped = await page.evaluate(() => {
      const canvas = document.querySelector(".canvas").getBoundingClientRect();
      return [...document.querySelectorAll(".card")].filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.left < canvas.left - 1 ||
          box.right > canvas.right + 1 ||
          box.top < canvas.top - 1 ||
          box.bottom > canvas.bottom + 1
        );
      }).length;
    });
    assert.equal(clipped, 0);
    if (data.links.length) {
      await page.locator(".dependency:not(:disabled)").first().click();
      assert.ok(await page.locator("aside .entry").count());
      await page.locator("aside .entry").first().click();
      assert.ok(await page.locator(".site").count());
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    }
    const link =
      data.links.find((l) => l.type && l.name !== "*") || data.links[0];
    if (link) {
      const search = page.getByRole("textbox");
      await search.fill(link.name);
      const result = page
        .locator("aside .entry")
        .filter({ hasText: link.to })
        .filter({ has: page.getByText(link.name, { exact: true }) })
        .first();
      await result.click();
      await page.waitForTimeout(350);
      assert.ok(await page.locator(".site").count());
      assert.equal(await page.locator(".symbol.active").count(), 1);
      if (process.env.SHOTS)
        await page.screenshot({
          path: resolve(
            process.env.SHOTS,
            data.project.split("/").pop() + "-focus.png",
          ),
        });
      await page.keyboard.press("Escape");
      await page.getByText("Types", { exact: true }).click();
      await page.waitForTimeout(100);
      assert.ok(
        await page
          .locator("header small")
          .textContent()
          .then((t) =>
            t.includes(data.links.filter((l) => l.type).length + " links"),
          ),
      );
      assert.equal(
        await page
          .locator(".dependency small")
          .evaluateAll((nodes) =>
            nodes.reduce((sum, n) => sum + Number(n.textContent), 0),
          ),
        data.links.filter((l) => l.type).length,
      );
      await page.getByText("Values", { exact: true }).click();
      await page.waitForTimeout(100);
      assert.ok(
        await page
          .locator("header small")
          .textContent()
          .then((t) =>
            t.includes(data.links.filter((l) => !l.type).length + " links"),
          ),
      );
      assert.equal(
        await page
          .locator(".dependency small")
          .evaluateAll((nodes) =>
            nodes.reduce((sum, n) => sum + Number(n.textContent), 0),
          ),
        data.links.filter((l) => !l.type).length,
      );
      await page.getByTitle("Reset layout").click();
      await page.waitForTimeout(400);
      await page.locator(".card-title").first().click();
      assert.ok(await page.locator(".back").count());
      await page.keyboard.press("Escape");
      await page.locator(".card .symbol").first().click();
      assert.ok(await page.locator("aside h2").count());
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}

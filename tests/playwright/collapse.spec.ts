import { test, expect, Page } from "@playwright/test";

// The demo starts with a column of panel-1 | panel-2 | panel-3 next to a leaf with the tabs panel-4 and panel-5
const leaf = (page: Page, tab: string) =>
    page.locator(".panel.leaf", { has: page.locator(".tab-handle", { hasText: new RegExp(`^${tab}`) }) });

const box = async (page: Page, tab: string) => (await leaf(page, tab).boundingBox())!;

test("collapse panels in place and resize around them", async ({ page }) => {
    await page.goto("http://localhost:3000");
    const initial = await box(page, "panel-2");

    // A middle panel of the column folds into a horizontal strip and its neighbors take its space
    await leaf(page, "panel-2").locator(".tab-action__collapse").click();
    await expect(leaf(page, "panel-2")).toHaveClass(/collapsed-column/);
    const strip = await box(page, "panel-2");
    expect(strip.height).toBeLessThan(40);
    expect(strip.width).toBeCloseTo(initial.width, 0);
    const top = await box(page, "panel-1");
    const bottom = await box(page, "panel-3");

    // The border above the strip resizes panel-1 against panel-3, the strip keeps its height
    const border = page.locator(".panel.column > .panel-content > .resize-border").first();
    const borderBox = (await border.boundingBox())!;
    await page.mouse.move(borderBox.x + borderBox.width / 2, borderBox.y + borderBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(borderBox.x + borderBox.width / 2, borderBox.y + borderBox.height / 2 + 60, { steps: 5 });
    await page.mouse.up();
    expect((await box(page, "panel-1")).height).toBeCloseTo(top.height + 60, -1);
    expect((await box(page, "panel-3")).height).toBeCloseTo(bottom.height - 60, -1);
    expect((await box(page, "panel-2")).height).toBeCloseTo(strip.height, 0);

    // Once the whole column is collapsed, it becomes a vertical strip of three strips next to the other leaf
    const rightBefore = await box(page, "panel-4");
    await leaf(page, "panel-3").locator(".tab-action__collapse").click();
    await leaf(page, "panel-1").locator(".tab-action__collapse").click();
    for (const tab of ["panel-1", "panel-2", "panel-3"]) {
        await expect(leaf(page, tab)).toHaveClass(/collapsed-row/);
        expect((await box(page, tab)).width).toBeLessThan(40);
    }
    expect((await box(page, "panel-4")).width).toBeGreaterThan(rightBefore.width + 200);

    // Expanding one panel brings the column back, and the two others stay visible as strips
    await leaf(page, "panel-2").locator(".tab-handle").click();
    await expect(leaf(page, "panel-2")).not.toHaveClass(/collapsed/);
    for (const tab of ["panel-1", "panel-3"]) {
        await expect(leaf(page, tab)).toHaveClass(/collapsed-column/);
        expect((await box(page, tab)).height).toBeGreaterThan(10);
    }

    // The last expanded panel of the window cannot collapse
    await leaf(page, "panel-4").locator(".tab-action__collapse").click();
    await expect(leaf(page, "panel-2").locator(".tab-action__collapse")).toHaveCount(0);
    await expect(page).toHaveScreenshot("collapsed.png", { maxDiffPixelRatio: 0.01 });
});

// Drags a tab with the mouse, which starts a native drag in Chromium, and drops it at the center of `target`
const dragWithMouse = async (page: Page, tab: string, target: { x: number; y: number }) => {
    const source = (await page.locator(".tab-handle", { hasText: new RegExp(`^${tab}`) }).boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 20 });
    await page.mouse.move(target.x + 1, target.y + 1);
    await page.mouse.up();
};
const tabsOf = async (page: Page, tab: string) =>
    (await leaf(page, tab).locator(".tab-handle").allTextContents()).map((text) => text.trim());

test("drop tabs into collapsed strips", async ({ page }) => {
    await page.goto("http://localhost:3000");

    // A horizontal strip takes a tab dropped on it and stays collapsed
    await leaf(page, "panel-2").locator(".tab-action__collapse").click();
    let strip = await box(page, "panel-2");
    await dragWithMouse(page, "panel-5", { x: strip.x + strip.width / 2, y: strip.y + strip.height / 2 });
    await expect.poll(() => tabsOf(page, "panel-2")).toEqual(["panel-2", "panel-5"]);
    await expect(leaf(page, "panel-2")).toHaveClass(/collapsed-column/);

    // In a column of vertical strips, a tab moves out of one strip into another one
    await leaf(page, "panel-1").locator(".tab-action__collapse").click();
    await leaf(page, "panel-3").locator(".tab-action__collapse").click();
    await expect(leaf(page, "panel-3")).toHaveClass(/collapsed-row/);
    strip = await box(page, "panel-3");
    await dragWithMouse(page, "panel-5", { x: strip.x + strip.width / 2, y: strip.y + strip.height - 60 });
    await expect.poll(() => tabsOf(page, "panel-3")).toEqual(["panel-3", "panel-5"]);
    await expect.poll(() => tabsOf(page, "panel-2")).toEqual(["panel-2"]);
    await expect(leaf(page, "panel-3")).toHaveClass(/collapsed-row/);
    await expect(page).toHaveScreenshot("dropped-in-strips.png", { maxDiffPixelRatio: 0.01 });
});

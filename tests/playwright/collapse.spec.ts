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

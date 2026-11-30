import { test, expect, Page } from "@playwright/test";

// The demo starts with a column of panel-1 | panel-2 | panel-3 next to a leaf with the tabs panel-4 and panel-5
const leaf = (page: Page, tab: string) =>
    page.locator(".panel.leaf", { has: page.locator(".tab-handle", { hasText: new RegExp(`^${tab}`) }) });
const handle = (page: Page, tab: string) => page.locator(".tab-handle", { hasText: new RegExp(`^${tab}`) });
const tabsOf = async (page: Page) => (await page.locator(".tab-handle").allTextContents()).map((text) => text.trim());

const popOut = async (page: Page, tab: string) => {
    const [popup] = await Promise.all([
        page.waitForEvent("popup"),
        leaf(page, tab).locator(".tab-action__popOut").click(),
    ]);
    await expect(handle(popup, tab)).toBeVisible();
    return popup;
};

// Playwright's mouse cannot drag from one window to another, so we send the drag events of the browser by hand: the
// drag starts on a tab of `from` and drops at (x, y) relative to the target element in `to`
const dragTab = async (from: Page, tab: string, to: Page, target: string, x: number, y: number) => {
    const sourceTransfer = await from.evaluateHandle(() => new DataTransfer());
    const targetTransfer = await to.evaluateHandle(() => new DataTransfer());
    const source = (await handle(from, tab).elementHandle())!;
    await source.dispatchEvent("dragstart", { dataTransfer: sourceTransfer });
    const box = (await to.locator(target).first().boundingBox())!;
    const position = { clientX: box.x + x, clientY: box.y + y, dataTransfer: targetTransfer };
    await to.locator(target).first().dispatchEvent("dragover", position);
    await to.locator(target).first().dispatchEvent("drop", position);
    // The tab has moved to the other window by now, so dragend goes to its former element like in a browser
    await source.dispatchEvent("dragend", { dataTransfer: sourceTransfer }).catch(() => null);
};

test("pop a panel out into an about:blank window and dock it back", async ({ page }) => {
    await page.goto("http://localhost:3000");
    // A rule added with insertRule whose var() shorthand is partly overridden, as emotion writes the Joy buttons, and
    // a rule scoped by an ancestor of the layout, as JupyterLab scopes its output areas
    await page.evaluate(() => {
        const sheet = document.head.appendChild(document.createElement("style")).sheet!;
        sheet.insertRule(".App-logo { border: var(--logo-border, 3px) solid; border-color: rgb(255, 0, 0) }");
        sheet.insertRule(".layout-host .App-logo { padding: 7px }");
    });
    const popup = await popOut(page, "panel-2");
    await expect(popup.locator(".App-logo")).toHaveCSS("border-top-width", "3px");
    await expect(popup.locator(".App-logo")).toHaveCSS("padding-top", "7px");
    // A rule hiding the main window content through a body class, as an app does while it shows a view fullscreen,
    // also matches the copies in the popup but leaves its content visible
    await page.evaluate(() => {
        document.head.appendChild(document.createElement("style")).textContent =
            "body.fullscreen .layout-host { visibility: hidden }";
        document.body.classList.add("fullscreen");
    });
    await expect(popup.locator("body")).toHaveClass(/fullscreen/);
    await expect(popup.locator(".App-logo")).toBeVisible();
    await page.evaluate(() => document.body.classList.remove("fullscreen"));

    expect(popup.url()).toBe("about:blank");
    expect(await popup.title()).toBe("panel-2");
    // The popup has the styles of the main window and the main window lost the panel
    await expect(popup.locator(".tab-handle__visible")).toHaveCSS("position", "relative");
    await expect(handle(page, "panel-2")).toHaveCount(0);
    await expect(popup.locator(".tab-action__dockBack")).toHaveCount(1);
    await expect(popup).toHaveScreenshot("popup.png", { maxDiffPixelRatio: 0.01 });

    // Closing the popup puts the panel back between panel-1 and panel-3
    await popup.close({ runBeforeUnload: true });
    await expect(handle(page, "panel-2")).toBeVisible();
    const tops = await Promise.all(["panel-1", "panel-2", "panel-3"].map(async (tab) => (await leaf(page, tab).boundingBox())!.y));
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
});

test("drag tabs between the main window and a popup", async ({ page }) => {
    await page.goto("http://localhost:3000");
    const popup = await popOut(page, "panel-2");

    // Main to popup, dropped on the tab bar of panel-2
    await dragTab(page, "panel-5", popup, ".tab-header", 300, 10);
    await expect.poll(() => tabsOf(popup)).toEqual(["panel-2", "panel-5"]);
    await expect(handle(page, "panel-5")).toHaveCount(0);

    // Popup to main, dropped on the right half of panel-1, which splits panel-1 into a row
    await dragTab(popup, "panel-5", page, ".panel.leaf", 500, 150);
    await expect(handle(page, "panel-5")).toBeVisible();
    await expect.poll(() => tabsOf(popup)).toEqual(["panel-2"]);
    const [left, right] = [await leaf(page, "panel-1").boundingBox(), await leaf(page, "panel-5").boundingBox()];
    expect(right!.x).toBeGreaterThan(left!.x);
    expect(right!.y).toBeCloseTo(left!.y, 0);

    // Dragging the last tab out of the popup closes it
    const closed = popup.waitForEvent("close");
    await dragTab(popup, "panel-2", page, ".panel.leaf", 100, 10);
    await closed;
    await expect(handle(page, "panel-2")).toBeVisible();
});

test("pop out a tab, a panel or a column from the right-click menu of a tab", async ({ page }) => {
    await page.goto("http://localhost:3000");
    const state = page.locator(".dock-state");

    // The menu of a tab in a tab group offers the three scopes, named after the row that holds the panel
    await handle(page, "panel-5").click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText([
        "Collapse panel",
        "Open tab in new window",
        "Open panel in new window",
        "Open row in new window",
    ]);
    await expect(page).toHaveScreenshot("menu.png", { maxDiffPixelRatio: 0.01 });
    const [tabPopup] = await Promise.all([page.waitForEvent("popup"), menu.getByText("Open tab in new window").click()]);
    await expect.poll(() => tabsOf(tabPopup)).toEqual(["panel-5"]);
    await expect(handle(page, "panel-4")).toBeVisible();
    await expect(state).toContainText("popped out: panel-5");

    // The column scope takes panel-1, panel-2 and panel-3 together
    await handle(page, "panel-2").click({ button: "right" });
    const [columnPopup] = await Promise.all([
        page.waitForEvent("popup"),
        page.getByRole("menuitem", { name: "Open column in new window" }).click(),
    ]);
    await expect.poll(() => tabsOf(columnPopup)).toEqual(["panel-1", "panel-2", "panel-3"]);
    await expect.poll(() => tabsOf(page)).toEqual(["panel-4"]);

    // In a popup, the menu moves the popup back to the main window
    await handle(columnPopup, "panel-1").click({ button: "right" });
    await columnPopup.getByRole("menuitem", { name: "Move back to the main window" }).click();
    await expect.poll(() => tabsOf(page)).toEqual(["panel-1", "panel-2", "panel-3", "panel-4"]);
    await expect(state).toContainText("popped out: panel-5");
});

test("the ref API and the callbacks follow the layout", async ({ page }) => {
    await page.goto("http://localhost:3000");
    const state = page.locator(".dock-state");
    await page.getByRole("button", { name: "Toggle panel-3" }).click();
    await expect(leaf(page, "panel-3")).toHaveClass(/collapsed/);
    await expect(state).toContainText("collapsed: panel-3");
    await leaf(page, "panel-4").locator(".panel-content").click();
    await expect(state).toContainText("focused: panel-4");
    await handle(page, "panel-5").click();
    await expect(state).toContainText("focused: panel-5");
});

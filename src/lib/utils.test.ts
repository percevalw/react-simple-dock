import { attachNode, detachNode, filterPanels, insertPanel, isCollapsedConfig, mapLeaves } from "./utils";
import { LayoutConfig } from "./types";

describe("filterPanels", () => {
    it("keeps anchors even when they are not part of rendered Panel children", () => {
        const config: LayoutConfig = {
            kind: "leaf",
            tabs: ["@anchor-1", "Panel 1", "Panel 2"],
            tabIndex: 2,
            size: 100,
        };

        const filtered = filterPanels(["Panel 1"], config) as LayoutConfig;

        expect(filtered.kind).toBe("leaf");
        expect((filtered as any).tabs).toEqual(["@anchor-1", "Panel 1"]);
        expect((filtered as any).tabIndex).toBe(1);
    });
});

describe("insertPanel", () => {
    it("falls back to first tab when place.of is missing", () => {
        const config: LayoutConfig = {
            kind: "leaf",
            tabs: ["Panel 1", "Panel 2"],
            tabIndex: 0,
            size: 100,
        };

        const updated = insertPanel({ where: "after-tab", of: "Missing" }, "Panel 3", config);

        expect(updated.kind).toBe("leaf");
        expect((updated as any).tabs).toEqual(["Panel 1", "Panel 3", "Panel 2"]);
    });

    it("inserts a new sibling leaf when splitting in the same container axis", () => {
        const config: LayoutConfig = {
            kind: "row",
            size: 100,
            children: [
                { kind: "leaf", tabs: ["Panel 1"], tabIndex: 0, size: 60 },
                { kind: "leaf", tabs: ["Panel 2"], tabIndex: 0, size: 40 },
            ],
        };

        const updated = insertPanel({ where: "right", of: "Panel 1" }, "Panel 3", config);

        expect(updated.kind).toBe("row");
        const tabs = (updated as any).children.map((child: any) => child.tabs[0]);
        expect(tabs).toEqual(["Panel 1", "Panel 3", "Panel 2"]);
        expect((updated as any).children.map((child: any) => child.size)).toEqual([30, 30, 40]);
    });

    it("inserts at the start of the target tab list with first-tab", () => {
        const config: LayoutConfig = {
            kind: "leaf",
            tabs: ["Panel 1", "Panel 2", "Panel 3"],
            tabIndex: 1,
            size: 100,
        };

        const updated = insertPanel({ where: "first-tab", of: "Panel 2" }, "Panel 4", config);

        expect(updated.kind).toBe("leaf");
        expect((updated as any).tabs).toEqual(["Panel 4", "Panel 1", "Panel 2", "Panel 3"]);
    });

    it("inserts at the end of the target tab list with last-tab", () => {
        const config: LayoutConfig = {
            kind: "leaf",
            tabs: ["Panel 1", "Panel 2", "Panel 3"],
            tabIndex: 1,
            size: 100,
        };

        const updated = insertPanel({ where: "last-tab", of: "Panel 2" }, "Panel 4", config);

        expect(updated.kind).toBe("leaf");
        expect((updated as any).tabs).toEqual(["Panel 1", "Panel 2", "Panel 3", "Panel 4"]);
    });
});

describe("isCollapsedConfig", () => {
    it("collapses a container only when all of its rendered panels are collapsed", () => {
        const config: LayoutConfig = {
            kind: "column",
            size: 100,
            children: [
                { kind: "leaf", tabs: ["Panel 1"], tabIndex: 0, size: 50, collapsed: true },
                { kind: "leaf", tabs: ["Panel 2"], tabIndex: 0, size: 50 },
                { kind: "leaf", tabs: ["@anchor-1"], tabIndex: 0, size: 50 },
            ],
        };
        expect(isCollapsedConfig(config)).toBe(false);

        const collapsed = mapLeaves(config, (leaf) => (leaf.tabs.includes("Panel 2") ? { ...leaf, collapsed: true } : leaf));
        expect(isCollapsedConfig(collapsed)).toBe(true);
        // The untouched leaves keep their identity
        expect((collapsed as any).children[0]).toBe((config as any).children[0]);
    });
});

describe("detachNode and attachNode", () => {
    const config: LayoutConfig = {
        kind: "row",
        size: 100,
        children: [
            {
                kind: "column",
                size: 50,
                children: [
                    { kind: "leaf", tabs: ["Panel 1"], tabIndex: 0, size: 40 },
                    { kind: "leaf", tabs: ["Panel 2"], tabIndex: 0, size: 30, collapsed: true },
                    { kind: "leaf", tabs: ["Panel 3"], tabIndex: 0, size: 30 },
                ],
            },
            { kind: "leaf", tabs: ["Panel 4", "Panel 5"], tabIndex: 0, size: 50 },
        ],
    };
    const leafTabs = (config: LayoutConfig): string[][] =>
        config.kind === "leaf" ? [config.tabs] : config.children.flatMap(leafTabs);

    it("puts a middle panel back between its former neighbors", () => {
        const { node, rest, place } = detachNode(config, "Panel 2", "panel")!;
        expect(node).toMatchObject({ kind: "leaf", tabs: ["Panel 2"], collapsed: false });
        expect(place).toEqual({ where: "top", of: "Panel 3" });
        expect(leafTabs(rest!)).toEqual([["Panel 1"], ["Panel 3"], ["Panel 4", "Panel 5"]]);
        expect(leafTabs(attachNode(rest, node, place))).toEqual(leafTabs(config));
    });

    it("puts a single tab back after the tab that preceded it", () => {
        const { node, rest, place } = detachNode(config, "Panel 5", "tab")!;
        expect(place).toEqual({ where: "after-tab", of: "Panel 4" });
        expect(leafTabs(attachNode(rest, node, place))).toEqual(leafTabs(config));
    });

    it("takes the whole column of a panel with the split scope", () => {
        const { node, rest, place } = detachNode(config, "Panel 1", "split")!;
        expect(leafTabs(node)).toEqual([["Panel 1"], ["Panel 2"], ["Panel 3"]]);
        expect(place).toEqual({ where: "left", of: "Panel 4" });
        expect(leafTabs(attachNode(rest, node, place))).toEqual(leafTabs(config));
    });

    it("takes the empty anchor cells around a panel alone in its split", () => {
        // A 2 x 2 grid of anchor cells that an app fills later, the first one holding the only shown panel
        const leaf = (tabs: string[]) => ({ kind: "leaf" as const, tabs, tabIndex: 0, size: 50 });
        const grid: LayoutConfig = {
            kind: "row",
            size: 100,
            children: [
                {
                    kind: "column",
                    size: 70,
                    children: [
                        { kind: "row", size: 50, children: [leaf(["@1-1", "CT 1"]), leaf(["@1-2"])] },
                        { kind: "row", size: 50, children: [leaf(["@2-1"]), leaf(["@2-2"])] },
                    ],
                },
                { ...leaf(["notes"]), size: 30 },
            ],
        };
        const { node, rest, place } = detachNode(grid, "CT 1", "panel")!;
        expect(leafTabs(node)).toEqual([["@1-1", "CT 1"], ["@1-2"], ["@2-1"], ["@2-2"]]);
        expect(place).toEqual({ where: "left", of: "notes" });
        expect(leafTabs(attachNode(rest, node, place))).toEqual(leafTabs(grid));
    });

    it("takes the empty cells that follow a panel, and docks its panels back into their cells", () => {
        // The rows of a grid above a table, as a volume widget fills them in order, with only the first cell shown
        const leaf = (tabs: string[], size = 50) => ({ kind: "leaf" as const, tabs, tabIndex: 0, size });
        const grid: LayoutConfig = {
            kind: "column",
            size: 100,
            children: [
                { kind: "row", size: 24, children: [leaf(["@1-1", "CT 1"]), leaf(["@1-2"])] },
                { kind: "row", size: 24, children: [leaf(["@2-1"]), leaf(["@2-2"])] },
                { kind: "row", size: 24, children: [leaf(["@3-1"]), leaf(["@3-2"])] },
                leaf(["studies"], 28),
            ],
        };
        const { node, rest, place } = detachNode(grid, "CT 1", "panel")!;
        expect(leafTabs(node)).toEqual([["@1-1", "CT 1"], ["@1-2"], ["@2-1"], ["@2-2"], ["@3-1"], ["@3-2"]]);
        expect(place).toEqual({ where: "top", of: "studies" });
        // The grid fills its cells in the popup, then each panel goes back into its cell, the sizes unchanged
        const filled = insertPanel({ where: "last-tab", of: "@2-1" }, "CT 3", node);
        const back = attachNode(rest, filled, place);
        expect(back).toEqual(insertPanel({ where: "last-tab", of: "@2-1" }, "CT 3", grid));
        // A table popped out below the grid takes none of its cells
        expect(leafTabs(detachNode(grid, "studies", "panel")!.node)).toEqual([["studies"]]);
    });
});

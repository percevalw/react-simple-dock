import { filterPanels, insertPanel, isCollapsedConfig, updateLeaf } from "./utils";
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

        const collapsed = updateLeaf(config, "Panel 2", (leaf) => ({ ...leaf, collapsed: true }));
        expect(isCollapsedConfig(collapsed)).toBe(true);
        // The untouched leaves keep their identity
        expect((collapsed as any).children[0]).toBe((config as any).children[0]);
    });
});

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Layout, LayoutHandle, Panel } from "./index";

describe("Layout virtual anchors", () => {
    it("does not render anchor tabs", () => {
        render(
            <Layout defaultConfig={{ kind: "leaf", tabs: ["panel-1", "@anchor-1"] }}>
                <Panel name="panel-1">
                    <div>Panel One</div>
                </Panel>
            </Layout>,
        );

        expect(screen.getByText("panel-1")).not.toBeNull();
        expect(screen.queryByText("@anchor-1")).toBeNull();
    });

    it("does not render anchor-only leaves", () => {
        const { container } = render(
            <Layout
                defaultConfig={{
                    kind: "row",
                    children: [
                        { kind: "leaf", tabs: ["@anchor-1"] },
                        { kind: "leaf", tabs: ["panel-1"] },
                    ],
                }}
            >
                <Panel name="panel-1">
                    <div>Panel One</div>
                </Panel>
            </Layout>,
        );

        // eslint-disable-next-line testing-library/no-container,testing-library/no-node-access
        expect(container.querySelectorAll(".panel.leaf")).toHaveLength(1);
    });
});

describe("Layout props, callbacks and ref", () => {
    const panels = ["panel-1", "panel-2", "panel-3"].map((name) => (
        <Panel key={name} name={name}>
            <div>{name} content</div>
        </Panel>
    ));
    const config = { kind: "column" as const, children: ["panel-1", "panel-2", "panel-3"] };
    // eslint-disable-next-line testing-library/no-node-access
    const collapsedLeaves = (container: HTMLElement) => container.querySelectorAll(".panel.leaf.collapsed");

    it("applies the collapsed prop when it changes", () => {
        const { container, rerender } = render(
            <Layout defaultConfig={config} collapsed={["panel-2"]}>
                {panels}
            </Layout>,
        );
        expect(collapsedLeaves(container)).toHaveLength(1);
        expect(collapsedLeaves(container)[0].textContent).toContain("panel-2");
        rerender(
            <Layout defaultConfig={config} collapsed={[]}>
                {panels}
            </Layout>,
        );
        expect(collapsedLeaves(container)).toHaveLength(0);
    });

    it("reports user changes and follows the ref API", () => {
        const onCollapsedChange = jest.fn();
        const onFocusedChange = jest.fn();
        const ref = React.createRef<LayoutHandle>();
        render(
            <Layout
                ref={ref}
                defaultConfig={config}
                onCollapsedChange={onCollapsedChange}
                onFocusedChange={onFocusedChange}
            >
                {panels}
            </Layout>,
        );
        fireEvent.click(screen.getAllByRole("button", { name: "Collapse panel" })[0]);
        expect(onCollapsedChange).toHaveBeenLastCalledWith(["panel-1"]);

        act(() => ref.current!.collapse("panel-3"));
        expect(onCollapsedChange).toHaveBeenLastCalledWith(["panel-1", "panel-3"]);
        act(() => ref.current!.expand("panel-1"));
        expect(ref.current!.getState().collapsed).toEqual(["panel-3"]);

        fireEvent.mouseDown(screen.getByText("panel-2 content"));
        expect(onFocusedChange).toHaveBeenLastCalledWith("panel-2");
    });
});

describe("Layout popups", () => {
    // jsdom opens no windows, so the popups of the layout render into a document of their own
    const openPopups = () => {
        const opened: { document: Document; close: jest.Mock }[] = [];
        jest.spyOn(window, "open").mockImplementation(() => {
            const win = {
                document: document.implementation.createHTMLDocument(),
                addEventListener: () => {},
                removeEventListener: () => {},
                focus: () => {},
                close: jest.fn(),
            };
            opened.push(win);
            return win as unknown as Window;
        });
        return opened;
    };
    // A column of series panels placed by the @series anchor, next to a notes panel, as a volume widget fills the dock
    const config = {
        kind: "row" as const,
        children: [
            { kind: "column" as const, children: [{ kind: "leaf" as const, tabs: ["@series"] }] },
            { kind: "leaf" as const, tabs: ["notes"] },
        ],
    };
    const panels = (names: string[]) => [
        <Panel key="notes" name="notes">
            <div>notes content</div>
        </Panel>,
        ...names.map((name) => (
            <Panel key={name} name={name} place={{ where: "last-tab", of: "@series" }}>
                <div>{name} content</div>
            </Panel>
        )),
    ];
    const tabsOf = (root: Document | HTMLElement) =>
        // eslint-disable-next-line testing-library/no-node-access
        Array.from(root.querySelectorAll(".tab-handle"), (node) => node.textContent);

    afterEach(() => jest.restoreAllMocks());

    it("puts the panels that replace those of a popup into that popup, next to their anchor", () => {
        const opened = openPopups();
        const ref = React.createRef<LayoutHandle>();
        const { container, rerender } = render(
            <Layout ref={ref} defaultConfig={config}>
                {panels(["CT 1", "CT 2"])}
            </Layout>,
        );
        act(() => ref.current!.popOut("CT 1", "split"));
        expect(tabsOf(opened[0].document)).toEqual(["CT 1", "CT 2"]);

        rerender(
            <Layout ref={ref} defaultConfig={config}>
                {panels(["MR 1", "MR 2"])}
            </Layout>,
        );
        expect(opened[0].close).not.toHaveBeenCalled();
        expect(tabsOf(opened[0].document)).toEqual(["MR 1", "MR 2"]);
        expect(tabsOf(container)).toEqual(["notes"]);
        expect(ref.current!.getState().poppedOut).toEqual(["MR 1", "MR 2"]);
    });

    it("puts the panels placed in the empty cells around a popped out panel into its popup", () => {
        const opened = openPopups();
        const ref = React.createRef<LayoutHandle>();
        // A column of two cells that an app fills from the second series on, next to a notes panel
        const grid = {
            kind: "row" as const,
            children: [
                {
                    kind: "column" as const,
                    children: [
                        { kind: "leaf" as const, tabs: ["@1-1"] },
                        { kind: "leaf" as const, tabs: ["@1-2"] },
                    ],
                },
                { kind: "leaf" as const, tabs: ["notes"] },
            ],
        };
        const cells = (names: string[]) => [
            <Panel key="notes" name="notes">
                <div>notes content</div>
            </Panel>,
            ...names.map((name, idx) => (
                <Panel key={name} name={name} place={{ where: "last-tab", of: `@1-${idx + 1}` }}>
                    <div>{name} content</div>
                </Panel>
            )),
        ];
        const { container, rerender } = render(
            <Layout ref={ref} defaultConfig={grid}>
                {cells(["CT 1"])}
            </Layout>,
        );
        act(() => ref.current!.popOut("CT 1", "panel"));
        rerender(
            <Layout ref={ref} defaultConfig={grid}>
                {cells(["CT 1", "CT 2"])}
            </Layout>,
        );
        expect(tabsOf(opened[0].document)).toEqual(["CT 1", "CT 2"]);
        expect(tabsOf(container)).toEqual(["notes"]);
    });

    it("puts the panels placed in the rows that follow a popped out panel into its popup", () => {
        const opened = openPopups();
        const ref = React.createRef<LayoutHandle>();
        // Rows of cells above a notes panel in the same column, filled in order
        const grid = {
            kind: "column" as const,
            children: [
                {
                    kind: "row" as const,
                    children: [
                        { kind: "leaf" as const, tabs: ["@1-1"] },
                        { kind: "leaf" as const, tabs: ["@1-2"] },
                    ],
                },
                { kind: "row" as const, children: [{ kind: "leaf" as const, tabs: ["@2-1"] }] },
                { kind: "leaf" as const, tabs: ["notes"] },
            ],
        };
        const cells = (names: string[]) => [
            <Panel key="notes" name="notes">
                <div>notes content</div>
            </Panel>,
            ...names.map((name, idx) => (
                <Panel key={name} name={name} place={{ where: "last-tab", of: ["@1-1", "@1-2", "@2-1"][idx] }}>
                    <div>{name} content</div>
                </Panel>
            )),
        ];
        const { container, rerender } = render(
            <Layout ref={ref} defaultConfig={grid}>
                {cells(["CT 1"])}
            </Layout>,
        );
        act(() => ref.current!.popOut("CT 1", "panel"));
        rerender(
            <Layout ref={ref} defaultConfig={grid}>
                {cells(["CT 1", "CT 2", "CT 3"])}
            </Layout>,
        );
        expect(tabsOf(opened[0].document)).toEqual(["CT 1", "CT 2", "CT 3"]);
        expect(tabsOf(container)).toEqual(["notes"]);
    });

});

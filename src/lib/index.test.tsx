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

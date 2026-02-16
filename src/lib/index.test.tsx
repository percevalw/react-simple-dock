import React from "react";
import { render, screen } from "@testing-library/react";
import { Layout, Panel } from "./index";

jest.mock("react-dnd", () => {
    const React = require("react");
    return {
        DndProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
        useDrag: () => [{}, () => null],
        useDrop: () => [{}, () => null],
        useDragDropManager: () => ({
            getMonitor: () => ({
                subscribeToStateChange: () => () => null,
                subscribeToOffsetChange: () => () => null,
                getItemType: () => null,
                isDragging: () => false,
                getItem: () => null,
                getClientOffset: () => null,
            }),
        }),
    };
});

jest.mock("react-dnd-html5-backend", () => ({
    HTML5Backend: {},
}));

describe("Layout virtual anchors", () => {
    it("does not render anchor tabs", () => {
        render(
            <Layout wrapDnd={false} defaultConfig={{ kind: "leaf", tabs: ["panel-1", "@anchor-1"] }}>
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
                wrapDnd={false}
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

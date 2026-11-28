import React from "react";
import { render, screen } from "@testing-library/react";
import { Layout, Panel } from "./index";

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

import React, { useEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { Layout, LayoutHandle, Panel } from "../lib";
import logo from "./logo.svg";

const CloseButton = (props: any) => (
    <button {...props} className="close-button">
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#999"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <circle cx="12" cy="12" r="10" fill="#fafafa"/>
            <line x1="8" y1="8" x2="16" y2="16"/>
            <line x1="16" y1="8" x2="8" y2="16"/>
        </svg>
    </button>
);

const DEFAULT_CONFIG = {
    kind: "row",
    size: 100,
    children: [
        {
            kind: "column",
            size: 50,
            children: [
                { kind: "leaf", tabs: ["panel-1", "@anchor-1"], tabIndex: 0, size: 40 },
                { kind: "leaf", tabs: ["panel-2"], tabIndex: 0, size: 30 },
                { kind: "leaf", tabs: ["panel-3"], tabIndex: 0, size: 30 },
            ],
        },
        { kind: "leaf", tabs: ["panel-4", "panel-5"], tabIndex: 0, size: 50 },
    ],
};

const WHERE_OPTIONS = ["before-tab", "after-tab", "first-tab", "last-tab", "left", "right", "top", "bottom"] as const;
type PlaceWhere = (typeof WHERE_OPTIONS)[number];

type DemoPanel = {
    name: string;
    place?: {
        where: PlaceWhere;
        of: string;
    };
};

const App = () => {
    const [panels, setPanels] = useState<DemoPanel[]>([
        { name: "panel-1" },
        { name: "panel-2" },
        { name: "panel-3" },
        { name: "panel-4" },
        { name: "panel-5" },
    ]);
    const nextPanelId = useRef(6);
    const [selectedWhere, setSelectedWhere] = useState<PlaceWhere>("after-tab");
    const [selectedOf, setSelectedOf] = useState("@anchor-1");
    // The status line shows what the layout reports through its callbacks, and the toggle button uses its ref
    const dock = useRef<LayoutHandle>(null);
    const [collapsed, setCollapsed] = useState<string[]>([]);
    const [poppedOut, setPoppedOut] = useState<string[]>([]);
    const [focused, setFocused] = useState<string | null>(null);

    const keyOptions = useMemo(() => {
        const seen = new Set<string>();
        return ["@anchor-1", ...panels.map((panel) => panel.name)].filter((name) => {
            if (seen.has(name)) return false;
            seen.add(name);
            return true;
        });
    }, [panels]);

    useEffect(() => {
        if (!keyOptions.includes(selectedOf)) {
            setSelectedOf(keyOptions[0]);
        }
    }, [keyOptions, selectedOf]);

    const handleAddPanel = () => {
        const name = `panel-${nextPanelId.current}`;
        nextPanelId.current += 1;
        setPanels((previous) => [
            ...previous,
            {
                name,
                place: {
                    where: selectedWhere,
                    of: selectedOf,
                },
            },
        ]);
    };

    const handleClosePanel = (name: string) => {
        setPanels((previous) => previous.filter((panel) => panel.name !== name));
    };

    return (
        <div className="demo-root">
            <div className="top-bar">
                <button type="button" onClick={handleAddPanel} className="add-view-button">
                    Add a new view
                </button>
                <label className="top-bar-field">
                    <span>at</span>
                    <select
                        value={selectedWhere}
                        onChange={(event) => setSelectedWhere(event.target.value as PlaceWhere)}
                    >
                        {WHERE_OPTIONS.map((where) => (
                            <option key={where} value={where}>
                                {where}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="top-bar-field">
                    <span>of</span>
                    <select value={selectedOf} onChange={(event) => setSelectedOf(event.target.value)}>
                        {keyOptions.map((key) => (
                            <option key={key} value={key}>
                                {key}
                            </option>
                        ))}
                    </select>
                </label>
                <button
                    type="button"
                    onClick={() => dock.current!.toggleCollapse("panel-3")}
                    className="add-view-button"
                >
                    Toggle panel-3
                </button>
                <span className="dock-state">
                    collapsed: {collapsed.join(", ") || "none"} | popped out: {poppedOut.join(", ") || "none"} |
                    focused: {focused || "none"}
                </span>
            </div>
            <div className="layout-host">
                <Layout
                    /* optional initial layout config */
                    defaultConfig={DEFAULT_CONFIG as any}
                    ref={dock}
                    onCollapsedChange={setCollapsed}
                    onPoppedOutChange={setPoppedOut}
                    onFocusedChange={setFocused}
                >
                    {panels.map((panel) => (
                        <Panel
                            key={panel.name}
                            name={panel.name}
                            place={panel.place}
                            header={
                                <span className={"custom-header"}>
                                    <span>{panel.name === "panel-2" ? <i>{panel.name}</i> : panel.name} </span>
                                    <CloseButton onClick={() => handleClosePanel(panel.name)} />
                                </span>
                            }
                        >
                            <div style={{ background: "white", width: "100%", height: "100%" }}>
                                <img src={logo} className="App-logo" alt="logo" />
                            </div>
                        </Panel>
                    ))}
                </Layout>
            </div>
        </div>
    );
};

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<App />);

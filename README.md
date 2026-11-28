# React-Simple-Dock

[![PyPI - pret-simple-dock](https://img.shields.io/pypi/v/pret-simple-dock?style=flat-square&color=blue)](https://pypi.org/project/pret-simple-dock/)
[![npm - react-simple-dock](https://img.shields.io/npm/v/react-simple-dock?style=flat-square&color=blue)](https://www.npmjs.com/package/react-simple-dock)
[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/percevalw/react-simple-dock/test.yml?style=flat-square)](https://github.com/percevalw/react-simple-dock/actions/workflows/test.yml)

A set of React components to create a dockable interface, allowing to arrange and resize tabs, collapse panels in
place and move them to new windows.

## Installation of the javascript package

```bash
npm install react-simple-dock
```

## Installation of the PRET python package

```bash
pip install pret-simple-dock
```

## Demo

[![Edit react-simple-dock](https://codesandbox.io/static/img/play-codesandbox.svg)](https://codesandbox.io/p/sandbox/zwgwp3)

## Usage

```tsx
import React, { useRef, useState } from "react";
import ReactDOM from "react-dom";
import { Layout, LayoutHandle, Panel } from "react-simple-dock";

const DEFAULT_CONFIG = {
    kind: "row",
    size: 100,
    children: [
        {
            kind: "column",
            size: 50,
            children: [
                { kind: "leaf", tabs: ["Panel 1"], tabIndex: 0, size: 50 },
                { kind: "leaf", tabs: ["Panel 2"], tabIndex: 0, size: 50 },
            ],
        },
        { kind: "leaf", tabs: ["Panel 3"], tabIndex: 0, size: 50 },
    ],
};

const App = () => {
    const dock = useRef<LayoutHandle>(null);
    const [collapsed, setCollapsed] = useState(["Panel 2"]);
    return (
        <div style={{ background: "#bdbdbd", width: "100vw", height: "100vh" }}>
            <button onClick={() => dock.current!.popOut("Panel 3")}>Open Panel 3 in a new window</button>
            <Layout
                ref={dock}
                /* optional initial layout config */
                defaultConfig={DEFAULT_CONFIG}
                /* optional, also poppedOut and focused */
                collapsed={collapsed}
                onCollapsedChange={setCollapsed}
            >
                <Panel key="Panel 1">
                    <p>Content 1</p>
                </Panel>
                <Panel key="Panel 2" header={<i>Italic title</i>}>
                    <p>Content 2</p>
                </Panel>
                <Panel key="Panel 3">
                    <p>Content 3</p>
                </Panel>
            </Layout>
        </div>
    );
};

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<App />);
```

## Dynamic tab placement

When children are added/removed dynamically, `Layout` now preserves user-arranged layout and applies `place` only
when a panel appears for the first time in the current layout.

```tsx
<Layout
    defaultConfig={{
        kind: "row",
        children: [
            { kind: "leaf", tabs: ["Panel 1", "@anchor-1"] },
            { kind: "leaf", tabs: ["Panel 2"] },
        ],
    }}
>
    <Panel key="Panel 1">...</Panel>
    <Panel key="Panel 2">...</Panel>

    {/* Insert into the same tab list */}
    <Panel key="Panel 3" place={{ where: "after-tab", of: "Panel 1" }}>
        ...
    </Panel>

    {/* Insert as a sibling leaf around the target leaf */}
    <Panel key="Panel 4" place={{ where: "right", of: "@anchor-1" }}>
        ...
    </Panel>
</Layout>
```

- `where` supports: `before-tab`, `after-tab`, `first-tab`, `last-tab`, `left`, `right`, `top`, `bottom`.
- `of` references panel keys (or anchor tabs in `defaultConfig`, such as `@anchor-1`).
- If `of` is missing, placement falls back to the first tab currently present in the layout.
- Tabs prefixed with `@` are treated as virtual anchors: preserved for placement, but never rendered as visible tabs or leaves.

## Development

### Installation

Clone the repository:

```bash
git clone https://github.com/percevalw/react-simple-dock.git
cd react-simple-dock
```

Install the dependencies:

```bash
yarn install
```

Make your changes and run the demo:

```bash
yarn start
```

### Build the javascript library

To build the javascript library:

```bash
yarn build:lib
```

### Build the PRET python package

Ensure `pret` is installed.

```bash
pip install pret
```

If you have changed the signature of the components, you will need to update the python stubs.

```bash
pret stub . SimpleDock pret_simple_dock/__init__.py
```

To build the python library and make it available in your environment:

```bash
pip install .
```

### Release

Run the **Prepare Release PR** workflow with a version or a bump, and merge the PR it opens to publish
`pret-simple-dock` on PyPI and `react-simple-dock` on npm. This needs a `RELEASE_PAT` secret and `release.yml` as
trusted publisher on PyPI and npm. Each pushed branch also gets its builds on a `branch-<name>` pre-release.

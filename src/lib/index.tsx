import React, { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";
import "./index.css";
import {
    LayoutConfig,
    LayoutHandle,
    LeafLayoutConfig,
    PanelProps,
    PanelPlacement,
    PopOutScope,
    Zone,
    DefaultLeafConfig,
    DefaultContainerConfig,
    DefaultLayoutConfig,
} from "./types";
import {
    attachNode,
    countExpandedLeaves,
    detachNode,
    filterPanels,
    findLeafPathByTab,
    getCollapsedTabs,
    getLayoutTabs,
    getNodeAtPath,
    getRenderableTabs,
    insertPanel,
    isAnchorTab,
    isCollapsedConfig,
    isRenderableConfig,
    mapLeaves,
    movePanel,
} from "./utils";

export type { LayoutHandle, PopOutScope } from "./types";

type Axis = "row" | "column";

type Leaves = { [key: string]: { element: React.ReactNode; header?: React.ReactNode } };

/**
 * Tab being dragged. Since the popup windows are rendered by the script of the main window, this state is shared by
 * all the windows of a layout, which lets a tab dragged from one window drop in another one.
 */
type DragState = {
    name: string;
    handle: HTMLDivElement;
    // Size of the tab along its tab bar, ie its height when it comes from a vertical strip
    length: number;
    // Drop zones of each window, computed when the drag first enters it
    zones: Map<Document, Zone[]>;
    // Zone under the pointer, used by the drop, and the tab placeholder and overlay that show it
    zone: Zone | null;
    placeholder: HTMLDivElement | null;
    overlay: HTMLDivElement | null;
};

/**
 * A popup window: the config of its panels, and where they go back in the main window when it closes
 */
type Popup = { id: string; config: LayoutConfig; place: PanelPlacement | null };

/**
 * Values the Layout shares with all its windows: the panel contents, the DOM element of each rendered config (read by
 * resizing and by the drop zones), the dragged tab, the focused tab, and the actions triggered from the tab headers
 * and from their right-click menu
 */
type LayoutShared = {
    leaves: Leaves;
    panelElements: Map<LayoutConfig, HTMLDivElement>;
    drag: React.MutableRefObject<DragState | null>;
    focused: string | null;
    setFocused: (name: string) => void;
    select: (name: string) => void;
    toggleCollapse: (name: string) => void;
    popOut: (name: string, scope: PopOutScope) => void;
    dockBack: (popupId: string) => void;
    onDrop: (zone: Zone, name: string) => void;
};

/**
 * Values read by the panels of a window: the shared values of the Layout, the root config of the window, the id of
 * its popup (undefined in the main window) and the opening of the right-click menu of a tab in this window
 */
const DockContext = React.createContext<
    LayoutShared & {
        root: LayoutConfig;
        popupId?: string;
        openMenu: (e: React.MouseEvent, name: string) => void;
    }
>(null as any);

const emptyLeaf = (): LeafLayoutConfig => ({ kind: "leaf", tabs: [], tabIndex: 0, size: 100 });

// A panel can collapse when it has siblings, and when it is not the last expanded panel of its window, since the
// strips would otherwise float in an empty layout
const isCollapsible = (root: LayoutConfig, leaf: LeafLayoutConfig) =>
    leaf !== root && (!!leaf.collapsed || countExpandedLeaves(root) > 1);

/**
 * Runs `effect` with `value` when the content of `value` changes, used to apply the props given by the app and to call
 * its callbacks when the user changes the layout. With `initial`, the first value runs the effect too.
 */
const useValueEffect = <T,>(value: T, effect: (value: T) => void, initial: boolean) => {
    const key = JSON.stringify(value);
    const last = useRef(initial ? undefined : key);
    useEffect(() => {
        if (last.current === key) return;
        last.current = key;
        effect(value);
    });
};

// Text given to insertRule for each style sheet, copied into the popups. Chrome reads back a rule whose shorthand
// uses var() and is then partly overridden as empty longhands, e.g. the Joy button rule `border: var(--w) solid;
// border-color: ...` becomes `border-top-style: ; ...` in its cssText, so copying the cssText loses its border. Since
// CSS-in-JS libraries like emotion (used by Joy) add their rules with insertRule, we keep the text they give.
const insertedRules = new WeakMap<CSSStyleSheet, string[]>();
if (typeof CSSStyleSheet !== "undefined") {
    const { insertRule, deleteRule } = CSSStyleSheet.prototype;
    CSSStyleSheet.prototype.insertRule = function (this: CSSStyleSheet, rule: string, index?: number) {
        // The rules added before this script loaded can only be read back from their cssText
        const texts = insertedRules.get(this) || Array.from(this.cssRules, (existing) => existing.cssText);
        const inserted = insertRule.call(this, rule, index);
        texts.splice(inserted, 0, rule);
        insertedRules.set(this, texts);
        return inserted;
    };
    CSSStyleSheet.prototype.deleteRule = function (this: CSSStyleSheet, index: number) {
        deleteRule.call(this, index);
        insertedRules.get(this)?.splice(index, 1);
    };
}

// Type of the drag data, so that other drop targets of the page ignore our tabs
const DRAG_TYPE = "application/x-react-simple-dock-tab";

// Stroke paths (24x24 view box) of the subtle icons that end each panel header
const ICON_PATHS = {
    collapse: "M5 12h14",
    expand: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
    popOut: "M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
    dockBack: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3",
};

const HeaderAction = ({
    icon,
    title,
    onClick,
}: {
    icon: keyof typeof ICON_PATHS;
    title: string;
    onClick: () => void;
}) => (
    <button
        type="button"
        className={`tab-action tab-action__${icon}`}
        title={title}
        aria-label={title}
        onClick={(e) => {
            e.stopPropagation();
            onClick();
        }}
    >
        <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={ICON_PATHS[icon]} />
        </svg>
    </button>
);

const isMobileDevice = (): boolean => {
    if (typeof window === "undefined" || typeof navigator === "undefined") return false;
    return /Mobi|Android|iPhone|iPad|iPod|Windows Phone|IEMobile|Opera Mini/i.test(navigator.userAgent || "");
};

const getPanelElementMaxHeaderHeight = (config: LayoutConfig, panelElements: Map<LayoutConfig, HTMLDivElement>) => {
    // If we have a leaf, then the header height is the tab header height.
    if (config.kind === "leaf") {
        const element = panelElements.get(config);
        if (!element) {
            return 0;
        }
        return ((element.children[0] as any)?.offsetHeight as number) || 0;
    }
    // If we have a row, then the header height is the max of each child's max header height
    else if (config.kind === "row") {
        return Math.max(...config.children.map((c) => getPanelElementMaxHeaderHeight(c, panelElements)));
    }
    // If we have a column, then the header height is the sum of each child's max header height
    else {
        return config.children.reduce((a, b) => a + getPanelElementMaxHeaderHeight(b, panelElements), 0);
    }
};

function normalizeConfig(
    config: DefaultLayoutConfig,
    siblingsCount: number,
    depth = 0,
    default_kind: "row" | "column" = depth % 2 === 0 ? "row" : "column",
): LayoutConfig {
    if (typeof config === "string") {
        config = { tabs: [config] } as DefaultLeafConfig;
    }
    if (Array.isArray(config)) {
        config = { children: config } as DefaultContainerConfig;
    }
    // Leaf panel if tabs provided
    if ((config as DefaultLeafConfig).tabs) {
        const leaf = config as DefaultLeafConfig;
        const tabIndex = typeof leaf.tabIndex === "number" ? leaf.tabIndex : 0;
        const size = typeof leaf.size === "number" ? leaf.size : 100 / siblingsCount;
        return { kind: "leaf", tabs: leaf.tabs, tabIndex, size, collapsed: leaf.collapsed, nesting: leaf.nesting };
    }
    const container = config as DefaultContainerConfig;
    const kind = container.kind || default_kind;
    const size = typeof container.size === "number" ? container.size : 100 / siblingsCount;
    const children = container.children.map((child) =>
        normalizeConfig(child, container.children.length, depth + 1, kind === "row" ? "column" : "row"),
    );
    return { kind, children, size, nesting: container.nesting };
}

const getPanelName = (panel: React.ReactElement<PanelProps>, index: number) =>
    panel.props.name || (panel.key !== null ? panel.key.toString().slice(2) : `unnamed-${index}`);

const getFirstRenderableTab = (config: LayoutConfig): string | null => {
    if (config.kind === "leaf") {
        return getRenderableTabs(config.tabs)[0] || null;
    }
    const firstRenderableChild = config.children.find((child) => isRenderableConfig(child));
    if (!firstRenderableChild) {
        return null;
    }
    return getFirstRenderableTab(firstRenderableChild);
};

const getLastRenderableTab = (config: LayoutConfig): string | null => {
    if (config.kind === "leaf") {
        const tabs = getRenderableTabs(config.tabs);
        return tabs[tabs.length - 1] || null;
    }
    const children = config.children.filter((child) => isRenderableConfig(child));
    if (!children.length) {
        return null;
    }
    return getLastRenderableTab(children[children.length - 1]);
};

const getRenderableTabCount = (config: LayoutConfig): number => {
    if (config.kind === "leaf") {
        return getRenderableTabs(config.tabs).length;
    }
    return config.children.reduce((count, child) => count + getRenderableTabCount(child), 0);
};

// Puts back the dragged tab and hides what showed the drop, after a drop or a drag cancelled with Escape
const endDrag = (drag: React.MutableRefObject<DragState | null>) => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    state.handle.style.display = "";
    const before = state.handle.previousSibling as HTMLDivElement | null;
    if (before) before.style.blockSize = "";
    if (state.placeholder) state.placeholder.style.inlineSize = "0px";
    if (state.overlay) state.overlay.style.display = "none";
};

/**
 * Tab of a header, which selects its panel on click and can be dragged with the native drag and drop of the browser
 * to any window of the layout
 */
const TabHandle = ({
    name,
    visible,
    onClick,
    children,
}: {
    name: string;
    visible: boolean;
    onClick: (name: string) => void;
    children: React.ReactNode;
}) => {
    const { drag, openMenu } = useContext(DockContext);
    const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
        const handle = e.currentTarget;
        const before = handle.previousSibling as HTMLDivElement;
        const after = handle.nextSibling as HTMLDivElement;
        const vertical = getComputedStyle(handle).writingMode.startsWith("vertical");
        e.dataTransfer.setData(DRAG_TYPE, name);
        e.dataTransfer.effectAllowed = "move";
        const state: DragState = {
            name,
            handle,
            length: vertical ? handle.offsetHeight : handle.offsetWidth,
            zones: new Map(),
            zone: null,
            placeholder: after,
            overlay: null,
        };
        drag.current = state;
        // The browser takes the drag image after this event, so we hide the tab on the next tick, while its
        // placeholders keep the header height and the room of the tab until the pointer moves to a zone
        setTimeout(() => {
            if (drag.current !== state) return;
            before.style.blockSize = `${vertical ? handle.offsetWidth : handle.offsetHeight}px`;
            if (state.placeholder === after) after.style.inlineSize = `${state.length}px`;
            handle.style.display = "none";
        }, 0);
    };
    return (
        <div
            className={`tab-handle tab-handle__${visible ? "visible" : "hidden"}`}
            draggable
            onDragStart={handleDragStart}
            onDragEnd={() => endDrag(drag)}
            onClick={() => onClick(name)}
            onContextMenu={(e) => openMenu(e, name)}
        >
            {children}
        </div>
    );
};

/**
 * Tab bar of a leaf, followed by the icons of the panel actions (collapse, and pop out or dock back). When the leaf
 * is collapsed, this bar is the whole panel (a vertical strip in a row) and clicking a tab expands the panel on that
 * tab.
 */
const TabHeader = ({ config }: { config: LeafLayoutConfig }) => {
    const { leaves, root, select, toggleCollapse, popOut, dockBack, popupId } = useContext(DockContext);
    const renderableTabs = getRenderableTabs(config.tabs);
    const selectedTab = config.tabs[config.tabIndex];
    return (
        <div className="tab-header-wrapper">
            <div className="tab-header-row">
                <div className="tab-header">
                    {renderableTabs
                        .map((tab) => [
                            <div
                                key={`${tab}-placeholder`}
                                className="tab-placeholder"
                                style={{ inlineSize: "0px" }}
                                data-panel-name={tab}
                            />,
                            <TabHandle key={tab} name={tab} visible={selectedTab === tab} onClick={select}>
                                {leaves[tab]?.header || tab}
                            </TabHandle>,
                        ])
                        .flat()}
                    <div className="tab-placeholder" />
                </div>
                <div className="tab-actions">
                    {isCollapsible(root, config) && (
                        <HeaderAction
                            icon={config.collapsed ? "expand" : "collapse"}
                            title={config.collapsed ? "Expand panel" : "Collapse panel"}
                            onClick={() => toggleCollapse(renderableTabs[0])}
                        />
                    )}
                    {popupId === undefined ? (
                        <HeaderAction
                            icon="popOut"
                            title="Open in a new window"
                            onClick={() => popOut(renderableTabs[0], "panel")}
                        />
                    ) : (
                        <HeaderAction
                            icon="dockBack"
                            title="Move back to the main window"
                            onClick={() => dockBack(popupId)}
                        />
                    )}
                </div>
            </div>
            {!config.collapsed && (
                <>
                    <div className="tab-header-border" />
                    <div className="tab-header-bottom" />
                </>
            )}
        </div>
    );
};

/**
 * Renders a config node: a leaf with its tab header and active tab, or a row/column grid of its children separated
 * by resize borders.
 *
 * `axis` is the direction of the parent container, the one along which a collapsed panel shrinks into a strip. It is
 * undefined for the root of a window, which cannot collapse. Inside a container whose panels are all collapsed, the
 * container itself is a strip of its parent, so its children inherit the parent axis and share the strip evenly.
 */
const NestedPanel = React.memo(({ config, axis }: { config: LayoutConfig; axis?: Axis }) => {
    const { leaves, panelElements, focused, setFocused } = useContext(DockContext);
    const panelRef = useRef<HTMLDivElement>(null);
    const panelContentRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        panelElements.set(config, panelRef.current!);
        return () => {
            panelElements.delete(config);
        };
    }, [config]);

    if (config.kind === "leaf") {
        const selected = config.tabs[config.tabIndex];
        const activeTab =
            selected && !isAnchorTab(selected) && leaves[selected]
                ? selected
                : getRenderableTabs(config.tabs).find((tab) => leaves[tab]) || null;
        // A click or a keyboard focus in the content of the panel focuses its active tab, a click on a tab focuses
        // it by selecting it, while the action icons of the header leave the focus alone
        const handleFocus = (e: React.SyntheticEvent) => {
            if (activeTab && !(e.target as Element).closest(".tab-header-row")) setFocused(activeTab);
        };
        return (
            <div
                className={`leaf panel${config.collapsed ? ` collapsed collapsed-${axis}` : ""}${
                    activeTab !== null && activeTab === focused ? " focused" : ""
                }`}
                ref={panelRef}
                onMouseDownCapture={handleFocus}
                onFocusCapture={handleFocus}
            >
                {getRenderableTabs(config.tabs).length > 0 ? <TabHeader config={config} /> : null}
                {/* The content stays mounted while collapsed so that it keeps its state */}
                <div className="panel-content" style={config.collapsed ? { display: "none" } : undefined}>
                    {activeTab ? (
                        <div key={activeTab}>{leaves[activeTab].element}</div>
                    ) : (
                        <div style={{ width: "100%", height: "100%" }} />
                    )}
                </div>
            </div>
        );
    }

    const children = config.children.filter((child) => isRenderableConfig(child));
    const stripAxis = axis !== undefined && isCollapsedConfig(config) ? axis : undefined;
    const horizontal = config.kind === "row";

    // Expanded panels share the space by their size, collapsed ones take the size of their strip
    const makeStyle = () => {
        const tracks = children
            .map((child) => (stripAxis ? "1fr" : isCollapsedConfig(child) ? "max-content" : `${child.size}fr`))
            .join(" 7px ");
        return horizontal ? { gridTemplateColumns: tracks } : { gridTemplateRows: tracks };
    };

    // The border after child `idx` resizes the closest expanded panels on each side, so that a collapsed panel
    // between two expanded ones keeps its strip while the user resizes its neighbors
    const getResizedPair = (idx: number) => {
        const before = children
            .slice(0, idx + 1)
            .reverse()
            .find((child) => !isCollapsedConfig(child));
        const after = children.slice(idx + 1).find((child) => !isCollapsedConfig(child));
        return stripAxis || !before || !after ? null : [before, after];
    };

    const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>, idx: number) => {
        const pair = getResizedPair(idx);
        if (!pair) return;
        e.preventDefault();
        const [before, after] = pair;
        const getPixelSize = (child: LayoutConfig) => {
            const rect = panelElements.get(child)!.getBoundingClientRect();
            return horizontal ? rect.width : rect.height;
        };
        const start = horizontal ? e.clientX : e.clientY;
        const startBefore = getPixelSize(before);
        const pairPixels = startBefore + getPixelSize(after);
        const pairSize = before.size + after.size;
        if (pairPixels <= 0) return;
        // In a column, both panels keep at least the height of their tab headers
        const minBefore = horizontal ? 0 : getPanelElementMaxHeaderHeight(before, panelElements);
        const minAfter = horizontal ? 0 : getPanelElementMaxHeaderHeight(after, panelElements);

        // Since fr tracks split the free space by their ratio, the pair keeps its total size and only the
        // ratio between the two panels changes
        const handleMouseMove = (event: MouseEvent) => {
            event.preventDefault();
            const position = horizontal ? event.clientX : event.clientY;
            const pixels = Math.max(minBefore, Math.min(pairPixels - minAfter, startBefore + position - start));
            before.size = (pairSize * pixels) / pairPixels;
            after.size = pairSize - before.size;
            Object.assign(panelContentRef.current!.style, makeStyle());
        };
        // The listeners go on the document of the border, which may be another window than the main one
        const doc = e.currentTarget.ownerDocument;
        const handleMouseUp = () => {
            doc.removeEventListener("mousemove", handleMouseMove);
            doc.removeEventListener("mouseup", handleMouseUp);
        };
        doc.addEventListener("mousemove", handleMouseMove);
        doc.addEventListener("mouseup", handleMouseUp);
    };

    return (
        <div className={`${config.kind} panel${stripAxis ? ` collapsed collapsed-${stripAxis}` : ""}`} ref={panelRef}>
            <div className="panel-content" ref={panelContentRef} style={makeStyle()}>
                {children.map((child, i) => (
                    <React.Fragment key={config.children.indexOf(child)}>
                        {i > 0 && (
                            <div
                                className={`resize-border ${horizontal ? "right" : "bottom"}${
                                    getResizedPair(i - 1) ? "" : " disabled"
                                }`}
                                onMouseDown={(e) => handleMouseDown(e, i - 1)}
                            />
                        )}
                        <NestedPanel config={child} axis={stripAxis || config.kind} />
                    </React.Fragment>
                ))}
            </div>
        </div>
    );
});

/**
 * Drop zones of the panels of one window for the dragged tab `name`, as rectangles in the coordinates of this window:
 * the four halves and the tab bar of each expanded leaf, and the outer sides of the rows, columns and of the root
 */
const getZones = (
    panelElements: Map<LayoutConfig, HTMLDivElement>,
    doc: Document,
    root: LayoutConfig,
    name: string,
): Zone[] => {
    const zones: Zone[] = [];
    for (const [config, element] of panelElements.entries()) {
        if (element.ownerDocument !== doc) {
            continue;
        }
        const { left, top, width, height } = element.getBoundingClientRect();
        const pushZone = (index: Zone["index"], left: number, top: number, width: number, height: number) => {
            zones.push({ rect: { left, top, width, height }, config, index, element });
        };
        if (config.kind === "leaf") {
            // A collapsed strip only takes tabs in its tab list, which is the whole strip
            if (config.collapsed) {
                pushZone("TAB", left, top, width, height);
                continue;
            }
            const renderableTabs = getRenderableTabs(config.tabs);
            if (!(renderableTabs.length === 1 && renderableTabs[0] === name)) {
                pushZone("TOP", left, top, width, height / 2);
                pushZone("BOTTOM", left, top + height / 2, width, height / 2);
                pushZone("LEFT", left, top, width / 2, height);
                pushZone("RIGHT", left + width / 2, top, width / 2, height);
            }
            // Only allow center zone if it's for the panel to stay at the same spot.
            // Indeed, it was confusing since it appears like it's going to create
            // a new panel, when in reality it just creates a new tab in the target panel.
            else {
                pushZone("CENTER", left, top, width, height);
            }
            pushZone("TAB", left, top, width, (element.children[0] as HTMLElement).offsetHeight);
        } else {
            const renderableChildren = config.children.filter((child) => isRenderableConfig(child));
            if (!renderableChildren.length) {
                continue;
            }
            const firstChild = renderableChildren[0];
            const lastChild = renderableChildren[renderableChildren.length - 1];
            const firstTab = getFirstRenderableTab(firstChild);
            const lastTab = getLastRenderableTab(lastChild);
            const firstTabCount = getRenderableTabCount(firstChild);
            const lastTabCount = getRenderableTabCount(lastChild);
            if (config.kind === "row" || config === root) {
                const zoneWidth = width / (config.kind === "row" ? renderableChildren.length + 1 : 2);
                // check that the dragged item is not the last item in the row and a single tab
                if (config === root || lastTabCount > 1 || lastTab !== name) {
                    pushZone("RIGHT", left + width - zoneWidth, top, zoneWidth, height);
                }
                if (config === root || firstTabCount > 1 || firstTab !== name) {
                    pushZone("LEFT", left, top, zoneWidth, height);
                }
            }
            if (config.kind === "column" || config === root) {
                const zoneHeight = height / (config.kind === "column" ? renderableChildren.length + 1 : 2);
                if (config === root || lastTabCount > 1 || lastTab !== name) {
                    pushZone("BOTTOM", left, top + height - zoneHeight, width, zoneHeight);
                }
                if (config === root || firstTabCount > 1 || firstTab !== name) {
                    pushZone("TOP", left, top, width, zoneHeight);
                }
            }
        }
    }
    return zones;
};

/**
 * Content of one window of the layout (the main one or a popup): its panels, and the overlay that shows where a
 * dragged tab would land. The drag events of the window go through its container, whichever window the drag comes
 * from.
 */
const DockWindow = ({
    shared,
    root,
    popupId,
    containerRef: outerRef,
}: {
    shared: LayoutShared;
    root: LayoutConfig;
    popupId?: string;
    containerRef?: React.MutableRefObject<HTMLDivElement | null>;
}) => {
    const { drag, panelElements, onDrop } = shared;
    // The Layout reads the container of the main window, whose ancestors popups rebuild
    const ownRef = useRef<HTMLDivElement | null>(null);
    const containerRef = outerRef || ownRef;
    const overlayRef = useRef<HTMLDivElement>(null);

    const handleDragOver = (e: React.DragEvent) => {
        const state = drag.current;
        // We leave the other drags alone, e.g. a file dragged from the desktop
        if (!state) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const container = containerRef.current!;
        const doc = container.ownerDocument;
        if (!state.zones.has(doc)) {
            // An empty window (e.g. the main one once all its panels are popped out) takes the tab as a whole
            const { left, top, width, height } = container.getBoundingClientRect();
            state.zones.set(
                doc,
                isRenderableConfig(root)
                    ? getZones(panelElements, doc, root, state.name)
                    : [{ rect: { left, top, width, height }, config: root, index: "CENTER", element: container }],
            );
        }
        const zones = state.zones.get(doc)!;
        if (!zones.length) return;

        // A tab bar wins when the pointer is on it or close to it, otherwise the zone with the closest center wins. The
        // tab bar of a vertical strip runs from top to bottom, so we measure the closeness on x there.
        const { clientX: x, clientY: y } = e;
        const isVertical = (zone: Zone) => zone.element.classList.contains("collapsed-row");
        const zone = zones
            .map((zone) => {
                const { left, top, width, height } = zone.rect;
                if (zone.index === "TAB" && isVertical(zone)) {
                    const near = y > top && y < top + height && x > left - width && x < left + width * 2;
                    return { ...zone, distance: near ? -100000 + Math.abs(left + width / 2 - x) : 100000 };
                }
                if (zone.index === "TAB") {
                    const near = x > left && x < left + width && y > top - height && y < top + height * 2;
                    return { ...zone, distance: near ? -100000 + Math.abs(top - y) : 100000 };
                }
                return { ...zone, distance: Math.hypot(left + width / 2 - x, top + height / 2 - y) };
            })
            .sort((a, b) => a.distance - b.distance)[0];
        state.zone = zone;

        const overlay = overlayRef.current!;
        const origin = container.getBoundingClientRect();
        // The overlay jumps to its first zone, then slides between zones
        overlay.style.transitionDuration = overlay.style.display === "block" ? "0.1s" : "0s";
        Object.assign(overlay.style, {
            display: "block",
            left: `${zone.rect.left - origin.left}px`,
            top: `${zone.rect.top - origin.top}px`,
            width: `${zone.rect.width}px`,
            height: `${zone.rect.height}px`,
        });
        state.overlay = overlay;

        // In a tab bar, the placeholder closest to the pointer opens to show where the tab would land
        let placeholder: HTMLDivElement | null = null;
        if (zone.index === "TAB") {
            placeholder = Array.from(zone.element.querySelectorAll<HTMLDivElement>(".tab-placeholder"))
                .filter((element) => element.getAttribute("data-panel-name") !== state.name)
                .map((element) => {
                    const rect = element.getBoundingClientRect();
                    const distance = isVertical(zone)
                        ? Math.abs(rect.top + rect.height / 2 - y)
                        : Math.abs(rect.left + rect.width / 2 - x);
                    return { element, distance };
                })
                .sort((a, b) => a.distance - b.distance)[0].element;
            zone.before = placeholder.getAttribute("data-panel-name") || undefined;
            placeholder.style.inlineSize = `${state.length}px`;
        }
        if (state.placeholder && state.placeholder !== placeholder) {
            state.placeholder.style.inlineSize = "0px";
        }
        state.placeholder = placeholder;
    };

    // When the drag leaves the window, we hide its overlay, and the next window shows its own
    const handleDragLeave = (e: React.DragEvent) => {
        const state = drag.current;
        if (!state || containerRef.current!.contains(e.relatedTarget as Node | null)) return;
        overlayRef.current!.style.display = "none";
        if (state.placeholder) state.placeholder.style.inlineSize = "0px";
        state.placeholder = null;
        state.zone = null;
    };

    const handleDrop = (e: React.DragEvent) => {
        const state = drag.current;
        if (!state) return;
        e.preventDefault();
        const zone = state.zone;
        endDrag(drag);
        if (zone) onDrop(zone, state.name);
    };

    // The right-click menu of a tab opens at the pointer, in the window of this tab
    const [menu, setMenu] = useState<{ name: string; left: number; top: number } | null>(null);
    const openMenu = (e: React.MouseEvent, name: string) => {
        e.preventDefault();
        const origin = containerRef.current!.getBoundingClientRect();
        setMenu({ name, left: e.clientX - origin.left, top: e.clientY - origin.top });
    };

    return (
        <DockContext.Provider value={{ ...shared, root, popupId, openMenu }}>
            <div
                className="container"
                ref={containerRef}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
                {isRenderableConfig(root) ? (
                    <NestedPanel config={root} />
                ) : (
                    <div style={{ width: "100%", height: "100%" }} />
                )}
                <div className="tab-handle-overlay" ref={overlayRef} />
                {menu && (
                    <TabMenu
                        name={menu.name}
                        style={{ left: menu.left, top: menu.top }}
                        onClose={() => setMenu(null)}
                    />
                )}
            </div>
        </DockContext.Provider>
    );
};

/**
 * Right-click menu of a tab. It collapses or expands the panel of the tab, and pops out the tab alone, its panel or
 * the row or column that holds this panel, or in a popup, moves the popup back to the main window.
 */
const TabMenu = ({ name, style, onClose }: { name: string; style: React.CSSProperties; onClose: () => void }) => {
    const { root, popupId, toggleCollapse, popOut, dockBack } = useContext(DockContext);
    const menuRef = useRef<HTMLDivElement>(null);

    // A click elsewhere, Escape or leaving the window closes the menu
    useEffect(() => {
        const doc = menuRef.current!.ownerDocument;
        const handleMouseDown = (e: MouseEvent) => {
            if (!menuRef.current!.contains(e.target as Node)) onClose();
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        doc.addEventListener("mousedown", handleMouseDown);
        doc.addEventListener("keydown", handleKeyDown);
        doc.defaultView!.addEventListener("blur", onClose);
        return () => {
            doc.removeEventListener("mousedown", handleMouseDown);
            doc.removeEventListener("keydown", handleKeyDown);
            doc.defaultView!.removeEventListener("blur", onClose);
        };
    }, [onClose]);

    const path = findLeafPathByTab(root, name)!;
    const leaf = getNodeAtPath(root, path) as LeafLayoutConfig;
    const parent = path.length > 0 ? getNodeAtPath(root, path.slice(0, -1)) : null;
    const items: [string, () => void][] = [];
    if (isCollapsible(root, leaf)) {
        items.push([leaf.collapsed ? "Expand panel" : "Collapse panel", () => toggleCollapse(name)]);
    }
    if (popupId !== undefined) {
        items.push(["Move back to the main window", () => dockBack(popupId)]);
    } else {
        if (getRenderableTabs(leaf.tabs).length > 1) {
            items.push(["Open tab in new window", () => popOut(name, "tab")]);
        }
        items.push(["Open panel in new window", () => popOut(name, "panel")]);
        if (parent) {
            items.push([`Open ${parent.kind} in new window`, () => popOut(name, "split")]);
        }
    }
    return (
        <div className="tab-menu" role="menu" ref={menuRef} style={style}>
            {items.map(([label, action]) => (
                <button
                    key={label}
                    type="button"
                    role="menuitem"
                    className="tab-menu-item"
                    onClick={() => {
                        onClose();
                        action();
                    }}
                >
                    {label}
                </button>
            ))}
        </div>
    );
};

/**
 * Renders `children` in a popup window opened by the Layout, through a portal so that the panels keep the React
 * context of the app (e.g. its stores and themes). The popup gets a copy of the style sheets and of the theme
 * attributes of the main window, and of the ancestors of the main layout, and `onClose` runs when the user closes
 * the popup.
 */
const PopupWindow = ({
    win,
    anchor,
    title,
    onClose,
    children,
}: {
    win: Window;
    anchor: HTMLElement | null;
    title: string;
    onClose: () => void;
    children: React.ReactNode;
}) => {
    const [host] = useState(() => {
        // Apps and JupyterLab style the layout through its ancestors, e.g. the font size of an output area or a
        // selector scoped to a viewer class, so we rebuild the ancestors of the main layout (`anchor`) around the
        // popup content, with display: contents so that they draw no box
        let parent = win.document.body;
        const ancestors: HTMLElement[] = [];
        for (let node = anchor?.parentElement; node && node !== document.body; node = node.parentElement) {
            ancestors.unshift(node);
        }
        for (const node of ancestors) {
            const copy = win.document.createElement(node.tagName);
            for (const attr of Array.from(node.attributes)) copy.setAttribute(attr.name, attr.value);
            copy.style.setProperty("display", "contents", "important");
            parent.appendChild(copy);
            parent = copy;
        }
        const host = win.document.createElement("div");
        host.className = "dock-popup";
        win.document.body.style.margin = "0";
        parent.appendChild(host);
        return host;
    });
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        win.document.title = title;
    }, [win, title]);

    useEffect(() => {
        const source = document;
        const target = win.document;
        // We keep one copy per style sheet of the main window and rewrite it when its rules change, which we check by
        // their number for the sheets filled by insertRule, since CSS-in-JS libraries add rules without changing
        // the DOM, and by the text of the other style elements
        const copies = new Map<Node, { node: HTMLElement; key: string }>();
        const syncStyles = () => {
            const owners = new Set<Node>();
            for (const sheet of Array.from(source.styleSheets)) {
                const owner = sheet.ownerNode as HTMLElement;
                owners.add(owner);
                let copy = copies.get(owner);
                if (!copy) {
                    const node = target.createElement(owner.nodeName === "LINK" ? "link" : "style");
                    if (owner.nodeName === "LINK") {
                        node.setAttribute("rel", "stylesheet");
                        node.setAttribute("href", (owner as HTMLLinkElement).href);
                    }
                    target.head.appendChild(node);
                    copy = { node, key: "" };
                    copies.set(owner, copy);
                }
                if (owner.nodeName === "LINK") continue;
                const texts = insertedRules.get(sheet);
                const key = texts ? `${texts.length}` : owner.textContent || `${sheet.cssRules.length}`;
                if (copy.key !== key) {
                    copy.node.textContent = texts
                        ? texts.join("\n")
                        : owner.textContent || Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
                    copy.key = key;
                }
            }
            copies.forEach((copy, owner) => {
                if (!owners.has(owner)) {
                    copy.node.remove();
                    copies.delete(owner);
                }
            });
            // The theme of the page lives in these attributes, e.g. data-theme or data-jp-theme-light in JupyterLab
            for (const [from, to] of [
                [source.documentElement, target.documentElement],
                [source.body, target.body],
            ]) {
                for (const attr of Array.from(from.attributes)) {
                    if (attr.name !== "style") to.setAttribute(attr.name, attr.value);
                }
            }
        };
        syncStyles();
        const observer = new MutationObserver(syncStyles);
        observer.observe(source.head, { childList: true, subtree: true, characterData: true });
        observer.observe(source.documentElement, { attributes: true });
        observer.observe(source.body, { attributes: true });
        const timer = setInterval(syncStyles, 1000);
        const handleClose = () => onCloseRef.current();
        win.addEventListener("pagehide", handleClose);
        return () => {
            observer.disconnect();
            clearInterval(timer);
            win.removeEventListener("pagehide", handleClose);
        };
    }, [win]);

    return ReactDOM.createPortal(children, host);
};

/**
 * A Panel component.
 *
 * This component represents a Panel within the layout.
 *
 * @param props.name The unique identifier of the panel.
 * @param props.header The content to render in the panel header.
 * @param props.children The content to render within the panel.
 */
export const Panel = (props: PanelProps) => {
    return null;
};

/**
 * Main layout component that organizes panels and handles drag and drop.
 *
 * The Layout component takes child panel components, constructs an initial layout configuration,
 * and renders the panel structure using NestedPanel. Panels can be popped out into popup windows,
 * and their tabs dragged between all the windows of the layout.
 *
 * The props `collapsed`, `poppedOut` and `focused` apply when their value changes, and the callbacks
 * `onCollapsedChange`, `onPoppedOutChange` and `onFocusedChange` run when the user changes them, so
 * that an app can keep them in its state. The `ref` gives the methods of `LayoutHandle`.
 *
 * @param children The children `Panel` components to render within the layout.
 * @param defaultConfig The default layout configuration to use.
 * @param collapseTabsOnMobile If true, auto-detect mobile devices and collapse the whole layout into a single tabbed panel.
 * @param collapsed Names of the tabs whose panel is collapsed, the other panels expand.
 * @param poppedOut Names of the tabs shown in popup windows: a panel pops out as a whole when all its tabs are listed,
 * and a popup docks back when none of its tabs is listed. Browsers only open popups during a click.
 * @param focused Name of the tab to select and focus, in its window.
 * @param onCollapsedChange Called with the names of the tabs of the collapsed panels.
 * @param onPoppedOutChange Called with the names of the tabs shown in popup windows.
 * @param onFocusedChange Called with the active tab of the panel the user last clicked in.
 * @returns A React element representing the complete panel layout.
 */
export const Layout = React.forwardRef<
    LayoutHandle,
    {
        children: React.ReactElement<PanelProps>[] | React.ReactElement<PanelProps>;
        defaultConfig?: DefaultLayoutConfig;
        collapseTabsOnMobile?: boolean | string[];
        collapsed?: string[];
        poppedOut?: string[];
        focused?: string | null;
        onCollapsedChange?: (names: string[]) => void;
        onPoppedOutChange?: (names: string[]) => void;
        onFocusedChange?: (name: string | null) => void;
    }
>(function Layout(
    {
        children,
        defaultConfig,
        collapseTabsOnMobile = true,
        collapsed,
        poppedOut,
        focused: focusedProp,
        onCollapsedChange,
        onPoppedOutChange,
        onFocusedChange,
    },
    ref,
) {
    const children_array = React.Children.toArray(children) as React.ReactElement<PanelProps>[];
    const panelDefinitions = children_array.map((panel, i) => ({
        name: getPanelName(panel, i),
        header: panel.props.header,
        element: panel.props.children as any,
        place: panel.props.place as PanelPlacement | undefined,
    }));
    const panelNames = panelDefinitions.map((panel) => panel.name);
    const placementByName = new Map(panelDefinitions.map((panel) => [panel.name, panel.place]));
    const namedChildren = Object.fromEntries(
        panelDefinitions.map((panel) => [
            panel.name,
            {
                element: panel.element,
                header: panel.header,
            },
        ]),
    );
    const panelElements = useRef<Map<LayoutConfig, HTMLDivElement>>(new Map());
    const drag = useRef<DragState | null>(null);
    const popupWindows = useRef<Map<string, Window>>(new Map());
    const mainContainer = useRef<HTMLDivElement | null>(null);
    const [focused, setFocused] = useState<string | null>(null);
    const [dock, setDock] = useState<{ main: LayoutConfig; popups: Popup[] }>(() => {
        const base: LayoutConfig = defaultConfig
            ? normalizeConfig(defaultConfig, children_array.length)
            : {
                  kind: "row",
                  size: 1,
                  children: panelDefinitions.map((panel) => ({
                      kind: "leaf",
                      tabs: [panel.name],
                      tabIndex: 0,
                      size: 100 / children_array.length,
                  })),
              };
        if (collapseTabsOnMobile && isMobileDevice()) {
            // If collapseTabsOnMobile is a list, use the names in the list as the first tabs
            // then complete with the rest of the named children
            const actualTabs = panelNames;
            const tabs = [
                ...(Array.isArray(collapseTabsOnMobile)
                    ? collapseTabsOnMobile.filter((name) => actualTabs.includes(name))
                    : []),
                ...actualTabs.filter(
                    (name) =>
                        !Array.isArray(collapseTabsOnMobile) ||
                        !collapseTabsOnMobile.includes(name),
                ),
            ];
            return { main: { kind: "leaf", tabs: tabs, tabIndex: 0, size: 100 }, popups: [] };
        }
        return { main: base, popups: [] };
    });
    // The actions read and write the latest state through this ref, so that several actions in a row (e.g. popping out
    // the tabs listed in `poppedOut`) each see the change of the previous one
    const dockRef = useRef(dock);
    dockRef.current = dock;
    const commit = (next: { main: LayoutConfig; popups: Popup[] }) => {
        dockRef.current = next;
        setDock(next);
    };

    // Panels removed from the children leave their window, and new panels go at their place in the window holding the
    // tab of that place, by default the main window. A popped out panel keeps a copy of its anchor tabs, so the panels
    // that replace those of a popup go into that popup, which closes only if it still has no panel
    let main = dock.main;
    if (main.kind !== "leaf" || main.tabs.length > 0) {
        main = filterPanels(panelNames, main) || emptyLeaf();
    }
    let popups = dock.popups.flatMap((popup) => {
        const config = filterPanels(panelNames, popup.config);
        if (!config) return [];
        return [config === popup.config ? popup : { ...popup, config }];
    });
    const tabs = [main, ...popups.map((popup) => popup.config)].flatMap(getLayoutTabs);
    panelNames
        .filter((name) => !tabs.includes(name))
        .forEach((name) => {
            const place = placementByName.get(name);
            const idx = place ? popups.findIndex((popup) => getLayoutTabs(popup.config).includes(place.of)) : -1;
            if (idx < 0) {
                main = insertPanel(place, name, main);
            } else {
                popups[idx] = { ...popups[idx], config: insertPanel(place, name, popups[idx].config) };
            }
        });
    popups = popups.filter((popup) => isRenderableConfig(popup.config));
    if (main !== dock.main || popups.length !== dock.popups.length || popups.some((p, i) => p !== dock.popups[i])) {
        commit({ main, popups });
    }

    // Applies a change of leaves to every window
    const updateLeaves = (update: (leaf: LeafLayoutConfig) => LeafLayoutConfig) => {
        const { main, popups } = dockRef.current;
        commit({
            main: mapLeaves(main, update),
            popups: popups.map((popup) => {
                const config = mapLeaves(popup.config, update);
                return config === popup.config ? popup : { ...popup, config };
            }),
        });
    };
    // Selecting a tab also expands its panel, which is how a click on a collapsed strip unfolds it
    const select = (name: string) => {
        updateLeaves((leaf) =>
            leaf.tabs.includes(name) ? { ...leaf, tabIndex: leaf.tabs.indexOf(name), collapsed: false } : leaf,
        );
        setFocused(name);
    };
    const setCollapsed = (name: string, collapsed: boolean) =>
        updateLeaves((leaf) => (leaf.tabs.includes(name) ? { ...leaf, collapsed } : leaf));
    const toggleCollapse = (name: string) =>
        updateLeaves((leaf) => (leaf.tabs.includes(name) ? { ...leaf, collapsed: !leaf.collapsed } : leaf));

    // The dropped tab leaves its window and goes into the zone, which may be in another window. A popup left
    // without panels closes.
    const onDrop = (zone: Zone, name: string) => {
        const { main, popups } = dockRef.current;
        commit({
            main: movePanel(zone, name, main) || emptyLeaf(),
            popups: popups.flatMap((popup) => {
                const config = movePanel(zone, name, popup.config);
                return config ? [{ ...popup, config }] : [];
            }),
        });
    };

    const popOut = (name: string, scope: PopOutScope) => {
        const detached = detachNode(dockRef.current.main, name, scope);
        if (!detached) return;
        // The popup opens over the panels it takes
        const rect = panelElements.current.get(detached.source)!.getBoundingClientRect();
        const id = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
        // We open the window right away, since browsers only allow popups during a click, and with an empty URL so
        // that its address bar shows about:blank and not a second copy of the app
        const win = window.open(
            "",
            `dock-${id}`,
            `popup=yes,width=${Math.round(rect.width)},height=${Math.round(rect.height)},` +
                `left=${Math.round(window.screenX + rect.left)},top=${Math.round(window.screenY + rect.top)}`,
        );
        // The browser returns null when it blocks the popup
        if (!win) return;
        popupWindows.current.set(id, win);
        commit({
            main: detached.rest || emptyLeaf(),
            popups: [...dockRef.current.popups, { id, config: detached.node, place: detached.place }],
        });
    };

    // The panels of a popup go back where they came from in the main window
    const dockBack = (popupId: string) => {
        const popup = dockRef.current.popups.find((popup) => popup.id === popupId);
        if (!popup) return;
        commit({
            main: attachNode(dockRef.current.main, popup.config, popup.place),
            popups: dockRef.current.popups.filter((other) => other !== popup),
        });
    };
    const findPopup = (name: string) => dockRef.current.popups.find((p) => getLayoutTabs(p.config).includes(name));

    const focus = (name: string) => {
        select(name);
        const popup = findPopup(name);
        (popup ? popupWindows.current.get(popup.id)! : window).focus();
    };

    // State reported to the app, as names of tabs
    const collapsedTabs = [main, ...popups.map((popup) => popup.config)].flatMap(getCollapsedTabs);
    const poppedOutTabs = popups.flatMap((popup) => getRenderableTabs(getLayoutTabs(popup.config)));

    useValueEffect(
        collapsed,
        (names) => {
            if (!names) return;
            updateLeaves((leaf) => {
                const isListed = leaf.tabs.some((tab) => names.includes(tab));
                return !!leaf.collapsed === isListed ? leaf : { ...leaf, collapsed: isListed };
            });
        },
        true,
    );
    useValueEffect(
        poppedOut,
        (names) => {
            if (!names) return;
            dockRef.current.popups
                .filter((popup) => !getLayoutTabs(popup.config).some((tab) => names.includes(tab)))
                .forEach((popup) => dockBack(popup.id));
            names.forEach((name) => {
                const path = findLeafPathByTab(dockRef.current.main, name);
                if (!path) return;
                const leafTabs = getRenderableTabs(
                    (getNodeAtPath(dockRef.current.main, path) as LeafLayoutConfig).tabs,
                );
                popOut(name, leafTabs.every((tab) => names.includes(tab)) ? "panel" : "tab");
            });
        },
        true,
    );
    useValueEffect(focusedProp, (name) => name && focus(name), true);
    useValueEffect(collapsedTabs, (names) => onCollapsedChange?.(names), false);
    useValueEffect(poppedOutTabs, (names) => onPoppedOutChange?.(names), false);
    useValueEffect(focused, (name) => onFocusedChange?.(name), false);

    useImperativeHandle(ref, () => ({
        collapse: (name: string) => setCollapsed(name, true),
        expand: (name: string) => setCollapsed(name, false),
        toggleCollapse,
        popOut: (name: string, scope: PopOutScope = "panel") => popOut(name, scope),
        dockBack: (name: string) => {
            const popup = findPopup(name);
            if (popup) dockBack(popup.id);
        },
        focus,
        getState: () => ({ collapsed: collapsedTabs, poppedOut: poppedOutTabs, focused }),
    }));

    // A popup leaves the state when it docks back or loses its last tab, then we close its window
    useEffect(() => {
        popupWindows.current.forEach((win, id) => {
            if (!dock.popups.some((popup) => popup.id === id)) {
                popupWindows.current.delete(id);
                win.close();
            }
        });
    });
    // The popups close with the layout and with the page
    useEffect(() => {
        const windows = popupWindows.current;
        const closeAll = () => windows.forEach((win) => win.close());
        window.addEventListener("pagehide", closeAll);
        return () => {
            window.removeEventListener("pagehide", closeAll);
            closeAll();
        };
    }, []);

    const shared = {
        leaves: namedChildren,
        panelElements: panelElements.current,
        drag,
        focused,
        setFocused,
        select,
        toggleCollapse,
        popOut,
        dockBack,
        onDrop,
    };
    return (
        <>
            <DockWindow shared={shared} root={main} containerRef={mainContainer} />
            {popups.map((popup) => (
                <PopupWindow
                    key={popup.id}
                    win={popupWindows.current.get(popup.id)!}
                    anchor={mainContainer.current}
                    title={getRenderableTabs(getLayoutTabs(popup.config)).join(", ")}
                    onClose={() => dockBack(popup.id)}
                >
                    <DockWindow shared={shared} root={popup.config} popupId={popup.id} />
                </PopupWindow>
            ))}
        </>
    );
});

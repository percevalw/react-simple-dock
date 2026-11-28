import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DndProvider, useDrag, useDrop, useDragDropManager } from "react-dnd";
import "./index.css";
import {
    DnDItem,
    LayoutConfig,
    LeafLayoutConfig,
    PanelProps,
    PanelPlacement,
    Zone,
    DefaultLeafConfig,
    DefaultContainerConfig,
    DefaultLayoutConfig,
} from "./types";
import {
    countExpandedLeaves,
    filterPanels,
    getLayoutTabs,
    getRenderableTabs,
    insertPanel,
    isAnchorTab,
    isCollapsedConfig,
    isRenderableConfig,
    movePanel,
    updateLeaf,
} from "./utils";
import { HTML5Backend } from "react-dnd-html5-backend";

type Axis = "row" | "column";

type Leaves = { [key: string]: { element: React.ReactNode; header?: React.ReactNode } };

/**
 * Values shared by the panels of a layout: the panel contents, the DOM element of each rendered config (read by
 * resizing and by the drop zones) and the actions triggered from the tab headers
 */
const DockContext = React.createContext<{
    leaves: Leaves;
    panelElements: Map<LayoutConfig, HTMLDivElement>;
    root: LayoutConfig;
    select: (name: string) => void;
    toggleCollapse: (name: string) => void;
}>(null as any);

// Stroke paths (24x24 view box) of the subtle icons that end each panel header
const ICON_PATHS = {
    collapse: "M5 12h14",
    expand: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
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
    const getItem: () => {
        name: string;
        handleElement: HTMLDivElement | null;
        width: number;
    } = () => ({
        name,
        handleElement: targetRef.current,
        width: targetRef.current!.offsetWidth,
    });
    const targetRef = useRef<HTMLDivElement | null>(null);
    const [{}, dragRef] = useDrag(
        () => ({
            type: "TabHeader",
            collect: () => ({}),
            item: getItem,
        }),
        [name],
    );
    return (
        <div
            className={`tab-handle tab-handle__${visible ? "visible" : "hidden"}`}
            ref={(element) => {
                dragRef(element);
                targetRef.current = element;
            }}
            onClick={() => onClick(name)}
        >
            {children}
        </div>
    );
};

/**
 * Tab bar of a leaf, followed by the icons of the panel actions. When the leaf is collapsed, this bar is the whole
 * panel (a vertical strip in a row) and clicking a tab expands the panel on that tab.
 */
const TabHeader = ({ config, collapsible }: { config: LeafLayoutConfig; collapsible: boolean }) => {
    const { leaves, select, toggleCollapse } = useContext(DockContext);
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
                                style={{ width: "0px" }}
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
                    {collapsible && (
                        <HeaderAction
                            icon={config.collapsed ? "expand" : "collapse"}
                            title={config.collapsed ? "Expand panel" : "Collapse panel"}
                            onClick={() => toggleCollapse(renderableTabs[0])}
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
    const { leaves, panelElements, root } = useContext(DockContext);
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
        // We keep at least one expanded panel in the window, otherwise the strips would float in an empty layout
        const collapsible = axis !== undefined && (!!config.collapsed || countExpandedLeaves(root) > 1);
        return (
            <div className={`leaf panel${config.collapsed ? ` collapsed collapsed-${axis}` : ""}`} ref={panelRef}>
                {getRenderableTabs(config.tabs).length > 0 ? (
                    <TabHeader config={config} collapsible={collapsible} />
                ) : null}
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

const Overlay = ({
    panelElements,
    onDrop,
    rootConfig,
}: {
    panelElements: React.RefObject<Map<LayoutConfig, HTMLDivElement>>;
    onDrop: (zone: Zone, name: string) => void;
    rootConfig?: LayoutConfig;
}) => {
    const [, set] = useState();
    const closestRef = useRef<Zone>(null);
    const lastItem = useRef<DnDItem | null>(null);

    let lastPlaceholder = useRef<HTMLDivElement | null>(null);
    const clearDnDState = () => {
        setTimeout(() => {
            if (lastItem.current) {
                lastItem.current.handleElement.style.display = "block";
                lastItem.current = null;
            }
        }, 0);
        if (lastPlaceholder.current) {
            lastPlaceholder.current.style.width = "0px";
            lastPlaceholder.current.style.transition = "0s linear";
            setTimeout(() => {
                lastPlaceholder.current!.style.transition = "0.1s linear";
            }, 0);
        }
    };
    const dropRef = useDrop(
        () => ({
            accept: "TabHeader",
            drop: (item: DnDItem) => {
                clearDnDState();
                onDrop(closestRef.current!, item.name);
            },
        }),
        [onDrop],
    )[1];
    const dragDropManager = useDragDropManager();
    const monitor = dragDropManager.getMonitor();

    const subscribeOffsetChangeRef = useRef<any>(null);
    const subscribeStateChangeRef = useRef<any>(null);
    useEffect(() => {
        // print with uuid of rootConfig
        if (subscribeStateChangeRef.current) {
            subscribeStateChangeRef.current();
            subscribeStateChangeRef.current = null;
        }
        subscribeStateChangeRef.current = monitor.subscribeToStateChange(() => {
            const draggedItem = monitor.getItem();
            if (!monitor.isDragging() && lastItem.current?.handleElement.previousSibling) {
                (lastItem.current.handleElement.previousSibling as any).style.height = "0px";
                clearDnDState();
            }
            if (monitor.getItemType() === "TabHeader" && monitor.isDragging() && !subscribeOffsetChangeRef.current) {
                const name = draggedItem.name;
                const placeholder = draggedItem.handleElement.previousSibling;
                if (placeholder) {
                    placeholder.style.height = draggedItem.handleElement.offsetHeight + "px";
                }
                const overlay = overlayRef.current!;
                let zones: Zone[] = [];
                for (const [config, element] of panelElements.current.entries()) {
                    const rect = element.getBoundingClientRect();
                    const { left, top, width, height } = rect;
                    const pushZone = (
                        index: "LEFT" | "RIGHT" | "TOP" | "BOTTOM" | "CENTER" | "TAB",
                        left: number,
                        top: number,
                        width: number,
                        height: number,
                    ) => {
                        const rect = { left, top, width, height };
                        zones.push({ rect, config, index, element });
                    };
                    if (config.kind === "leaf") {
                        // A collapsed strip is too thin to show where a tab would land
                        if (config.collapsed) {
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
                        if (config.kind === "row" || config === rootConfig) {
                            const zoneWidth = width / (config.kind === "row" ? renderableChildren.length + 1 : 2);
                            // check that the dragged item is not the last item in the row and a single tab
                            if (config === rootConfig || lastTabCount > 1 || lastTab !== name) {
                                pushZone("RIGHT", left + width - zoneWidth, top, zoneWidth, height);
                            }
                            if (config === rootConfig || firstTabCount > 1 || firstTab !== name) {
                                pushZone("LEFT", left, top, zoneWidth, height);
                            }
                        }
                        if (config.kind === "column" || config === rootConfig) {
                            const zoneHeight = height / (config.kind === "column" ? renderableChildren.length + 1 : 2);
                            if (config === rootConfig || lastTabCount > 1 || lastTab !== name) {
                                pushZone("BOTTOM", left, top + height - zoneHeight, width, zoneHeight);
                            }
                            if (config === rootConfig || firstTabCount > 1 || firstTab !== name) {
                                pushZone("TOP", left, top, width, zoneHeight);
                            }
                        }
                    }
                }
                if (!zones.length) return;
                overlay.style.display = "block";
                overlay.style.transition = "0s linear";

                lastItem.current = draggedItem;
                draggedItem.handleElement!.nextSibling.style.transition = "0.0s linear";
                draggedItem.handleElement!.nextSibling.style.width =
                    draggedItem.handleElement!.getBoundingClientRect().offsetWidth + "px";
                lastPlaceholder.current = draggedItem.handleElement!.nextSibling;

                subscribeOffsetChangeRef.current = monitor.subscribeToOffsetChange(() => {
                    let candidateZones = zones;
                    const offset = monitor.getClientOffset()!;
                    const draggedItem = monitor.getItem() as {
                        name: string;
                        handleElement: any;
                        width: number;
                    };
                    if (!offset || !draggedItem) return;

                    const overlay = overlayRef.current!;
                    if (overlay.style.transition !== "0.1s linear") {
                        setTimeout(() => {
                            overlay.style.transition = "0.1s linear";
                        }, 0);
                    }

                    draggedItem.handleElement!.style.display = "none";
                    if (draggedItem.handleElement!.nextSibling!.style.transition !== "0.1s linear") {
                        setTimeout(() => {
                            draggedItem.handleElement!.nextSibling!.style.transition = "0.1s linear";
                        }, 0);
                    }

                    const { left: offsetX, top: offsetY } = overlay.parentElement!.getBoundingClientRect();
                    const closest = candidateZones
                        .map((zone, i) => {
                            if (zone.index === "TAB") {
                                if (
                                    offset.x > zone!.rect.left &&
                                    offset.x < zone!.rect.left + zone!.rect.width &&
                                    offset.y > zone!.rect.top - zone!.rect.height &&
                                    offset.y < zone!.rect.top + zone!.rect.height * 2
                                ) {
                                    return {
                                        ...zone,
                                        distance: -100000 + Math.abs(zone!.rect.top - offset.y),
                                    };
                                } else {
                                    return { ...zone, distance: 100000 };
                                }
                            }

                            const center = {
                                x: zone.rect.left + zone.rect.width / 2,
                                y: zone.rect.top + zone.rect.height / 2,
                            };
                            // const area = (zone.rect.width * zone.rect.height) / (containerRef.current!.offsetWidth * containerRef.current!.offsetHeight);
                            const distance = Math.sqrt(
                                Math.pow(center.x - offset.x, 2) + Math.pow(center.y - offset.y, 2),
                            ); // / Math.sqrt(area);
                            return { ...zone, distance };
                        })
                        .sort((a, b) => a.distance - b.distance)[0];
                    closestRef.current = closest;
                    dropRef(closest.element);
                    overlay.style.left = `${closest.rect.left - offsetX}px`;
                    overlay.style.top = `${closest.rect.top - offsetY}px`;
                    overlay.style.width = `${closest.rect.width}px`;
                    overlay.style.height = `${closest.rect.height}px`;

                    if (closest.index === "TAB") {
                        // Lookup tab-placeholder nodes in the closest.element dom node
                        const tabPlaceholders: HTMLDivElement[] = Array.from(
                            closest.element.querySelectorAll(".tab-placeholder"),
                        );
                        const closestPlaceholder = tabPlaceholders
                            .filter((element) => element.getAttribute("data-panel-name") !== draggedItem.name)
                            .map((element, i) => {
                                const rect = element.getBoundingClientRect();
                                return {
                                    before: element.getAttribute("data-panel-name"),
                                    element: element,
                                    distance: Math.abs(rect.left + rect.width / 2 - offset.x),
                                };
                            })
                            .sort((a, b) => a.distance - b.distance)[0];
                        if (lastPlaceholder.current && lastPlaceholder.current !== closestPlaceholder.element) {
                            lastPlaceholder.current.style.width = "0px";
                        }
                        closestPlaceholder.element.style.width = draggedItem.width + "px";

                        lastPlaceholder.current = closestPlaceholder.element;
                        closest.before = closestPlaceholder.before!;
                    } else if (lastPlaceholder.current) {
                        lastPlaceholder.current.style.width = "0px";
                    }
                });
            } else if (subscribeOffsetChangeRef.current && !monitor.isDragging()) {
                subscribeOffsetChangeRef.current();
                subscribeOffsetChangeRef.current = null;
                overlayRef.current!.style.display = "none";
                overlayRef.current!.style.left = "0";
                overlayRef.current!.style.top = "0";
                overlayRef.current!.style.width = "0";
                overlayRef.current!.style.height = "0";
            }
        });
    }, [monitor, onDrop, rootConfig]);

    const overlayRef = useRef<HTMLDivElement>(null);
    return <div className="tab-handle-overlay" ref={overlayRef} />;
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
 * and renders the panel structure using NestedPanel. It also wraps the layout in a DndProvider
 * if drag and drop support is enabled.
 *
 * @param children The children `Panel` components to render within the layout.
 * @param defaultConfig The default layout configuration to use.
 * @param wrapDnd A boolean flag to enable or disable drag and drop support (default: true).
 * @param collapseTabsOnMobile If true, auto-detect mobile devices and collapse the whole layout into a single tabbed panel.
 * @returns A React element representing the complete panel layout.
 */
export function Layout({
    children,
    defaultConfig,
    wrapDnd = true,
    collapseTabsOnMobile = true,
}: {
    children: React.ReactElement<PanelProps>[] | React.ReactElement<PanelProps>;
    defaultConfig?: DefaultLayoutConfig;
    wrapDnd?: boolean;
    collapseTabsOnMobile?: boolean | string[];
}) {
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
    const [rootConfig, setRootConfig] = useState<LayoutConfig>(() => {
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
            return {
                kind: "leaf",
                tabs: tabs,
                tabIndex: 0,
                size: 100,
            };
        }
        return base;
    });
    let config = rootConfig;
    let nextConfig = rootConfig;

    if (nextConfig.kind !== "leaf" || nextConfig.tabs.length > 0) {
        nextConfig = filterPanels(panelNames, nextConfig) || { kind: "leaf", tabs: [], tabIndex: 0, size: 100 };
    }

    const tabs = getLayoutTabs(nextConfig);
    const missingPanels = panelNames.filter((name) => !tabs.includes(name));
    if (missingPanels.length > 0) {
        missingPanels.forEach((name) => {
            nextConfig = insertPanel(placementByName.get(name), name, nextConfig);
        });
    }

    if (nextConfig !== rootConfig) {
        config = nextConfig;
        setRootConfig(nextConfig);
    }

    const handleDrop = (zone: Zone, name: string) => {
        const newConfig = movePanel(zone, name, rootConfig);
        setRootConfig(newConfig!);
    };

    // Selecting a tab also expands its panel, which is how a click on a collapsed strip unfolds it
    const select = (name: string) =>
        setRootConfig((root) =>
            updateLeaf(root, name, (leaf) => ({ ...leaf, tabIndex: leaf.tabs.indexOf(name), collapsed: false })),
        );
    const toggleCollapse = (name: string) =>
        setRootConfig((root) => updateLeaf(root, name, (leaf) => ({ ...leaf, collapsed: !leaf.collapsed })));

    const container = (
        <DockContext.Provider
            value={{
                leaves: namedChildren,
                panelElements: panelElements.current,
                root: config,
                select,
                toggleCollapse,
            }}
        >
            <div className="container">
                {isRenderableConfig(config) ? (
                    <NestedPanel config={config} />
                ) : (
                    <div style={{ width: "100%", height: "100%" }} />
                )}
                <Overlay panelElements={panelElements} onDrop={handleDrop} rootConfig={config} />
            </div>
        </DockContext.Provider>
    );
    if (wrapDnd) {
        return <DndProvider backend={HTML5Backend}>{container}</DndProvider>;
    }
    return container;
}

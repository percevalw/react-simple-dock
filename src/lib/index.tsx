import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { filterPanels, getLayoutTabs, insertPanel, isAnchorTab, movePanel } from "./utils";
import { HTML5Backend } from "react-dnd-html5-backend";

function useForceUpdate() {
    const [value, setValue] = useState(0); // integer state
    return () => setValue((value) => value + 1); // update state to force render
}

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
        return { kind: "leaf", tabs: leaf.tabs, tabIndex, size, nesting: leaf.nesting };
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

const getRenderableTabs = (tabs: string[]) => tabs.filter((tab) => !isAnchorTab(tab));

const isRenderableConfig = (config: LayoutConfig): boolean => {
    if (config.kind === "leaf") {
        return getRenderableTabs(config.tabs).length > 0;
    }
    return config.children.some((child) => isRenderableConfig(child));
};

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

const TabHeader = ({
    config,
    onClick,
    leaves,
}: {
    config: LeafLayoutConfig;
    onClick: (name: string) => void;
    leaves: {
        [key: string]: { element: React.ReactNode; header?: React.ReactNode };
    };
}) => {
    const renderableTabs = getRenderableTabs(config.tabs);
    const selectedTab = config.tabs[config.tabIndex];
    return (
        <div>
            <div className="tab-header">
                {renderableTabs
                    .map((tab) => [
                        <div
                            key={`${tab}-placeholder`}
                            className="tab-placeholder"
                            style={{ width: "0px" }}
                            data-panel-name={tab}
                        />,
                        <TabHandle key={tab} name={tab} visible={selectedTab === tab} onClick={onClick}>
                            {leaves[tab]?.header || tab}
                        </TabHandle>,
                    ])
                    .flat()}
                <div className="tab-placeholder" />
            </div>
            <div className="tab-header-border" />
            <div className="tab-header-bottom" />
        </div>
    );
};

const NestedPanel = React.memo(
    ({
        leaves,
        config,
        index,
        onResize,
        saveSizes,
        isLast,
        direction,
        style,
        panelElements,
    }: {
        leaves: {
            [key: string]: { element: React.ReactNode; header?: React.ReactNode };
        };
        config: LayoutConfig;
        index?: number;
        onResize?: (ratio: number, i: number, target: HTMLElement) => void;
        saveSizes?: () => void;
        isLast?: boolean;
        direction?: "row" | "column";
        style?: { [key: string]: any };
        panelElements: Map<LayoutConfig, HTMLDivElement>;
    }) => {
        const startEvent = useRef<{
            target: HTMLElement;
            side: string;
            handleMouseMove: any;
            size: number;
        } | null>(null);
        const savedSizes = useRef<number[]>([]);

        const forceUpdate = useForceUpdate();
        const renderableChildren =
            config.kind === "leaf"
                ? []
                : config.children
                      .filter((child) => isRenderableConfig(child))
                      .map((child, childIndex) => ({ child, childIndex }));
        console.log("RENDERABLE CHILDREN", renderableChildren);

        useEffect(() => {
            const handleMouseUp = (e: MouseEvent) => {
                document.removeEventListener("mousemove", startEvent.current?.handleMouseMove);
                if (startEvent.current) {
                    e.preventDefault();
                }
                startEvent.current = null;
            };
            document.addEventListener("mouseup", handleMouseUp);

            // Make sure to remove event listener on component unmount
            return () => {
                document.removeEventListener("mouseup", handleMouseUp);
                document.removeEventListener("mousemove", startEvent.current?.handleMouseMove);
            };
        }, []);

        useLayoutEffect(() => {
            panelElements.set(config, panelRef.current!);
            return () => {
                panelElements.delete(config);
            };
        }, [config]);

        const handleMouseMove = useCallback(
            (e: MouseEvent) => {
                if (!startEvent.current) {
                    return;
                }
                e.preventDefault();
                const { clientX, clientY } = e;
                // get Panel top left corner
                const { top, left } = (
                    startEvent.current?.target as HTMLDivElement
                ).parentElement!.getBoundingClientRect();
                const parent = (startEvent.current?.target as HTMLDivElement).parentElement as HTMLDivElement;
                const containerWidth = parent.offsetWidth;
                const containerHeight = parent.offsetHeight;
                let ratio;
                if (startEvent.current.side === "bottom") {
                    ratio = containerHeight > 0 ? (clientY - top) / containerHeight : 0;
                } else if (startEvent.current.side === "right") {
                    ratio = containerWidth > 0 ? (clientX - left) / containerWidth : 0;
                } else {
                    return;
                }
                const boundedRatio = Math.max(0, Math.min(1, ratio));
                onResize && onResize(boundedRatio, index!, startEvent.current.target!);
            },
            [onResize, index],
        );

        const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>, side: string) => {
            if (startEvent.current) {
                return;
            }
            document.addEventListener("mousemove", handleMouseMove);
            const { top, left } = (e.currentTarget as HTMLDivElement).parentElement!.getBoundingClientRect();
            e.preventDefault();

            saveSizes && saveSizes();

            startEvent.current = {
                target: e.currentTarget,
                side: side,
                handleMouseMove,
                size: config.size,
            };
        };

        const makeStyle = () => {
            if (config.kind === "row") {
                // return {gridTemplateColumns: config.children.map(c => `calc((${100}% - var(--grid-gap) * ${config.children.length - 1}) * ${c.size / 100})`).join(" ")};
                return {
                    gridTemplateColumns: renderableChildren.map(({ child, childIndex }) =>
                        (childIndex == 0 ? `${child.size}fr` : `7px ${child.size}fr`)).join(" "),
                };
            }
            if (config.kind === "column") {
                // return {gridTemplateRows: config.children.map(c => `calc((${100}% - var(--grid-gap) * ${config.children.length - 1}) * ${c.size / 100})`).join(" ")};
                return {
                    gridTemplateRows: renderableChildren.map(({ child, childIndex }) =>
                        (childIndex == 0 ? `${child.size}fr` : `7px ${child.size}fr`)).join(" "),
                };
            }
        };

        const handleResize = useCallback(
            (ratio: number, idx: number, target: HTMLElement) => {
                if (config.kind === "leaf") return;
                const current = renderableChildren[idx];
                const next = renderableChildren[idx + 1];
                if (!current || !next) {
                    return;
                }
                const total = savedSizes.current.reduce((a, b) => a + b, 0);
                if (total <= 0) {
                    return;
                }
                const sizeBefore = savedSizes.current.slice(0, idx).reduce((a, b) => a + b, 0);
                const pairTotal = savedSizes.current[idx] + savedSizes.current[idx + 1];
                let size = ratio * total - sizeBefore;
                size = Math.max(0, Math.min(pairTotal, size));
                let nextSize = pairTotal - size;

                if (config.kind === "column") {
                    const headerHeightBefore = getPanelElementMaxHeaderHeight(current.child, panelElements);
                    const headerHeightAfter = getPanelElementMaxHeaderHeight(next.child, panelElements);
                    const parentHeight = panelContentRef.current!.offsetHeight;
                    if (parentHeight <= 0) {
                        return;
                    }
                    if ((size * parentHeight) / total < headerHeightBefore) {
                        size = (headerHeightBefore / parentHeight) * total;
                        size = Math.max(0, Math.min(pairTotal, size));
                        nextSize = pairTotal - size;
                    } else if ((nextSize * parentHeight) / total < headerHeightAfter) {
                        nextSize = Math.max(0, Math.min(pairTotal, (headerHeightAfter / parentHeight) * total));
                        size = pairTotal - nextSize;
                    }
                }
                current.child.size = size;
                next.child.size = nextSize;

                Object.assign(panelContentRef.current!.style, makeStyle());
            },
            [config, renderableChildren],
        );

        const handleSaveSizes = useCallback(() => {
            if (config.kind === "leaf") return;
            savedSizes.current = renderableChildren.map(({ child }) => child.size);
        }, [config, renderableChildren]);

        const handleHeaderClick = (name: string) => {
            if (config.kind === "leaf") {
                const tabIndex = config.tabs.findIndex((tab) => tab === name);
                if (tabIndex === -1) {
                    return;
                }
                forceUpdate();
                config.tabIndex = tabIndex;
            }
        };

        const activeTab =
            config.kind === "leaf"
                ? (() => {
                      const selected = config.tabs[config.tabIndex];
                      if (selected && !isAnchorTab(selected) && leaves[selected]) {
                          return selected;
                      }
                      return getRenderableTabs(config.tabs).find((tab) => leaves[tab]) || null;
                  })()
                : null;
        const leafContent = activeTab ? (
            <div key={activeTab}>{leaves[activeTab].element}</div>
        ) : (
            <div style={{ width: "100%", height: "100%" }} />
        );

        const panelContentRef = useRef<HTMLDivElement>(null);
        const panelRef = useRef<HTMLDivElement>(null);
        return (
            <>
                <div className={`${config.kind} panel`} style={style} ref={panelRef}>
                    {config.kind === "leaf" && getRenderableTabs(config.tabs).length > 0 ? (
                        <TabHeader config={config} leaves={leaves} onClick={handleHeaderClick} />
                    ) : null}
                    <div className="panel-content" ref={panelContentRef} style={makeStyle()}>
                        {config.kind === "leaf" ? (
                            leafContent
                        ) : (
                            renderableChildren.map(({ child, childIndex }, i) => (
                                <NestedPanel
                                    key={childIndex}
                                    config={child}
                                    leaves={leaves}
                                    saveSizes={handleSaveSizes}
                                    index={i}
                                    onResize={handleResize}
                                    isLast={i === renderableChildren.length - 1}
                                    direction={config.kind}
                                    panelElements={panelElements}
                                />
                            ))
                        )}
                    </div>
                </div>
                {!isLast && direction === "column" && (
                    <div className="resize-border bottom" onMouseDown={(e) => handleMouseDown(e, "bottom")} />
                )}
                {!isLast && direction === "row" && (
                    <div className="resize-border right" onMouseDown={(e) => handleMouseDown(e, "right")} />
                )}
            </>
        );
    },
);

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

    const container = (
        <div className="container">
            {isRenderableConfig(config) ? (
                <NestedPanel leaves={namedChildren} config={config} panelElements={panelElements.current} />
            ) : (
                <div style={{ width: "100%", height: "100%" }} />
            )}
            <Overlay panelElements={panelElements} onDrop={handleDrop} rootConfig={config} />
        </div>
    );
    if (wrapDnd) {
        return <DndProvider backend={HTML5Backend}>{container}</DndProvider>;
    }
    return container;
}

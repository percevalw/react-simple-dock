import {
    Zone,
    LayoutConfig,
    ContainerLayoutConfig,
    LeafLayoutConfig,
    PanelPlacement,
} from "./types";

/**
 * Simplifies a layout configuration by flattening nested layouts with the same kind.
 *
 * If the layout configuration is a row or column, this function will flatten any nested child configurations
 * that have the same kind as the parent. It recalculates the size of nested items based on their parent's size.
 *
 * @param config - The layout configuration to simplify.
 * @returns The simplified layout configuration.
 */
const simplifyLayout = (config: LayoutConfig) => {
    if (config.kind === "row" || config.kind === "column") {
        let expandedChildren: LayoutConfig[] = [];
        let changed = false;
        config.children.forEach((child) => {
            if (child.kind === (config as LayoutConfig).kind) {
                changed = true;
                const totalChildContainerSize = (child as ContainerLayoutConfig).children.reduce(
                    (a, b) => a + b.size,
                    0,
                );
                (child as ContainerLayoutConfig).children.forEach((grandChild) => {
                    expandedChildren.push({
                        ...grandChild,
                        size: (child.size * grandChild.size) / totalChildContainerSize,
                    });
                });
            } else {
                expandedChildren.push(child);
            }
        });
        if (changed) {
            config = { ...config, children: expandedChildren };
        }
    }
    return config;
};

export const isAnchorTab = (name: string) => name.startsWith("@");

export const getLayoutTabs = (inside: LayoutConfig): string[] => {
    if (inside.kind === "leaf") {
        return [...inside.tabs];
    }
    return inside.children.flatMap((child) => getLayoutTabs(child));
};

export const getRenderableTabs = (tabs: string[]) => tabs.filter((tab) => !isAnchorTab(tab));

export const isRenderableConfig = (config: LayoutConfig): boolean => {
    if (config.kind === "leaf") {
        return getRenderableTabs(config.tabs).length > 0;
    }
    return config.children.some((child) => isRenderableConfig(child));
};

/**
 * Replaces each leaf with `update(leaf)`, copying only the containers whose leaves changed, so that the other nodes
 * keep their identity (and their sizes changed in place by resizing)
 */
export const mapLeaves = (inside: LayoutConfig, update: (leaf: LeafLayoutConfig) => LeafLayoutConfig): LayoutConfig => {
    if (inside.kind === "leaf") {
        return update(inside);
    }
    const children = inside.children.map((child) => mapLeaves(child, update));
    return children.some((child, i) => child !== inside.children[i]) ? { ...inside, children } : inside;
};

// Tabs of the collapsed leaves, reported to the app by `onCollapsedChange`
export const getCollapsedTabs = (config: LayoutConfig): string[] =>
    config.kind === "leaf"
        ? config.collapsed
            ? getRenderableTabs(config.tabs)
            : []
        : config.children.flatMap(getCollapsedTabs);

/**
 * A leaf is collapsed when the user folded it, and a container when all of its rendered panels are collapsed, in
 * which case its parent gives it a strip instead of a share of the space
 */
export const isCollapsedConfig = (config: LayoutConfig): boolean => {
    if (config.kind === "leaf") {
        return !!config.collapsed;
    }
    const children = config.children.filter(isRenderableConfig);
    return children.length > 0 && children.every(isCollapsedConfig);
};

/**
 * Counts the expanded leaves that show at least one tab, used to keep at least one panel expanded per window
 */
export const countExpandedLeaves = (config: LayoutConfig): number => {
    if (config.kind === "leaf") {
        return !config.collapsed && isRenderableConfig(config) ? 1 : 0;
    }
    return config.children.reduce((count, child) => count + countExpandedLeaves(child), 0);
};

const cloneLayout = (inside: LayoutConfig): LayoutConfig => {
    if (inside.kind === "leaf") {
        return {
            ...inside,
            tabs: [...inside.tabs],
        };
    }
    return {
        ...inside,
        children: inside.children.map(cloneLayout),
    };
};

export const findLeafPathByTab = (inside: LayoutConfig, name: string, path: number[] = []): number[] | null => {
    if (inside.kind === "leaf") {
        return inside.tabs.includes(name) ? path : null;
    }
    for (let i = 0; i < inside.children.length; i += 1) {
        const childPath = findLeafPathByTab(inside.children[i], name, [...path, i]);
        if (childPath) {
            return childPath;
        }
    }
    return null;
};

export const getNodeAtPath = (inside: LayoutConfig, path: number[]): LayoutConfig => {
    let current = inside;
    path.forEach((index) => {
        if (current.kind !== "leaf") {
            current = current.children[index];
        }
    });
    return current;
};

const insertTabRelative = (
    inside: LayoutConfig,
    name: string,
    target: string,
    where: "before-tab" | "after-tab" | "first-tab" | "last-tab",
): LayoutConfig => {
    const targetPath = findLeafPathByTab(inside, target);
    if (!targetPath) {
        return inside;
    }
    const next = cloneLayout(inside);
    const targetLeaf = getNodeAtPath(next, targetPath) as LeafLayoutConfig;
    const targetTabIndex = targetLeaf.tabs.findIndex((tab) => tab === target);
    if (targetTabIndex === -1) {
        return inside;
    }
    const insertIndex =
        where === "before-tab"
            ? targetTabIndex
            : where === "after-tab"
              ? targetTabIndex + 1
              : where === "first-tab"
                ? 0
                : targetLeaf.tabs.length;
    targetLeaf.tabs.splice(insertIndex, 0, name);
    targetLeaf.tabIndex = insertIndex;
    return next;
};

const insertSplitRelative = (
    inside: LayoutConfig,
    node: LayoutConfig,
    target: string,
    where: "left" | "right" | "top" | "bottom",
): LayoutConfig => {
    const targetPath = findLeafPathByTab(inside, target);
    if (!targetPath) {
        return inside;
    }

    const splitKind = where === "left" || where === "right" ? "row" : "column";
    const insertBefore = where === "left" || where === "top";
    const next = cloneLayout(inside);
    const targetLeaf = getNodeAtPath(next, targetPath) as LeafLayoutConfig;
    const newLeaf: LayoutConfig = { ...node, size: 50 };

    if (targetPath.length === 0) {
        const originalRoot = next as LeafLayoutConfig;
        const existingRoot: LeafLayoutConfig = {
            ...originalRoot,
            tabs: [...originalRoot.tabs],
            size: 50,
        };
        return {
            kind: splitKind,
            children: insertBefore ? [newLeaf, existingRoot] : [existingRoot, newLeaf],
            size: originalRoot.size,
        };
    }

    const parentPath = targetPath.slice(0, -1);
    const targetIndex = targetPath[targetPath.length - 1];
    const parent = getNodeAtPath(next, parentPath) as ContainerLayoutConfig;

    if (parent.kind === splitKind) {
        const currentTarget = parent.children[targetIndex] as LeafLayoutConfig;
        const insertedSize = currentTarget.size / 2;
        currentTarget.size -= insertedSize;
        const insertedLeaf: LayoutConfig = {
            ...newLeaf,
            size: insertedSize,
        };
        parent.children.splice(insertBefore ? targetIndex : targetIndex + 1, 0, insertedLeaf);
        return next;
    }

    const wrappedTarget = targetLeaf;
    const wrappedTargetLeaf: LeafLayoutConfig = {
        ...wrappedTarget,
        tabs: [...wrappedTarget.tabs],
        size: 50,
    };
    const wrappedContainer: ContainerLayoutConfig = {
        kind: splitKind,
        children: insertBefore ? [newLeaf, wrappedTargetLeaf] : [wrappedTargetLeaf, newLeaf],
        size: wrappedTarget.size,
    };
    parent.children[targetIndex] = wrappedContainer;
    return next;
};

export const insertPanel = (place: PanelPlacement | undefined, name: string, inside: LayoutConfig): LayoutConfig => {
    const existingTabs = getLayoutTabs(inside);
    if (existingTabs.includes(name)) {
        return inside;
    }

    if (existingTabs.length === 0) {
        if (inside.kind === "leaf") {
            return {
                ...inside,
                tabs: [name],
                tabIndex: 0,
            };
        }
        return {
            kind: "leaf",
            tabs: [name],
            tabIndex: 0,
            size: inside.size,
        };
    }

    const target = place && existingTabs.includes(place.of) ? place.of : existingTabs[0];
    const where = place?.where || "after-tab";

    if (where === "before-tab" || where === "after-tab" || where === "first-tab" || where === "last-tab") {
        return insertTabRelative(inside, name, target, where);
    }

    return insertSplitRelative(inside, { kind: "leaf", tabs: [name], tabIndex: 0, size: 50 }, target, where);
};

/**
 * Takes a tab, its panel (leaf) or the split (row or column) that holds this panel out of `inside`, so that the
 * Layout can show it in a popup window.
 *
 * Returns
 * -------
 * node
 *     The popped out config, whose panels are all expanded since it becomes the root of a window
 * source
 *     The leaf or the split of `inside` that `node` comes from, whose element gives the size of the popup
 * rest
 *     The config left in `inside`, null when nothing is left
 * place
 *     Where `node` goes back when its window closes: next to the tab or the sibling that followed it, otherwise
 *     after the one that preceded it, and null when `node` was the whole of `inside`
 */
export const detachNode = (
    inside: LayoutConfig,
    name: string,
    scope: "tab" | "panel" | "split",
): { node: LayoutConfig; source: LayoutConfig; rest: LayoutConfig | null; place: PanelPlacement | null } | null => {
    const leafPath = findLeafPathByTab(inside, name);
    if (!leafPath) {
        return null;
    }
    const leaf = getNodeAtPath(inside, leafPath) as LeafLayoutConfig;
    const otherTabs = getRenderableTabs(leaf.tabs).filter((tab) => tab !== name);
    const expand = (config: LayoutConfig): LayoutConfig =>
        config.kind === "leaf" ? { ...config, collapsed: false } : { ...config, children: config.children.map(expand) };
    const restOf = (node: LayoutConfig) => {
        const tabs = getLayoutTabs(node);
        return filterPanels(
            getLayoutTabs(inside).filter((tab) => !tabs.includes(tab)),
            inside,
        );
    };

    if (scope === "tab" && otherTabs.length > 0) {
        const node: LayoutConfig = { kind: "leaf", tabs: [name], tabIndex: 0, size: 100 };
        const idx = leaf.tabs.indexOf(name);
        const previous = getRenderableTabs(leaf.tabs.slice(0, idx)).pop();
        const place: PanelPlacement = previous
            ? { where: "after-tab", of: previous }
            : { where: "before-tab", of: otherTabs[0] };
        return { node, source: leaf, rest: restOf(node), place };
    }

    // A panel or a split alone in its parent also takes the empty anchor cells around it, eg the other cells of a grid
    // that the app fills later, so that the panels placed in these cells go into the popup
    let path = scope === "split" ? leafPath.slice(0, -1) : leafPath;
    const parentOf = (path: number[]) => getNodeAtPath(inside, path.slice(0, -1)) as ContainerLayoutConfig;
    while (path.length && parentOf(path).children.filter(isRenderableConfig).length < 2) {
        path = path.slice(0, -1);
    }
    const source = getNodeAtPath(inside, path);
    if (path.length === 0) {
        return { node: expand({ ...source, size: 100 }), source, rest: null, place: null };
    }
    // Since an app fills the cells of a grid in order, the empty cells that follow the panel in its split up to the
    // next shown one also go along, eg the rows of a grid above a table, but not those before it
    const parent = parentOf(path);
    const idx = path[path.length - 1];
    let last = idx;
    while (last + 1 < parent.children.length && !isRenderableConfig(parent.children[last + 1])) last++;
    const node = expand(
        last > idx
            ? { kind: parent.kind, size: 100, children: parent.children.slice(idx, last + 1) }
            : { ...source, size: 100 },
    );
    const next = parent.children.slice(last + 1).find(isRenderableConfig);
    const previous = parent.children.slice(0, idx).filter(isRenderableConfig).pop();
    const horizontal = parent.kind === "row";
    const place: PanelPlacement | null = next
        ? { where: horizontal ? "left" : "top", of: getRenderableTabs(getLayoutTabs(next))[0] }
        : previous
          ? { where: horizontal ? "right" : "bottom", of: getRenderableTabs(getLayoutTabs(previous)).pop()! }
          : null;
    return { node, source, rest: restOf(node), place };
};

/**
 * Puts a config taken out by `detachNode` back into `inside` at `place`, or on the right of everything when the
 * tab of `place` is gone, used when a popup window closes
 */
export const attachNode = (
    inside: LayoutConfig | null,
    node: LayoutConfig,
    place: PanelPlacement | null,
): LayoutConfig => {
    if (!inside || !isRenderableConfig(inside)) {
        return { ...node, size: inside?.size ?? 100 };
    }
    // The main window kept the cells of the popup with their anchor tabs and sizes, eg the cells of a grid, so when
    // each leaf of the popup with panels has an anchor there, its panels go back into the leaf of that anchor
    const kept = new Set(getLayoutTabs(inside).filter(isAnchorTab));
    const leaves = (config: LayoutConfig): LeafLayoutConfig[] =>
        config.kind === "leaf" ? [config] : config.children.flatMap(leaves);
    const shown = leaves(node).filter((leaf) => getRenderableTabs(leaf.tabs).length > 0);
    if (shown.every((leaf) => leaf.tabs.some((tab) => kept.has(tab)))) {
        return shown.reduce((config, popupLeaf) => {
            const anchor = popupLeaf.tabs.find((tab) => kept.has(tab))!;
            const selected = popupLeaf.tabs[popupLeaf.tabIndex];
            return mapLeaves(config, (leaf) => {
                if (!leaf.tabs.includes(anchor)) return leaf;
                const tabs = [...leaf.tabs, ...getRenderableTabs(popupLeaf.tabs)];
                return { ...leaf, tabs, tabIndex: Math.max(0, tabs.indexOf(selected)) };
            });
        }, inside);
    }
    // Otherwise the main window copy of the anchor tabs of the popup is dropped, as the popup brings its own back
    inside = filterPanels(getRenderableTabs(getLayoutTabs(inside)), inside, getLayoutTabs(node).filter(isAnchorTab))!;
    const where = place?.where;
    if (!place || !getLayoutTabs(inside).includes(place.of)) {
        return {
            kind: "row",
            size: inside.size,
            children: [
                { ...inside, size: 50 },
                { ...node, size: 50 },
            ],
        };
    }
    if (where === "left" || where === "right" || where === "top" || where === "bottom") {
        return insertSplitRelative(inside, node, place.of, where);
    }
    // A tab goes back in its former tab list, and several tabs keep their order after the first one
    let next = inside;
    let previous = place.of;
    getRenderableTabs(getLayoutTabs(node)).forEach((tab, i) => {
        next = insertTabRelative(next, tab, previous, i === 0 ? (where as "before-tab" | "after-tab") : "after-tab");
        previous = tab;
    });
    return next;
};

/**
 * Moves a panel within the layout based on a drop zone and panel name.
 *
 * This function traverses the layout config tree, removing the panel from its original position,
 * and re-inserting it based on the provided drop zone. It handles both leaf and container nodes,
 * ensuring proper size calculations and layout updates.
 *
 * @param zone - The drop zone where the panel is to be moved.
 * @param name - The name of the panel being moved.
 * @param inside - The layout config in which the move operation takes place.
 * @returns The updated layout config after moving the panel.
 */
export const movePanel = (zone: Zone | null, name: string, inside: LayoutConfig) => {
    const editLayout = (visitedConfig: LayoutConfig): LayoutConfig | null => {
        let config: LayoutConfig | null = visitedConfig;
        if (config.kind === "leaf" && config.tabs.includes(name)) {
            /* If it's a simple leaf, try to remove the matching tab if it was
             * the tab that was picked by the user (since we're moving it) */
            const newTabs = config.tabs.filter((tabName) => tabName !== name);
            config = {
                ...config,
                tabs: newTabs,
                tabIndex: Math.min(newTabs.length - 1, config.tabIndex),
            };
            if (config.tabs.length === 0) {
                config = null;
            }
        }
        /* If this zone is the zone targeted as drop-zone by the user */
        if (zone && visitedConfig === zone.config) {
            if (config === null) {
                return {
                    kind: "leaf",
                    tabs: [name],
                    tabIndex: 0,
                    size: visitedConfig.size,
                };
            }
            // or it's a container zone
            else if (config.kind === "row" || config.kind === "column") {
                const totalSize = config.children.reduce((a, b) => a + b.size, 0);
                const fraction =
                    config.kind === "column"
                        ? zone.rect.height / zone.element.parentElement!.offsetHeight
                        : zone.rect.width / zone.element.parentElement!.offsetWidth;
                // x / (y + x) = a
                // x = a y + a x
                // x = a y / ( 1 - a )
                const newConfigKind = zone.index === "TOP" || zone.index === "BOTTOM" ? "column" : "row";
                if (config.kind === newConfigKind) {
                    const newZone: LayoutConfig = {
                        kind: "leaf",
                        tabs: [name],
                        tabIndex: 0,
                        size: (totalSize * fraction) / (1 - fraction),
                    };
                    config = {
                        ...config,
                        children:
                            zone.index === "LEFT" || zone.index === "TOP"
                                ? [newZone, ...config.children.map(editLayout).filter((c) => c !== null)]
                                : [...config.children.map(editLayout).filter((c) => c !== null), newZone],
                    } as LayoutConfig;
                } else {
                    const newZone: LayoutConfig = {
                        kind: "leaf",
                        tabs: [name],
                        tabIndex: 0,
                        size: 50,
                    };
                    const oldConfig = {
                        ...config,
                        // Remove the panel that is being moved
                        children: config.children.map(editLayout).filter((c) => c !== null),
                        size: 50,
                    };
                    config = {
                        kind: newConfigKind,
                        children:
                            zone.index === "TOP" || zone.index === "LEFT" ? [newZone, oldConfig] : [oldConfig, newZone],
                        size: config.size,
                    };
                }
            }
            // Or it's a leaf zone
            else if (config.kind === "leaf") {
                if (zone.index === "CENTER") {
                    const newTabs = [...config.tabs.filter((tabName) => tabName !== name), name];
                    config = {
                        ...config,
                        tabs: newTabs,
                        tabIndex: newTabs.length - 1,
                    };
                } else if (zone.index === "TAB") {
                    const newTabs = [...config.tabs];
                    let insertIndex = newTabs.findIndex((tabName) => tabName === zone.before);
                    if (insertIndex === -1) {
                        insertIndex = newTabs.length;
                    }
                    newTabs.splice(insertIndex!, 0, name);
                    config = {
                        ...config,
                        tabs: newTabs,
                        tabIndex: insertIndex!,
                    };
                } else {
                    const newZone: LayoutConfig = {
                        kind: "leaf",
                        tabs: [name],
                        tabIndex: 0,
                        size: 50,
                    };
                    config = {
                        kind: zone.index === "TOP" || zone.index === "BOTTOM" ? "column" : "row",
                        children:
                            zone.index === "TOP" || zone.index === "LEFT"
                                ? [newZone, { ...config, size: 50 }]
                                : [{ ...config, size: 50, }, newZone],
                        size: config.size,
                    };
                }
            }
        }
        // If there is nothing left after removing the dropped zone
        else if (config === null) {
            return null;
        }
        // Otherwise, recurse into the node
        else {
            let hasChanged = false;
            if (config.kind !== "leaf") {
                const children = config.children
                    .map((child) => {
                        const updated = editLayout(child);
                        if (updated !== child) {
                            hasChanged = true;
                        }
                        return updated;
                    })
                    .filter((child) => child !== null) as LayoutConfig[];
                if (hasChanged) {
                    config = { ...config, children };
                }
            }
        }
        if (
            (config.kind === "leaf" && config.tabs.length === 0) ||
            (config.kind !== "leaf" && config.children.length === 0)
        ) {
            return null;
        }
        /* Simplify a node of the layout by flattening row children of rows
         * or column children of columns */
        config = simplifyLayout(config);
        return config;
    };

    return editLayout(inside);
};

/**
 * Filters panels from a layout configuration based on a provided list of panel names.
 *
 * Traverses the layout configuration tree and removes any panels (or tabs within panels)
 * whose names are not included in the specified list. It simplifies nodes by filtering
 * out unwanted tabs and recursively updating container nodes.
 *
 * @param names - An array of panel names that should remain in the layout.
 * @param inside - The layout configuration to filter.
 * @param droppedAnchors - Anchor tabs to remove, the others always remain.
 * @returns The updated layout configuration with only the specified panels, or null if empty.
 */
export const filterPanels = (names: string[], inside: LayoutConfig, droppedAnchors: string[] = []) => {
    const keep = (name: string) => names.includes(name) || (isAnchorTab(name) && !droppedAnchors.includes(name));
    const editLayout = (visitedConfig: LayoutConfig): LayoutConfig | null => {
        let config: LayoutConfig | null = visitedConfig;
        if (
            config.kind === "leaf" &&
            !(config as LeafLayoutConfig).tabs.every(keep)
        ) {
            /* If it's a simple leaf, try to remove the matching tab if it was
             * the tab that was picked by the user (since we're moving it) */
            const tabs = config.tabs.filter(keep);
            config = {
                ...config,
                tabs,
                tabIndex: tabs.length ? Math.min(tabs.length - 1, config.tabIndex) : 0,
            };
            if (config.tabs.length === 0) {
                config = null;
            }
        }
        // If there is nothing left after removing the dropped zone
        if (config === null) {
            return null;
        }
        // Otherwise, recurse into the node
        else {
            let hasChanged = false;
            if (config.kind !== "leaf") {
                const children = config.children
                    .map((child) => {
                        const updated = editLayout(child);
                        if (updated !== child) {
                            hasChanged = true;
                        }
                        return updated;
                    })
                    .filter((child) => child !== null) as LayoutConfig[];
                if (hasChanged) {
                    config = { ...config, children };
                }
            }
        }
        if (
            (config.kind === "leaf" && config.tabs.length === 0) ||
            (config.kind !== "leaf" && config.children.length === 0)
        ) {
            return null;
        }
        /* Simplify a node of the layout by flattening row children of rows
         * or column children of columns */
        config = simplifyLayout(config);
        return config;
    };
    return editLayout(inside);
};

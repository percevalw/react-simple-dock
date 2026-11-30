## Unreleased

- A panel popped out above empty cells of its split, eg the first row of a grid above a table whose other rows stay
  empty until the app fills them, now also takes these cells into its popup, so the panels placed there later open in
  the popup too.
- Closing a popup now puts its panels back into the cells of their anchor tabs in the main window, with the sizes of
  these cells, so a grid popped out and docked back keeps the order and the height of its rows.

## v0.3.1 (2026-11-30)

- New panels now go into the popup that holds the tab of their `place`, eg an anchor tab of a popped out panel,
  instead of the main window. An app that replaces the panels of a popup, eg when they follow the selected row, now
  keeps them in that popup instead of closing it.
- The content of a popup now stays visible when the app hides its main window content through a class of the body,
  eg `body.fullscreen > #main { visibility: hidden }` while it shows a view fullscreen, since the popup copies these
  classes and the elements around the layout.
- A panel popped out alone in its split now takes the empty anchor cells of that split along, eg the other cells of a
  grid that the app fills later, so the panels placed in these cells also open in the popup.

## v0.3.0 (2026-11-28)

- Collapse a panel in place with the icon at the end of its header: the panel shrinks into a strip of its tab
  headers right where it sits (a vertical strip in a row, a horizontal one in a column) and its siblings take the
  freed space. Clicking a tab of the strip expands the panel on that tab. When all the panels of a column or row are
  collapsed, the column or row itself becomes a strip, so that its siblings get the space. In a top | collapsed |
  bottom column, dragging a border next to the strip resizes the top and bottom panels and the strip keeps its height.
- Leaf configs accept `collapsed: true` to start collapsed, e.g. `{"tabs": ["notes"], "collapsed": True}` in Python.
- Pop a panel out into a separate browser window with the icon at the end of its header, e.g. to move it to a second
  screen. The window shows `about:blank` in its address bar, so that it cannot be mistaken for a second copy of the
  app. Its panels look the same as in the main window, since the popup gets its styles and theme as well as the
  classes of the elements around the layout (e.g. the output area of a notebook). Its own header icon, or closing the
  window, puts the panel back where it was.
- Tabs can be dragged between the main window and the popups, and from one popup to another. A popup closes when its
  last tab is dragged out. A tab dropped on a collapsed panel joins its tabs and the panel stays collapsed.
- Breaking: the layout uses the drag and drop of the browser instead of react-dnd, since react-dnd only listens to the
  window it was created in. The `wrapDnd` prop is removed, and an app that has its own react-dnd provider keeps it.
- Right-clicking a tab opens a menu that collapses its panel, or pops out the tab alone, its whole panel or the row or
  column that holds this panel. In a popup, the menu moves the popup back to the main window.
- Apps can control the layout with the `collapsed`, `poppedOut` and `focused` props (`popped_out` in Python), and
  follow it with `onCollapsedChange`, `onPoppedOutChange` and `onFocusedChange`. The `ref` of the Layout has the
  methods `collapse`, `expand`, `toggleCollapse`, `popOut`, `dockBack`, `focus` and `getState`, which a Pret ref made
  in the kernel also calls from Python, e.g. `dock.current.collapse("notes")`.

## v0.2.6

- Removed spurious debug log

## v0.2.5

- Improve drag and drop behavior

## v0.2.4

- Add `Panel.place={{ where, of }}` to declaratively place newly-created panels relative to existing tabs:
    - `where`: "before-tab" | "after-tab" | "first-tab" | "last-tab" | "left" | "right" | "top" | "bottom"
    - `of`: the key of an existing tab to place the new panel relative to.
- Add "anchor" panels (only in the layout config, not rendered) to be able to specify anchor to place new panels relative to.
- Improve resizing behavior for collapsed panels, and allow scroll behavior for tab headers when there are too many to fit in the available space.

## v0.2.0

- Pret: Refacto for pret>=v0.2.0
- API: allow config init shorthands that do not require sizes or orientation:
    ```python
    Layout(
      ...,
      default_config={
        "kind": "row",
        "children": [
            "description",
            {"children": ["notes", "entities"]},
            "note_text",
        ],
      },
    )
    ```
- UI: make the scrollbar auto instead of always visible
- UI: add mobile fallback option collapse_tabs_on_mobile/collapseTabsOnMobile to auto stack all panels in a single tab bar, and optional pass the prioritized tabs to show first

## v0.1.4

- Fixed a bug that prevents resizing a panel in a column whose first children is a row container.
- Default to thin border for panel content.

## v0.1.2

Now wraps the layout into a drag and drop context by default.

## v0.1.1

Minor fix to support dropping a panel on every side of the top-level container.

## v0.1.0

Inception !

At this point, we support:

- nested panels and containers
- drag and drop of panels
- tabs
- reordering of tabs
- header customization

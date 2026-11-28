
import sys
from typing import Any, Callable, Optional, Union, List
from pret.render import stub_component
from pret.marshal import make_stub_js_module, js

__version__ = "0.3.0"
_py_package_name = "pret-simple-dock"
_js_package_name = "react-simple-dock"
_js_global_name = "SimpleDock"

make_stub_js_module("SimpleDock", "pret-simple-dock", "react-simple-dock", __version__, __name__)

if sys.version_info >= (3, 8):
    from typing import Literal
else:
    from typing_extensions import Literal

props_mapping = {
 "default_config": "defaultConfig",
 "collapse_tabs_on_mobile": "collapseTabsOnMobile",
 "popped_out": "poppedOut",
 "on_collapsed_change": "onCollapsedChange",
 "on_popped_out_change": "onPoppedOutChange",
 "on_focused_change": "onFocusedChange",
}

@stub_component(js.SimpleDock.Layout, props_mapping)
def Layout(
    *children,
    default_config: Any,
    key: Union[str, int],
    collapse_tabs_on_mobile: Union[bool, List[str]] = True,
    collapsed: Optional[List[str]] = None,
    popped_out: Optional[List[str]] = None,
    focused: Optional[str] = None,
    on_collapsed_change: Optional[Callable[[List[str]], None]] = None,
    on_popped_out_change: Optional[Callable[[List[str]], None]] = None,
    on_focused_change: Optional[Callable[[Optional[str]], None]] = None,
    ref: Any = None,
):
    """
    Main layout component that organizes panels and handles drag and drop.
    
    The Layout component takes child panel components, constructs an initial layout configuration,
    and renders the panel structure using NestedPanel. Panels can be popped out into popup windows,
    and their tabs dragged between all the windows of the layout.

    The props `collapsed`, `popped_out` and `focused` apply when their value changes, and the
    callbacks run when the user changes them, so that an app can keep them in a state, e.g.
    `collapsed=collapsed, on_collapsed_change=set_collapsed` with `use_state`. The callbacks run
    in the browser, decorate them with `server_only` to run them in the kernel.
    
    Parameters
    ----------
    default_config: Any
        The default layout configuration to use.
    collapse_tabs_on_mobile: Union[bool, List[str]]
        A boolean flag to auto collapse tabs on mobile devices (default: true)
        and override the default layout configuration.
        If set to a list of strings, it will show the specified tabs first, and add
        the rest at the end of the tab bar.
    collapsed: Optional[List[str]]
        Names of the tabs whose panel is collapsed, the other panels expand.
    popped_out: Optional[List[str]]
        Names of the tabs shown in popup windows. A panel pops out as a whole when all its
        tabs are listed, and a popup docks back when none of its tabs is listed. Browsers
        only open popups during a click.
    focused: Optional[str]
        Name of the tab to select and focus, in its window.
    on_collapsed_change: Optional[Callable[[List[str]], None]]
        Called with the names of the tabs of the collapsed panels.
    on_popped_out_change: Optional[Callable[[List[str]], None]]
        Called with the names of the tabs shown in popup windows.
    on_focused_change: Optional[Callable[[Optional[str]], None]]
        Called with the active tab of the panel the user last clicked in.
    ref: Any
        Ref from `use_ref`, whose `current` has the methods `collapse(name)`, `expand(name)`,
        `toggleCollapse(name)`, `popOut(name, scope)` with scope `"tab"`, `"panel"` or `"split"`,
        `dockBack(name)`, `focus(name)` and `getState()`. A ref made in the kernel calls them
        from Python, e.g. `dock.current.collapse("notes")`.
"""
@stub_component(js.SimpleDock.Panel, props_mapping)
def Panel(*children, header: Union[str, int, float, Any, bool], key: Union[str, int], name: str, place: Any = None):
    """
    A Panel component.
    
    This component represents a Panel within the layout.
    
    Parameters
    ----------
    header: Union[str, int, float, Any, bool]
        The content to render in the panel header.
    name: str
        The unique identifier of the panel.
    place: Any
        Optional placement hint applied when this panel appears in the layout.
        Expected shape: `{"where": ..., "of": ...}`, with `where` being either:

        - `"before-tab"`: insert before the referenced tab in the same tab list.
        - `"after-tab"`: insert after the referenced tab in the same tab list.
        - `"start-tab"`: insert at the start of the referenced tab list.
        - `"end-tab"`: insert at the end of the referenced tab list.
        - `"left"`, `"right"`, `"top"`, `"bottom"`: split around the leaf that contains the referenced tab.

        and `of` is the target panel key (or virtual anchor key, e.g. `"@anchor-1"`).
"""

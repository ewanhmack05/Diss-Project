# Right-clicks

Every right-click in the viewer and on the documentation page is ours. Where
there's something worth doing, it opens a menu. Everywhere else nothing opens,
and the browser's own menu is held back. **Shift+right-click** still gets the
browser's, for Inspect or spelling suggestions.

A menu never repeats a button that's already beside it, or what a plain click
does.

## Everywhere

| Right-click | Menu |
| --- | --- |
| The slide | The [shortcut wheel](shortcut-wheel.md) |
| A toolbar button | Open docked, or Bring to front and Dock while it's open, and Put on or Take off the wheel |
| A panel's title bar | Dock, or Float and Move to while it's docked, and Close other panels |
| A box you type in | Cut, Copy, Paste and Select all, whichever apply |
| Highlighted text | Copy. It wins over the menu of whatever it's in |
| A link in the documentation | Open in new tab, Copy link |
| A heading in the documentation | Copy link to this section |
| A code block in the documentation | Copy code |

What each panel has is in
[Right-click menus](breakdown/image-viewer.md#right-click-menus).

## How it works

- `panel/RightClicks.tsx` is on the page once. It catches a right-click before
  anything else to deal with boxes and highlighted text, and again after
  everything else to hold the browser's menu back.
- `panel/RightClickMenu.tsx` is how everything else gets a menu:
  `RightClickRow` for a row, `useRightClickMenu` for anything else. Inside
  something else with a menu, the inner one wins. The items can be a function of
  what was pointed at, which the documentation uses.
- `panel/useCopyText.ts` copies some text and says so in a toast.
- `toolbar/panelMenu.ts` has the toolbar's and title bars' items.
- A box keeps the focus while its menu is open, as leaving some of them saves or
  closes them. Up or down goes into the menu, and typing closes it.

## Where it can fall short

- **Paste** needs the browser's permission, which Chrome asks for the first
  time. If it's refused, a toast says to use Ctrl+V.
- **Spelling suggestions** are only in the browser's own menu.
- Firefox can be set to always show its own menu, and Shift+right-click there
  can't be held back by any page.

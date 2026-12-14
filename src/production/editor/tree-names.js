// symbiote-ui's tree rows (`sn-tree-view`, at the pinned commit) take their accessible name from all of their content:
// the icon's ligature text and the action buttons as well as the label. Until the library names its rows, the editor's
// trees name each row by what it shows as text: its label, its kind and its badges.

/**
 * Names every row of a tree now and whenever the tree draws its rows again. Returns a function that stops it.
 *
 * @param {HTMLElement} tree an `sn-tree-panel` or `sn-tree-view`
 */
export function nameTreeRows(tree) {
  let name = () => {
    for (let row of tree.querySelectorAll('[role="treeitem"]')) {
      let parts = [...row.querySelectorAll(':scope > :is(.sn-tree-label, .sn-tree-kind:not([hidden])), :scope > .sn-tree-badges:not([hidden]) > .sn-tree-badge')]
        .map((part) => part.textContent.trim())
        .filter(Boolean);
      let text = parts.join(', ');
      if (row.getAttribute('aria-label') !== text) row.setAttribute('aria-label', text);
    }
  };
  let observer = new MutationObserver(name);
  observer.observe(tree, {
    childList: true,
    subtree: true,
  });
  name();
  return () => observer.disconnect();
}

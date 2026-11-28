// Tiny DOM builder: text always goes in as text nodes, never parsed as HTML,
// so data can't inject markup or scripts.
//   el('span', { class: 'dot' }, 'text', el('b', {}, 'bold'))
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children.map((c) => (c instanceof Node ? c : String(c))));
  return node;
}

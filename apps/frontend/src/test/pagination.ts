/**
 * Drives the `<wa-pagination>` control from a test. Its buttons live in a
 * shadow root that happy-dom cannot click through, so the test moves the page
 * the way the component itself does: set the property, emit the event.
 */
export function changePage(container: ParentNode, page: number): void {
  const control = container.querySelector('wa-pagination');
  if (control === null) throw new Error('No pagination control is rendered');
  Reflect.set(control, 'page', page);
  control.dispatchEvent(new CustomEvent('wa-page-change', { bubbles: true }));
}

/**
 * The page the control currently presents. React writes `page` as a property
 * once the element has one, and as an attribute until then.
 */
export function currentPage(container: ParentNode): number | null {
  const control = container.querySelector('wa-pagination');
  if (control === null) return null;
  const value: unknown = Reflect.get(control, 'page');
  if (typeof value === 'number') return value;
  const attribute = control.getAttribute('page');
  return attribute === null ? null : Number(attribute);
}

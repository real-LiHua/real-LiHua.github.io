import { parseSavedOutlinePosition, positionOutlinePanel } from "./post-outline-state";

interface OutlineDragRefs {
  widget: HTMLElement;
  toggle: HTMLButtonElement;
  panel: HTMLElement;
  status: HTMLElement;
}

interface DragState {
  activePointer: number | null;
  isDragging: boolean;
  offsetX: number;
  offsetY: number;
  startX: number;
  startY: number;
}

/**
 * Create the initial drag state.
 * @returns {DragState} The initial drag state.
 */
function createDragState(): DragState {
  return {
    activePointer: null,
    isDragging: false,
    offsetX: 0,
    offsetY: 0,
    startX: 0,
    startY: 0,
  };
}

/**
 * Reset drag state.
 * @param {DragState} state - The drag state.
 * @param {HTMLButtonElement} toggle - The toggle button.
 * @param {boolean} suppressNextClick - Whether to suppress the next click.
 */
function resetDragState(
  state: DragState,
  toggle: HTMLButtonElement,
  suppressNextClick: boolean,
): void {
  state.isDragging = false;
  state.activePointer = null;
  delete toggle.dataset.dragging;
  if (suppressNextClick) {
    window.setTimeout(() => {
      // No-op: click suppression handled inline
    }, 0);
  }
}

/**
 * Set the outline widget position.
 * @param {HTMLElement} widget - The widget element.
 * @param {number} left - The left position.
 * @param {number} top - The top position.
 */
function setOutlinePosition(widget: HTMLElement, left: number, top: number): void {
  const rect = widget.getBoundingClientRect();
  widget.style.transform = "none";
  widget.style.left = `${Math.min(
    Math.max(0, left),
    Math.max(0, window.innerWidth - rect.width),
  )}px`;
  widget.style.top = `${Math.min(
    Math.max(0, top),
    Math.max(0, window.innerHeight - rect.height),
  )}px`;
  widget.style.right = "auto";
  widget.style.bottom = "auto";
}

/**
 * Save the outline widget position to localStorage.
 * @param {HTMLElement} widget - The widget element.
 * @param {HTMLElement} status - The status display element.
 */
function saveOutlinePosition(widget: HTMLElement, status: HTMLElement): void {
  const rect = widget.getBoundingClientRect();
  try {
    localStorage.setItem(
      "article-outline-position-v2",
      JSON.stringify({ left: rect.left, top: rect.top }),
    );
  } catch {
    status.textContent = "无法保存目录按钮位置，刷新后将恢复默认位置";
  }
}

/**
 * Restore the outline widget position from localStorage.
 * @param {HTMLElement} widget - The widget element.
 * @param {HTMLElement} status - The status display element.
 */
function restoreOutlinePosition(widget: HTMLElement, status: HTMLElement): void {
  try {
    const savedPosition = localStorage.getItem("article-outline-position-v2");
    let position: { left: number; top: number } | null = null;
    if (savedPosition !== null && savedPosition !== "") {
      position = parseSavedOutlinePosition(JSON.parse(savedPosition));
    }
    if (position) {
      setOutlinePosition(widget, position.left, position.top);
    }
  } catch {
    status.textContent = "无法读取已保存的目录按钮位置";
  }
}

/**
 * Apply the drag position to the widget and panel.
 * @param {PointerEvent} event - The pointer event.
 * @param {DragState} state - The drag state.
 * @param {{ widget: HTMLElement; toggle: HTMLButtonElement; panel: HTMLElement }} refs - The element refs.
 */
function applyDragPosition(
  event: PointerEvent,
  state: DragState,
  refs: { widget: HTMLElement; toggle: HTMLButtonElement; panel: HTMLElement },
): void {
  setOutlinePosition(refs.widget, event.clientX - state.offsetX, event.clientY - state.offsetY);
  positionOutlinePanel(refs.panel, refs.toggle);
}

/**
 * Handle pointer move during drag.
 * @param {PointerEvent} event - The pointer event.
 * @param {DragState} state - The drag state.
 * @param {{ widget: HTMLElement; toggle: HTMLButtonElement; panel: HTMLElement }} refs - The element refs.
 */
function onPointerMove(
  event: PointerEvent,
  state: DragState,
  refs: { widget: HTMLElement; toggle: HTMLButtonElement; panel: HTMLElement },
): void {
  if (event.pointerId !== state.activePointer) {
    return;
  }
  const deltaX = event.clientX - state.startX;
  const deltaY = event.clientY - state.startY;
  if (!state.isDragging && Math.hypot(deltaX, deltaY) > 6) {
    state.isDragging = true;
    refs.toggle.dataset.dragging = "true";
  }
  if (!state.isDragging) {
    return;
  }
  applyDragPosition(event, state, refs);
}

/**
 * Handle pointer up to finish a drag.
 * @param {PointerEvent} event - The pointer event.
 * @param {DragState} state - The drag state.
 * @param {{ widget: HTMLElement; status: HTMLElement; toggle: HTMLButtonElement }} refs - The element refs.
 */
function onPointerUp(
  event: PointerEvent,
  state: DragState,
  refs: { widget: HTMLElement; status: HTMLElement; toggle: HTMLButtonElement },
): void {
  if (event.pointerId !== state.activePointer) {
    return;
  }
  const wasDragging = state.isDragging;
  if (wasDragging) {
    saveOutlinePosition(refs.widget, refs.status);
  }
  resetDragState(state, refs.toggle, wasDragging);
}

/**
 * Set up drag behavior for the outline widget.
 * @param {OutlineDragRefs} refs - The outline widget element references.
 */
export function setupOutlineDrag(refs: OutlineDragRefs): void {
  const { widget, toggle, panel, status } = refs;
  const state = createDragState();

  restoreOutlinePosition(widget, status);

  toggle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || state.activePointer !== null) {
      return;
    }
    state.activePointer = event.pointerId;
    state.startX = event.clientX;
    state.startY = event.clientY;
    const rect = widget.getBoundingClientRect();
    state.offsetX = event.clientX - rect.left;
    state.offsetY = event.clientY - rect.top;
  });

  window.addEventListener("pointermove", (event) => {
    onPointerMove(event, state, { panel, toggle, widget });
  });

  window.addEventListener("pointerup", (event) => {
    onPointerUp(event, state, { status, toggle, widget });
  });
  window.addEventListener("pointercancel", (event) => {
    if (event.pointerId === state.activePointer) {
      resetDragState(state, toggle, false);
    }
  });
  window.addEventListener("blur", () => {
    resetDragState(state, toggle, false);
  });
}

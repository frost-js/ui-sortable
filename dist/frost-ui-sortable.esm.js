import { BaseComponent, getPosition, initComponent } from "@fr0st/ui";
import $ from "@fr0st/query";

// src/helpers.js
/** @import { SortableEventData } from './sortable.js'; */
var cursorLocks = /* @__PURE__ */ new WeakMap();
/**
* Finds the nearest candidate and keeps its measured bounds for the swap decision.
* @param {HTMLElement[]} items The sortable items.
* @param {HTMLElement} target The dragged item to skip.
* @param {{x: number, y: number}} position The pointer in page coordinates.
* @returns {{item: HTMLElement, rect: DOMRect}|undefined} The closest item and its bounds.
*/
function getNearestItem(items, target, position) {
	let nearest;
	let distance = 1e400;
	for (const item of items) {
		if (item === target) continue;
		const rect = $.rect(item, { offset: true });
		const dx = rect.left + rect.width / 2 - position.x;
		const dy = rect.top + rect.height / 2 - position.y;
		const squared = dx * dx + dy * dy;
		if (squared < distance) {
			distance = squared;
			nearest = {
				item,
				rect
			};
		}
	}
	return nearest;
}
/**
* Moves an item only when the requested position changes.
* @param {HTMLElement} parent The receiving list.
* @param {HTMLElement} item The dragged item.
* @param {Node|null} reference The following sibling, or null to append.
*/
function moveItem(parent, item, reference) {
	if (reference === item || item.parentNode === parent && item.nextSibling === reference) return;
	if (typeof parent.moveBefore === "function" && $.isConnected(item) && $.isConnected(parent)) parent.moveBefore(item, reference);
	else if (reference) $.before(reference, item);
	else $.append(parent, item);
}
/**
* Resets the cursor style for a collection of elements.
* @param {Iterable<HTMLElement>} nodes The elements to restore.
*/
function resetCursor(nodes) {
	for (const node of nodes) {
		const release = cursorLocks.get(node);
		if (!release) continue;
		release();
		cursorLocks.delete(node);
	}
}
/**
* Sets the cursor style for a collection of elements.
* @param {Iterable<HTMLElement>} nodes The elements to update.
* @param {string} cursor The cursor style.
*/
function setCursor(nodes, cursor) {
	for (const node of nodes) if (cursorLocks.has(node)) $.setStyle(node, { cursor });
	else cursorLocks.set(node, $.setStyleLock(node, "cursor", cursor));
}
/**
* Triggers a Sortable event with its data and detail payloads.
* @param {HTMLElement} node The event target.
* @param {string} name The event name without its namespace.
* @param {SortableEventData} data The sorting event data.
*/
function triggerSortableEvent(node, name, data) {
	$.triggerEvent(node, `${name}.ui.sortable`, {
		data,
		detail: {
			target: data.item,
			...data
		}
	});
}

// src/sortable.js
var document = $.getContext();
var window = $.getWindow();
/** @typedef {'x'|'y'} SortableAxis */
/**
* @typedef {object} SortableOptions
* @property {SortableAxis|null} [axis=null] The axis used to determine item placement.
* @property {string} [cancel='input, textarea, button, select, option'] The selector for elements that cannot start a sort.
* @property {string|null} [connectWith=null] The selector for connected Sortable containers.
* @property {string} [cursor='auto'] The cursor applied to sortable items or handles.
* @property {boolean} [disabled=false] Whether sorting is initially disabled.
* @property {boolean} [dropOnEmpty=true] Whether connected empty containers accept items.
* @property {string|null} [handle=null] The handle selector within each sortable item.
* @property {string|null} [helperClass='bg-body-tertiary'] The class applied to an item while it is being sorted.
* @property {string} [items=':scope > li'] The selector for sortable items.
* @property {boolean} [scroll=true] Whether to scroll the window while sorting near an edge.
* @property {number} [scrollSensitivity=20] The distance from a window edge that starts scrolling, in pixels.
* @property {number} [scrollSpeed=5] The scroll distance applied per animation frame, in pixels.
* @property {number} [swapThreshold=0.25] The fraction of an item crossed before swapping, from `0` to `1`.
*/
/**
* @typedef {object} SortableEventData
* @property {HTMLElement} item The item being sorted.
* @property {HTMLElement} from The previous or original Sortable container.
* @property {HTMLElement} to The next or final Sortable container.
* @property {number} oldIndex The previous or original item index.
* @property {number} newIndex The next or final item index.
*/
/**
* Controls a sortable collection of elements.
* @augments {BaseComponent<SortableOptions>}
*/
var Sortable = class extends BaseComponent {
	/** @type {SortableOptions} */
	static defaults = {
		axis: null,
		cancel: "input, textarea, button, select, option",
		connectWith: null,
		cursor: "auto",
		disabled: false,
		dropOnEmpty: true,
		handle: null,
		helperClass: "bg-body-tertiary",
		items: ":scope > li",
		scroll: true,
		scrollSensitivity: 20,
		scrollSpeed: 5,
		swapThreshold: .25
	};
	#currentIndex;
	#currentSortable = null;
	#dragging;
	#enabled;
	#initialCursorNodes = [];
	#pos = null;
	#scrollFrame = null;
	#selector;
	#startIndex;
	#target = null;
	/**
	* Creates a Sortable.
	* @param {HTMLElement} node The sortable container.
	* @param {SortableOptions} [options] The Sortable options.
	*/
	constructor(node, options) {
		super(node, options);
		try {
			this.#selector = this.options.handle ? `:is(${this.options.items}) :is(${this.options.handle})` : this.options.items;
			this.#dragging = false;
			this.#enabled = !this.options.disabled;
			this.#initialCursorNodes = $.find(this.#selector, this.node);
			setCursor(this.#initialCursorNodes, this.options.cursor);
			this.#events();
			this.#initialCursorNodes = null;
		} catch (error) {
			this.dispose();
			throw error;
		}
	}
	/**
	* Disables the Sortable.
	*/
	disable() {
		this.#enabled = false;
	}
	/** @inheritdoc */
	dispose() {
		if (!this.node) return;
		resetCursor(this.#initialCursorNodes ?? $.find(this.#selector, this.node));
		if (this.#target && this.options.helperClass) $.removeClass(this.#target, this.options.helperClass);
		this.#resetDrag();
		this.#initialCursorNodes = null;
		super.dispose();
	}
	/**
	* Enables the Sortable.
	*/
	enable() {
		this.#enabled = true;
	}
	/**
	* Gets the Sortable item elements.
	* @returns {HTMLElement[]} The Sortable item elements.
	*/
	items() {
		return $.find(this.options.items, this.node);
	}
	/**
	* Checks whether the window should scroll while sorting.
	*/
	#checkScroll() {
		this.#scrollFrame = null;
		if (!this.node || !this.#dragging || !this.#target || !this.#pos) return;
		const originalX = $.getScrollX(window);
		const originalY = $.getScrollY(window);
		const windowHeight = $.height(window);
		const windowWidth = $.width(window);
		let offsetX = originalX;
		let offsetY = originalY;
		if (this.#pos.y < originalY + this.options.scrollSensitivity) offsetY = Math.max(0, originalY - this.options.scrollSpeed);
		else if (this.#pos.y > originalY + windowHeight - this.options.scrollSensitivity) {
			const docHeight = $.height(document, { boxSize: $.SCROLL_BOX });
			const maxY = Math.max(0, docHeight - windowHeight);
			offsetY = Math.min(maxY, originalY + this.options.scrollSpeed);
		}
		if (this.#pos.x < originalX + this.options.scrollSensitivity) offsetX = Math.max(0, originalX - this.options.scrollSpeed);
		else if (this.#pos.x > originalX + windowWidth - this.options.scrollSensitivity) {
			const docWidth = $.width(document, { boxSize: $.SCROLL_BOX });
			const maxX = Math.max(0, docWidth - windowWidth);
			offsetX = Math.min(maxX, originalX + this.options.scrollSpeed);
		}
		if (offsetX === originalX && offsetY === originalY) return;
		window.scrollTo({
			left: offsetX,
			top: offsetY,
			behavior: "instant"
		});
		const deltaX = offsetX - originalX;
		const deltaY = offsetY - originalY;
		this.#pos.x += deltaX;
		this.#pos.y += deltaY;
		this.#updatePlacement(deltaX, deltaY);
		this.#scheduleScroll();
	}
	/**
	* Attaches events for the Sortable.
	*/
	#events() {
		const downHandler = (event) => {
			const cancelled = this.options.cancel && ($.is(event.target, this.options.cancel) || $.is(event.currentTarget, this.options.cancel) || $.closest(event.target, this.options.cancel, this.node).length);
			if (event.button || !this.#enabled || cancelled || $.getDataset(this.node, "uiDragging")) return false;
			this.#target = this.options.handle ? this.items().find((node) => $.hasDescendent(node, event.currentTarget)) : event.currentTarget;
			if (!this.#target) return false;
		};
		const moveHandler = (event) => {
			if (!this.node || !this.#target) return;
			const previousPos = this.#pos;
			this.#pos = getPosition(event);
			const deltaX = previousPos ? this.#pos.x - previousPos.x : 0;
			const deltaY = previousPos ? this.#pos.y - previousPos.y : 0;
			if (!this.#dragging) {
				this.#dragging = true;
				this.#currentSortable = this.node;
				this.#startIndex = this.items().indexOf(this.#target);
				this.#currentIndex = this.#startIndex;
				$.setDataset(this.node, { uiDragging: true });
				/** @type {SortableEventData} */
				const eventData = {
					item: this.#target,
					from: this.node,
					to: this.node,
					oldIndex: this.#startIndex,
					newIndex: this.#startIndex
				};
				triggerSortableEvent(this.node, "sort", eventData);
				if (!this.node) return;
				if (this.options.helperClass) $.addClass(this.#target, this.options.helperClass);
			}
			this.#updatePlacement(deltaX, deltaY);
			this.#scheduleScroll();
		};
		const upHandler = (event) => {
			if (!this.node) return;
			if (!this.#dragging) {
				this.#target = null;
				return;
			}
			if (event.type === "mouseup") event.preventDefault();
			const source = this.node;
			const destination = this.#currentSortable;
			/** @type {SortableEventData} */
			const eventData = {
				item: this.#target,
				from: source,
				to: destination,
				oldIndex: this.#startIndex,
				newIndex: this.#currentIndex
			};
			triggerSortableEvent(destination, "sorted", eventData);
			if (!this.node) return;
			if (this.options.helperClass) $.removeClass(this.#target, this.options.helperClass);
			if (source !== destination) {
				triggerSortableEvent(source, "update", eventData);
				if (this.node) triggerSortableEvent(destination, "update", eventData);
			} else if (this.#currentIndex !== this.#startIndex) triggerSortableEvent(destination, "update", eventData);
			if (this.node) this.#resetDrag();
		};
		const dragHandler = $.mouseDragFactory(downHandler, moveHandler, upHandler);
		this.listen(this.node, "mousedown.ui.sortable touchstart.ui.sortable", dragHandler, { delegate: this.#selector });
		this.listen(this.node, "receive.ui.sortable", () => {
			setCursor($.find(this.#selector, this.node), this.options.cursor);
		});
	}
	/**
	* Resets the active drag state.
	*/
	#resetDrag() {
		if (this.#scrollFrame !== null) window.cancelAnimationFrame(this.#scrollFrame);
		if (this.#dragging && this.node) $.removeDataset(this.node, "uiDragging");
		this.#currentIndex = null;
		this.#currentSortable = null;
		this.#dragging = false;
		this.#pos = null;
		this.#scrollFrame = null;
		this.#startIndex = null;
		this.#target = null;
	}
	/**
	* Schedules the next auto-scroll update.
	*/
	#scheduleScroll() {
		if (!this.node || !this.options.scroll || !this.#dragging || this.#scrollFrame !== null) return;
		this.#scrollFrame = window.requestAnimationFrame(() => {
			this.#checkScroll();
		});
	}
	/**
	* Updates item placement and sorting events for the current pointer position.
	* @param {number} deltaX The horizontal pointer movement.
	* @param {number} deltaY The vertical pointer movement.
	*/
	#updatePlacement(deltaX, deltaY) {
		let nearestSortable = this.node;
		if (this.options.connectWith) {
			const connected = $.find(this.options.connectWith).filter((node) => node !== this.node).filter((node) => {
				const sortable = this.constructor.init(node);
				return sortable.#enabled && (sortable.options.dropOnEmpty || sortable.items().length);
			});
			if (connected.length) nearestSortable = $.nearestTo([this.node, ...connected], this.#pos.x, this.#pos.y, { offset: true });
		}
		const nearestInstance = this.constructor.init(nearestSortable);
		const nearest = getNearestItem(nearestInstance.items(), this.#target, this.#pos);
		if (nearest) this.#updateTarget(nearest.item, nearest.rect, deltaX, deltaY);
		else if (nearestSortable !== this.#currentSortable) moveItem(nearestSortable, this.#target, null);
		else return;
		const newIndex = nearestInstance.items().indexOf(this.#target);
		if (nearestSortable !== this.#currentSortable) {
			const previousSortable = this.#currentSortable;
			const { handle } = this.constructor.init(previousSortable).options;
			resetCursor(handle ? $.find(handle, this.#target) : [this.#target]);
			/** @type {SortableEventData} */
			const eventData = {
				item: this.#target,
				from: previousSortable,
				to: nearestSortable,
				oldIndex: this.#currentIndex,
				newIndex
			};
			triggerSortableEvent(previousSortable, "send", eventData);
			if (!this.node) return;
			triggerSortableEvent(nearestSortable, "receive", eventData);
		} else if (this.#currentIndex !== newIndex) {
			/** @type {SortableEventData} */
			const eventData = {
				item: this.#target,
				from: nearestSortable,
				to: nearestSortable,
				oldIndex: this.#currentIndex,
				newIndex
			};
			triggerSortableEvent(nearestSortable, "sorting", eventData);
		}
		if (!this.node) return;
		this.#currentIndex = newIndex;
		this.#currentSortable = nearestSortable;
	}
	/**
	* Moves the target relative to the nearest item.
	* @param {HTMLElement} nearestItem The nearest item.
	* @param {DOMRect} nearestRect The bounds measured during the nearest-item search.
	* @param {number} deltaX The horizontal pointer movement.
	* @param {number} deltaY The vertical pointer movement.
	*/
	#updateTarget(nearestItem, nearestRect, deltaX, deltaY) {
		const { x, y } = this.#pos;
		const targetCenter = this.options.axis ? null : $.center(this.#target, { offset: true });
		const threshold = Math.min(1, Math.max(0, this.options.swapThreshold));
		let thresholdX = .5;
		let thresholdY = .5;
		if (deltaX) thresholdX = deltaX > 0 ? threshold : 1 - threshold;
		if (deltaY) thresholdY = deltaY > 0 ? threshold : 1 - threshold;
		let method;
		if (this.options.axis === "y" || targetCenter && nearestRect.left + nearestRect.width / 2 === targetCenter.x) method = y < nearestRect.top + nearestRect.height * thresholdY ? "before" : "after";
		else if (this.options.axis === "x" || targetCenter && nearestRect.top + nearestRect.height / 2 === targetCenter.y) method = x < nearestRect.left + nearestRect.width * thresholdX ? "before" : "after";
		else {
			const swapX = nearestRect.left + nearestRect.width * thresholdX;
			const swapY = nearestRect.top + nearestRect.height * thresholdY;
			method = x < swapX && y < swapY ? "before" : "after";
		}
		const reference = method === "before" ? nearestItem : nearestItem.nextSibling;
		moveItem(nearestItem.parentNode, this.#target, reference);
	}
};

// src/index.js
initComponent("sortable", Sortable);
var src_default = Sortable;

export { src_default as default };
//# sourceMappingURL=frost-ui-sortable.esm.js.map
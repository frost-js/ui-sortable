/** @import { SortableEventData } from './sortable.js'; */

import $ from '@fr0st/query';

const cursorLocks = new WeakMap();

/**
 * Finds the nearest candidate and keeps its measured bounds for the swap decision.
 * @param {HTMLElement[]} items The sortable items.
 * @param {HTMLElement} target The dragged item to skip.
 * @param {{x: number, y: number}} position The pointer in page coordinates.
 * @returns {{item: HTMLElement, rect: DOMRect}|undefined} The closest item and its bounds.
 */
export function getNearestItem(items, target, position) {
    let nearest;
    let distance = Infinity;

    for (const item of items) {
        if (item === target) {
            continue;
        }

        const rect = $.rect(item, { offset: true });
        const dx = rect.left + rect.width / 2 - position.x;
        const dy = rect.top + rect.height / 2 - position.y;
        const squared = dx * dx + dy * dy;
        if (squared < distance) {
            distance = squared;
            nearest = { item, rect };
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
export function moveItem(parent, item, reference) {
    if (reference === item || (item.parentNode === parent && item.nextSibling === reference)) {
        return;
    }

    if (typeof parent.moveBefore === 'function' && $.isConnected(item) && $.isConnected(parent)) {
        parent.moveBefore(item, reference);
    } else if (reference) {
        $.before(reference, item);
    } else {
        $.append(parent, item);
    }
}

/**
 * Resets the cursor style for a collection of elements.
 * @param {Iterable<HTMLElement>} nodes The elements to restore.
 */
export function resetCursor(nodes) {
    for (const node of nodes) {
        const release = cursorLocks.get(node);

        if (!release) {
            continue;
        }

        release();
        cursorLocks.delete(node);
    }
}

/**
 * Sets the cursor style for a collection of elements.
 * @param {Iterable<HTMLElement>} nodes The elements to update.
 * @param {string} cursor The cursor style.
 */
export function setCursor(nodes, cursor) {
    for (const node of nodes) {
        if (cursorLocks.has(node)) {
            $.setStyle(node, { cursor });
        } else {
            cursorLocks.set(node, $.setStyleLock(node, 'cursor', cursor));
        }
    }
}

/**
 * Triggers a Sortable event with its data and detail payloads.
 * @param {HTMLElement} node The event target.
 * @param {string} name The event name without its namespace.
 * @param {SortableEventData} data The sorting event data.
 */
export function triggerSortableEvent(node, name, data) {
    $.triggerEvent(node, `${name}.ui.sortable`, {
        data,
        detail: {
            target: data.item,
            ...data,
        },
    });
}

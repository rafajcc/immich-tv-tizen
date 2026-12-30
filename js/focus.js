/*
 * Remote-friendly focus management for the main shell: a vertical navigation
 * rail on the left and a grid/list of focusable items in the content area.
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;

  var navEl = null;
  var contentEl = null;
  var onNavSelect = null;

  var navItems = [];
  var navIndex = 0;
  var activeNavIndex = 0;

  var items = [];
  var rows = null;
  var index = 0;
  var columns = 1;
  var mode = 'grid';
  var handlers = {};
  var zone = 'content';
  var enabled = true;

  function slice(list) {
    return Array.prototype.slice.call(list || []);
  }

  function hasClass(el, name) {
    return el && el.classList && el.classList.contains(name);
  }

  function removeFocused() {
    var i;
    for (i = 0; i < navItems.length; i++) {
      navItems[i].classList.remove('focused');
    }
    for (i = 0; i < items.length; i++) {
      items[i].classList.remove('focused');
    }
  }

  function ensureVisible(el) {
    if (!el || !el.scrollIntoView) return;
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch (e) {
      el.scrollIntoView(false);
    }
  }

  /**
   * Scroll the content area only by the minimum needed to keep the focused
   * item inside the viewport. Chromium 63 ignores the options object of
   * scrollIntoView and snaps the element to the top, which made whole rows
   * disappear whenever the remote moved down one row.
   */
  function ensureContentVisible(el) {
    if (!el || !el.getBoundingClientRect || !contentEl) return;
    var margin = 24;
    var viewRect = contentEl.getBoundingClientRect();
    var rect = el.getBoundingClientRect();
    var scroll = contentEl.scrollTop;
    var top = rect.top - viewRect.top + scroll;
    var bottom = top + rect.height;
    var viewportBottom = scroll + viewRect.height;

    if (top < scroll + margin) {
      contentEl.scrollTop = Math.max(0, top - margin);
    } else if (bottom > viewportBottom - margin) {
      contentEl.scrollTop = Math.max(0, bottom - viewRect.height + margin);
    }
  }

  function apply() {
    if (!enabled) return;
    removeFocused();
    if (zone === 'nav' && navItems[navIndex]) {
      navItems[navIndex].classList.add('focused');
      ensureVisible(navItems[navIndex]);
      return;
    }
    if (items[index]) {
      items[index].classList.add('focused');
      ensureContentVisible(items[index]);
    }
  }

  function notifyFocus() {
    if (typeof handlers.onFocus === 'function') {
      handlers.onFocus(index, items[index]);
    }
  }

  function init(options) {
    navEl = options.navEl;
    contentEl = options.contentEl;
    onNavSelect = options.onNavSelect;
    navItems = slice(navEl.querySelectorAll('[data-view]'));
  }

  function setNavIndexByView(view) {
    for (var i = 0; i < navItems.length; i++) {
      if (navItems[i].getAttribute('data-view') === view) {
        activeNavIndex = i;
        return;
      }
    }
  }

  function setActiveView(view) {
    var i;
    setNavIndexByView(view);
    navIndex = activeNavIndex;
    for (i = 0; i < navItems.length; i++) {
      if (i === activeNavIndex) {
        navItems[i].classList.add('active');
      } else {
        navItems[i].classList.remove('active');
      }
    }
  }

  function setContent(config) {
    config = config || {};
    items = slice(config.items);
    rows = config.rows ? slice(config.rows) : null;
    columns = Math.max(1, config.columns || 1);
    mode = config.mode || (columns > 1 ? 'grid' : 'list');
    handlers = config;
    index = Math.max(0, Math.min(typeof config.startIndex === 'number' ? config.startIndex : 0, Math.max(0, items.length - 1)));
    zone = items.length ? 'content' : 'nav';
    if (contentEl && config.resetScroll !== false) {
      contentEl.scrollTop = 0;
    }
    apply();
    if (items.length) notifyFocus();
  }

  function updateItems(list) {
    items = slice(list);
    if (index >= items.length) index = Math.max(0, items.length - 1);
    if (zone === 'content' && items.length) {
      apply();
    }
  }

  function focusContent(targetIndex) {
    if (!items.length) {
      zone = 'nav';
      apply();
      return;
    }
    zone = 'content';
    index = Math.max(0, Math.min(targetIndex, items.length - 1));
    apply();
    notifyFocus();
  }

  function focusNav(targetIndex) {
    if (!navItems.length) return;
    zone = 'nav';
    navIndex = Math.max(0, Math.min(typeof targetIndex === 'number' ? targetIndex : activeNavIndex, navItems.length - 1));
    apply();
  }

  function enterNavFromContent() {
    if (!navItems.length) return false;
    zone = 'nav';
    navIndex = activeNavIndex;
    apply();
    return true;
  }

  function currentRowInfo() {
    if (!rows || !rows.length) return null;
    for (var r = 0; r < rows.length; r++) {
      var list = rows[r];
      for (var p = 0; p < list.length; p++) {
        if (list[p] === index) return { row: r, pos: p, list: list };
      }
    }
    return null;
  }

  function moveVariableRow(dx, dy) {
    var info = currentRowInfo();
    if (!info) return false;
    var list = info.list;
    var next = index;

    if (dx === -1) {
      if (info.pos > 0) next = list[info.pos - 1];
      else return enterNavFromContent();
    } else if (dx === 1) {
      if (info.pos < list.length - 1) {
        next = list[info.pos + 1];
      } else {
        /* Continue scanning on the next row instead of feeling stuck at the
         * end of a short row (e.g. 4 people or 4 albums). */
        var nextRow = rows[info.row + 1];
        if (nextRow && nextRow.length) next = nextRow[0];
        else {
          notifyFocus();
          return true;
        }
      }
    } else if (dy !== 0) {
      var target = rows[info.row + dy];
      if (!target || !target.length) {
        notifyFocus();
        return true;
      }
      var curEl = items[index];
      var curRect = curEl && curEl.getBoundingClientRect ? curEl.getBoundingClientRect() : null;
      var curCenter = curRect && curRect.width ? curRect.left + curRect.width / 2 : 0;
      var best;
      if (list.length === 1 && curRect && curRect.width > 500) {
        /* Full-width rows (the search bar) lead to the first item below,
         * not to whichever card happens to sit at the horizontal midpoint. */
        best = target[0];
      } else {
        best = target[0];
        var bestDistance = Infinity;
        var i;
        for (i = 0; i < target.length; i++) {
          var el = items[target[i]];
          var rect = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
          var center =
            rect && rect.width
              ? rect.left + rect.width / 2
              : (i / Math.max(1, target.length - 1)) * (global.innerWidth || 1920);
          var distance = Math.abs(center - curCenter);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = target[i];
          }
        }
      }
      next = best;
    }

    if (next !== index) {
      index = next;
      apply();
    }
    notifyFocus();
    return true;
  }

  function moveContent(dx, dy) {
    if (!items.length) return false;
    if (rows && mode === 'grid') return moveVariableRow(dx, dy);
    var next = index;
    var column = index % columns;

    if (mode === 'list') {
      if (dx === -1) return enterNavFromContent();
      if (dy !== 0) {
        next = index + dy;
        if (next < 0 || next >= items.length) {
          notifyFocus();
          return true;
        }
      }
    } else {
      if (dx === -1) {
        if (column === 0) return enterNavFromContent();
        next = index - 1;
      } else if (dx === 1) {
        if (column < columns - 1 && index + 1 < items.length) {
          next = index + 1;
        } else {
          notifyFocus();
          return true;
        }
      } else if (dy === -1) {
        if (index - columns >= 0) {
          next = index - columns;
        } else {
          notifyFocus();
          return true;
        }
      } else if (dy === 1) {
        if (index + columns < items.length) {
          next = index + columns;
        } else if (index + 1 < items.length) {
          next = items.length - 1;
        } else {
          notifyFocus();
          return true;
        }
      }
    }

    if (next !== index) {
      index = next;
      apply();
    }
    notifyFocus();
    return true;
  }

  function handleKey(code) {
    if (!enabled) return false;

    if (zone === 'nav') {
      if (code === 38) {
        navIndex = navIndex > 0 ? navIndex - 1 : navItems.length - 1;
        apply();
        return true;
      }
      if (code === 40) {
        navIndex = navIndex < navItems.length - 1 ? navIndex + 1 : 0;
        apply();
        return true;
      }
      if (code === 13) {
        if (navItems[navIndex] && typeof onNavSelect === 'function') {
          onNavSelect(navItems[navIndex].getAttribute('data-view'));
        }
        return true;
      }
      if (code === 39) {
        if (items.length) {
          zone = 'content';
          apply();
          notifyFocus();
        }
        return true;
      }
      return code === 37;
    }

    if (code === 37) return moveContent(-1, 0);
    if (code === 39) return moveContent(1, 0);
    if (code === 38) return moveContent(0, -1);
    if (code === 40) return moveContent(0, 1);
    if (code === 13) {
      if (items[index] && typeof handlers.onEnter === 'function') {
        handlers.onEnter(items[index], index);
      }
      return true;
    }
    return false;
  }

  function clear() {
    removeFocused();
    items = [];
    rows = null;
    handlers = {};
    index = 0;
    zone = 'nav';
  }

  function setEnabled(value) {
    enabled = !!value;
    if (!enabled) removeFocused();
    else apply();
  }

  function currentIndex() {
    return index;
  }

  function scrollToTop() {
    if (contentEl) contentEl.scrollTop = 0;
  }

  TV.Focus = {
    init: init,
    setContent: setContent,
    updateItems: updateItems,
    setActiveView: setActiveView,
    focusContent: focusContent,
    focusNav: focusNav,
    handleKey: handleKey,
    clear: clear,
    setEnabled: setEnabled,
    currentIndex: currentIndex,
    scrollToTop: scrollToTop,
    getItems: function () {
      return items;
    },
    isNavFocused: function () {
      return zone === 'nav';
    },
    hasClass: hasClass
  };
})(window);

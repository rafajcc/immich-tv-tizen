/*
 * On-screen keyboard for TV text entry (server URL, e-mail, password, API key).
 * Controlled entirely with the remote d-pad; a physical keyboard also works.
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;

  var overlay = null;
  var titleEl = null;
  var valueEl = null;
  var gridEl = null;
  var hintEl = null;

  var state = {
    open: false,
    value: '',
    password: false,
    maxLength: 256,
    page: 'letters',
    upper: false,
    row: 0,
    col: 0,
    rows: [],
    options: null
  };

  var LETTER_ROWS = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm']
  ];

  var SYMBOL_ROWS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['@', '.', '-', '_', ':', '/', '?', '#', '%', '&'],
    ['+', '=', ',', ';', '(', ')', '[', ']', '!', '*'],
    ['á', 'é', 'í', 'ó', 'ú', 'ü', 'ñ', '"', "'", '\\'],
    ['$', '~', '^', '|', '{', '}', '<', '>', '€', '·']
  ];

  function key(label, action, value, extraClass, flexGrow) {
    return {
      label: label,
      action: action || 'char',
      value: typeof value === 'undefined' ? label : value,
      extraClass: extraClass || '',
      flexGrow: flexGrow || 1
    };
  }

  function buildRows() {
    var rows = [];
    var source = state.page === 'letters' ? LETTER_ROWS : SYMBOL_ROWS;
    var i;
    var j;
    for (i = 0; i < source.length; i++) {
      var row = [];
      for (j = 0; j < source[i].length; j++) {
        var char = source[i][j];
        var label = state.upper ? char.toUpperCase() : char;
        var value = state.page === 'letters' || state.upper ? (state.upper ? char.toUpperCase() : char) : char;
        row.push(key(label, 'char', value));
      }
      rows.push(row);
    }

    rows.push([
      key(state.page === 'letters' ? '123' : 'ABC', 'page', '', 'alt'),
      key('⇧', 'shift', '', state.upper ? 'alt active' : 'alt'),
      key('Espacio', 'space', ' ', '', 3),
      key('⌫', 'backspace', '', 'alt'),
      key('Cancelar', 'cancel', '', 'danger'),
      key('Aceptar', 'ok', '', 'primary')
    ]);

    return rows;
  }

  function mask(value) {
    var out = '';
    for (var i = 0; i < value.length; i++) out += '•';
    return out;
  }

  function updateValue() {
    if (!valueEl) return;
    if (state.value) {
      valueEl.textContent = state.password ? mask(state.value) : state.value;
      valueEl.className = 'kb-value';
    } else {
      valueEl.textContent = state.options && state.options.placeholder ? state.options.placeholder : '';
      valueEl.className = 'kb-value kb-placeholder';
    }
    valueEl.scrollLeft = valueEl.scrollWidth;
  }

  function applyFocus() {
    if (!gridEl) return;
    var keys = gridEl.querySelectorAll('.kb-key');
    var i;
    for (i = 0; i < keys.length; i++) keys[i].classList.remove('focused');
    var target = gridEl.querySelector('[data-row="' + state.row + '"][data-col="' + state.col + '"]');
    if (target) target.classList.add('focused');
  }

  function render() {
    state.rows = buildRows();
    var html = '';
    var r;
    var c;
    for (r = 0; r < state.rows.length; r++) {
      html += '<div class="kb-row">';
      for (c = 0; c < state.rows[r].length; c++) {
        var item = state.rows[r][c];
        html +=
          '<button type="button" tabindex="-1" class="kb-key ' +
          item.extraClass +
          '" data-row="' +
          r +
          '" data-col="' +
          c +
          '" style="flex-grow:' +
          item.flexGrow +
          '">' +
          TV.escapeHtml(item.label) +
          '</button>';
      }
      html += '</div>';
    }
    gridEl.innerHTML = html;
    updateValue();
    applyFocus();
  }

  function clampPosition() {
    if (state.row >= state.rows.length) state.row = state.rows.length - 1;
    if (state.row < 0) state.row = 0;
    var row = state.rows[state.row];
    if (state.col >= row.length) state.col = row.length - 1;
    if (state.col < 0) state.col = 0;
  }

  function move(dx, dy) {
    var row = state.row + dy;
    var col = state.col + dx;
    if (row < 0) {
      applyFocus();
      return;
    }
    if (row >= state.rows.length) {
      applyFocus();
      return;
    }
    if (col < 0) {
      if (row > 0) {
        row -= 1;
        col = state.rows[row].length - 1;
      } else {
        col = 0;
      }
    } else if (col >= state.rows[row].length) {
      if (row < state.rows.length - 1) {
        row += 1;
        col = 0;
      } else {
        col = state.rows[row].length - 1;
      }
    }
    state.row = row;
    state.col = col;
    applyFocus();
  }

  function insert(text) {
    if (state.value.length >= state.maxLength) return;
    state.value = (state.value + text).slice(0, state.maxLength);
    updateValue();
  }

  function backspace() {
    if (!state.value.length) return;
    state.value = state.value.slice(0, -1);
    updateValue();
  }

  function commit() {
    var callback = state.options && state.options.onDone;
    var value = state.value;
    close();
    if (typeof callback === 'function') callback(value);
  }

  function cancel() {
    var callback = state.options && state.options.onCancel;
    close();
    if (typeof callback === 'function') callback();
  }

  function activate() {
    var row = state.rows[state.row];
    if (!row) return;
    var item = row[state.col];
    if (!item) return;
    if (item.action === 'char') {
      insert(item.value);
      return;
    }
    if (item.action === 'space') {
      insert(' ');
      return;
    }
    if (item.action === 'backspace') {
      backspace();
      return;
    }
    if (item.action === 'page') {
      state.page = state.page === 'letters' ? 'symbols' : 'letters';
      render();
      return;
    }
    if (item.action === 'shift') {
      state.upper = !state.upper;
      render();
      return;
    }
    if (item.action === 'cancel') {
      cancel();
      return;
    }
    if (item.action === 'ok') {
      commit();
    }
  }

  function open(options) {
    options = options || {};
    state.open = true;
    state.value = String(options.value || '');
    state.password = !!options.password;
    state.maxLength = options.maxLength || (options.password ? 200 : 256);
    state.page = 'letters';
    state.upper = false;
    state.row = 0;
    state.col = 0;
    state.options = options;

    titleEl.textContent = options.title || 'Introducir texto';
    hintEl.textContent = state.password
      ? 'Flechas para moverte · OK para escribir · Atrás para cancelar'
      : 'Flechas + OK · o escribe con un teclado USB';
    overlay.hidden = false;
    render();
  }

  function close() {
    state.open = false;
    state.options = null;
    overlay.hidden = true;
    if (gridEl) gridEl.innerHTML = '';
  }

  function handleEvent(event) {
    if (!state.open) return false;
    var code = event.keyCode || event.which || 0;
    var keyName = event.key;

    if (code === 37) {
      move(-1, 0);
      return true;
    }
    if (code === 39) {
      move(1, 0);
      return true;
    }
    if (code === 38) {
      move(0, -1);
      return true;
    }
    if (code === 40) {
      move(0, 1);
      return true;
    }
    if (code === 13) {
      activate();
      return true;
    }
    if (code === 65376) {
      commit();
      return true;
    }
    if (code === 10009 || code === 461 || code === 27 || code === 65385 || code === 10013) {
      cancel();
      return true;
    }
    if (code === 8) {
      backspace();
      return true;
    }

    /* Samsung's IME sends keyCode 229 ("Process") while composing a character:
     * never leave those events to the platform or the keyboard stops responding. */
    if (code === 229 || event.isComposing || keyName === 'Process' || keyName === 'Unidentified' || keyName === 'Dead') {
      return true;
    }

    if (keyName && keyName.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      insert(keyName);
      return true;
    }
    /* Older Tizen browsers may omit event.key but still report ASCII keyCode (64 = '@'). */
    if (!keyName && code >= 32 && code <= 126 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      insert(String.fromCharCode(code));
      return true;
    }
    /* Swallow any other key while the keyboard is open so the TV cannot steal focus. */
    return true;
  }

  function init() {
    overlay = document.getElementById('keyboard-overlay');
    titleEl = document.getElementById('kb-title');
    valueEl = document.getElementById('kb-value');
    gridEl = document.getElementById('kb-grid');
    hintEl = document.getElementById('kb-hint');

    gridEl.addEventListener('click', function (event) {
      var button = event.target;
      while (button && button !== gridEl && !button.classList.contains('kb-key')) {
        button = button.parentNode;
      }
      if (!button || button === gridEl) return;
      state.row = parseInt(button.getAttribute('data-row'), 10) || 0;
      state.col = parseInt(button.getAttribute('data-col'), 10) || 0;
      applyFocus();
      activate();
    });
  }

  TV.Keyboard = {
    init: init,
    open: open,
    close: close,
    isOpen: function () {
      return state.open;
    },
    handleEvent: handleEvent
  };
})(window);

/*
 * Native Samsung TV text input: focuses a real <input> so the TV's own
 * on-screen keyboard (Samsung IME) appears. Falls back to TV.Keyboard when
 * the user selects the integrated keyboard in Settings.
 * Plain ES5 for Chromium 63 (Tizen 5.0).
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;

  var overlay;
  var titleEl;
  var inputEl;
  var hintEl;
  var okBtn;
  var cancelBtn;

  var state = {
    open: false,
    closing: false,
    onDone: null,
    onCancel: null
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function clearCallbacks() {
    state.onDone = null;
    state.onCancel = null;
  }

  function finish(commit) {
    if (!state.open || state.closing) return;
    state.closing = true;
    var value = inputEl.value;
    var done = state.onDone;
    var cancel = state.onCancel;
    state.open = false;
    overlay.hidden = true;
    clearCallbacks();
    try {
      inputEl.blur();
    } catch (e) {
      /* ignore */
    }
    if (commit) {
      if (typeof done === 'function') done(value);
    } else if (typeof cancel === 'function') {
      cancel();
    }
  }

  function dismiss() {
    if (!state.open) return;
    state.closing = true;
    state.open = false;
    overlay.hidden = true;
    clearCallbacks();
    try {
      inputEl.blur();
    } catch (e) {
      /* ignore */
    }
  }

  function init() {
    overlay = byId('native-input-overlay');
    titleEl = byId('ni-title');
    inputEl = byId('ni-input');
    hintEl = byId('ni-hint');
    okBtn = byId('ni-ok');
    cancelBtn = byId('ni-cancel');
    if (!overlay || !inputEl) return;

    inputEl.addEventListener('input', function () {
      /* The browser keeps inputEl.value up to date; read it on commit. */
    });

    /* Samsung's IME often closes with a blur instead of delivering Enter. */
    inputEl.addEventListener('blur', function () {
      if (state.open && !state.closing) finish(true);
    });
    inputEl.addEventListener('change', function () {
      if (state.open && !state.closing) finish(true);
    });

    okBtn.addEventListener('click', function (event) {
      event.preventDefault();
      finish(true);
    });
    cancelBtn.addEventListener('click', function (event) {
      event.preventDefault();
      finish(false);
    });
  }

  function open(options) {
    options = options || {};
    if (state.open) dismiss();
    if (!overlay) init();
    if (!overlay) return false;

    state.open = true;
    state.closing = false;
    state.onDone = options.onDone || null;
    state.onCancel = options.onCancel || null;

    titleEl.textContent = options.title || 'Introducir texto';
    hintEl.textContent = 'Usa el teclado de la TV · OK para aceptar · Atrás para cancelar';
    inputEl.type = options.password ? 'password' : options.url ? 'url' : options.email ? 'email' : 'text';
    inputEl.value = typeof options.value === 'string' ? options.value : '';
    inputEl.placeholder = options.placeholder || '';
    inputEl.maxLength = options.maxLength || 200;
    overlay.hidden = false;

    /* Must be called synchronously inside the OK key gesture for Samsung IME. */
    try {
      inputEl.focus();
      if (inputEl.value) inputEl.select();
    } catch (e) {
      /* ignore */
    }
    return true;
  }

  function handleEvent(event) {
    if (!state.open) return false;
    var code = event.keyCode || event.which;
    if (code === 13 || code === 65376) {
      finish(true);
      return true;
    }
    if (code === 10009 || code === 461 || code === 27 || code === 10013 || code === 65385) {
      finish(false);
      return true;
    }
    /* All other keys (including keyCode 229 from Samsung IME composition)
     * belong to the TV's IME: never preventDefault them. */
    return false;
  }

  TV.NativeInput = {
    init: init,
    open: open,
    close: finish,
    dismiss: dismiss,
    isOpen: function () {
      return state.open;
    },
    handleEvent: handleEvent
  };
})(window);

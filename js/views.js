/*
 * Screen rendering helpers: setup, media grids, album grid, settings and
 * empty/error panels. Views never navigate on their own; every focusable
 * element exposes __activate() which the app can call on remote OK.
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;

  var lazyObserver = null;

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text !== 'undefined') node.textContent = text;
    return node;
  }

  function activateOnClick(node, fn) {
    node.__activate = fn;
    node.addEventListener('click', function (event) {
      event.preventDefault();
      if (node.__activate) node.__activate();
    });
  }

  function initLazy() {
    if (lazyObserver || !global.IntersectionObserver) return;
    var root = document.getElementById('view-body');
    lazyObserver = new global.IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var entry = entries[i];
          if (entry.isIntersecting) {
            var img = entry.target;
            lazyObserver.unobserve(img);
            if (img.getAttribute('data-src')) {
              img.src = img.getAttribute('data-src');
              img.removeAttribute('data-src');
            }
          }
        }
      },
      { root: root, rootMargin: '900px 0px' }
    );
  }

  function wireImage(img, wrapper, hqUrl) {
    var upgraded = false;
    img.addEventListener('load', function () {
      wrapper.classList.add('loaded');
      /* Start with a light thumbnail, then replace it with a sharp preview. */
      if (hqUrl && !upgraded && img.getAttribute('src') !== hqUrl) {
        upgraded = true;
        var hq = new global.Image();
        hq.onload = function () {
          if (img.getAttribute('src') !== hqUrl) img.src = hqUrl;
        };
        hq.src = hqUrl;
      }
    });
    img.addEventListener('error', function () {
      wrapper.classList.add('failed');
    });
    initLazy();
    var url = img.getAttribute('src');
    if (lazyObserver && url) {
      img.removeAttribute('src');
      img.setAttribute('data-src', url);
      lazyObserver.observe(img);
    }
  }

  function columnsFor(kind) {
    var width = global.innerWidth || 1920;
    var columns = width >= 1600 ? 6 : width >= 1180 ? 5 : 4;
    if (kind === 'albums') columns = Math.max(2, columns - 2);
    return columns;
  }

  /* Flexbox widths work on every Tizen version (including Tizen 3.0, where
   * CSS Grid is unavailable). The inline gridTemplateColumns is kept for
   * browsers that use CSS Grid. */
  function applyColumns(container, columns, gap) {
    container.style.gridTemplateColumns = 'repeat(' + columns + ', 1fr)';
    var width = 'calc(' + (100 / columns) + '% - ' + (gap || 12) + 'px)';
    var children = container.children;
    for (var i = 0; i < children.length; i++) {
      children[i].style.width = width;
    }
  }

  function videoBadge(asset) {
    var badge = element('span', 'tile-badge');
    var duration = TV.formatDuration(TV.assetDuration(asset));
    badge.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>' +
      (duration ? '<span>' + TV.escapeHtml(duration) + '</span>' : '');
    return badge;
  }

  function createAssetTile(app, asset, index, onActivate) {
    var tile = element('button', 'tile');
    tile.type = 'button';
    tile.tabIndex = -1;

    var thumb = element('span', 'thumb');
    var img = element('img');
    img.alt = '';
    img.setAttribute('src', app.api().thumbnailUrl(asset.id, 'thumbnail'));
    var hqUrl = app.api().thumbnailUrl(asset.id, 'preview');
    img.draggable = false;

    var shade = element('span', 'tile-shade');
    var date = element('span', 'tile-date', TV.formatDate(TV.assetDate(asset)));

    thumb.appendChild(img);
    thumb.appendChild(shade);
    thumb.appendChild(date);
    if (TV.isVideo(asset)) thumb.appendChild(videoBadge(asset));

    tile.appendChild(thumb);
    wireImage(img, thumb, hqUrl);

    activateOnClick(tile, function () {
      onActivate(index);
    });
    return tile;
  }

  function renderGrid(app, container, assets, options) {
    options = options || {};
    var append = !!options.append;
    var startIndex = options.startIndex || 0;
    var grid = append ? container.querySelector('.tile-grid') : null;
    var items;
    if (!grid) {
      append = false;
      startIndex = 0;
      container.innerHTML = '';
      grid = element('div', 'tile-grid');
      container.appendChild(grid);
      items = [];
    } else {
      items = Array.prototype.slice.call(grid.children);
    }
    var columns = columnsFor('assets');
    var i;
    for (i = startIndex; i < assets.length; i++) {
      var tile = createAssetTile(app, assets[i], i, options.onOpen);
      grid.appendChild(tile);
      items.push(tile);
    }
    applyColumns(grid, columns);
    return { items: items, columns: columns };
  }

  function createAlbumTile(app, album, index, onOpen) {
    var tile = element('button', 'album-tile');
    tile.type = 'button';
    tile.tabIndex = -1;

    var cover = element('span', 'album-cover');
    if (album.albumThumbnailAssetId) {
      var img = element('img');
      img.alt = '';
      img.setAttribute('src', app.api().thumbnailUrl(album.albumThumbnailAssetId, 'thumbnail'));
      img.draggable = false;
      cover.appendChild(img);
      wireImage(img, cover, app.api().thumbnailUrl(album.albumThumbnailAssetId, 'preview'));
    } else {
      cover.classList.add('empty');
      var initial = (album.albumName || '?').replace(/^\s+/, '').charAt(0).toUpperCase() || '?';
      cover.appendChild(element('span', 'album-placeholder', initial));
    }

    var count = typeof album.assetCount === 'number' ? album.assetCount : 0;
    var overlay = element('span', 'album-overlay');
    overlay.appendChild(element('span', 'album-name', album.albumName || 'Álbum sin nombre'));
    overlay.appendChild(element('span', 'album-count', TV.formatNumber(count) + (count === 1 ? ' elemento' : ' elementos')));

    tile.appendChild(cover);
    tile.appendChild(overlay);

    activateOnClick(tile, function () {
      onOpen(index);
    });
    return tile;
  }

  function renderAlbums(app, container, albums, options) {
    options = options || {};
    container.innerHTML = '';
    var grid = element('div', 'album-grid');
    var columns = columnsFor('albums');
    var items = [];
    var i;
    for (i = 0; i < albums.length; i++) {
      var tile = createAlbumTile(app, albums[i], i, options.onOpen);
      grid.appendChild(tile);
      items.push(tile);
    }
    applyColumns(grid, columns, 18);
    container.appendChild(grid);
    return { items: items, columns: columns };
  }

  function renderSkeleton(container, count, kind) {
    container.innerHTML = '';
    var grid = element('div', kind === 'albums' ? 'album-grid' : 'tile-grid');
    var columns = columnsFor(kind === 'albums' ? 'albums' : 'assets');
    var i;
    for (i = 0; i < count; i++) {
      var cell = element('div', kind === 'albums' ? 'album-tile skeleton' : 'tile skeleton');
      cell.appendChild(element('span', kind === 'albums' ? 'album-cover shimmer' : 'thumb shimmer'));
      grid.appendChild(cell);
    }
    applyColumns(grid, columns, kind === 'albums' ? 18 : 12);
    container.appendChild(grid);
  }

  function renderMessage(container, options) {
    options = options || {};
    container.innerHTML = '';
    var panel = element('div', 'message-panel');
    var icon = element('div', 'message-icon');
    icon.innerHTML = options.icon || '';
    if (options.icon) panel.appendChild(icon);
    panel.appendChild(element('h2', 'message-title', options.title || 'Nada por aquí'));
    if (options.text) panel.appendChild(element('p', 'message-text', options.text));
    if (options.detail) panel.appendChild(element('p', 'message-detail', options.detail));

    if (typeof options.onAction === 'function') {
      var button = element('button', 'message-button', options.actionLabel || 'Reintentar');
      button.type = 'button';
      button.tabIndex = -1;
      activateOnClick(button, options.onAction);
      panel.appendChild(button);
    }
    container.appendChild(panel);
    panel.tabIndex = -1;
    if (typeof options.onAction === 'function') {
      panel.__activate = function () {
        options.onAction();
      };
      return { items: [panel], columns: 1 };
    }
    return { items: [], columns: 1 };
  }

  /* ------------------------------------------------------------------ */
  /* Setup / connection screen                                           */
  /* ------------------------------------------------------------------ */

  function renderSetup(app) {
    var screen = document.getElementById('screen-setup');
    var connection = app.connection || TV.defaultConnection();
    var form = {
      serverUrl: connection.serverUrl || '',
      mode: connection.mode === 'apikey' ? 'apikey' : 'account',
      email: connection.email || '',
      password: '',
      apiKey: connection.tokenType === 'apikey' ? connection.token || '' : ''
    };
    var focusKey = 'url';
    var busy = false;
    var rows = [];
    var canGoBack = !!app.setupReturn;

    screen.innerHTML =
      '<div class="setup-screen-inner">' +
      '  <div class="setup-brand">' +
      '    <div class="brand-mark" aria-hidden="true"></div>' +
      '    <div>' +
      '      <p class="eyebrow">Immich TV</p>' +
      '      <h1>Conecta tu televisor</h1>' +
      '    </div>' +
      '  </div>' +
      '  <p class="setup-lead">Introduce la dirección de tu servidor Immich y tus credenciales. ' +
      'La sesión se guarda en este televisor.</p>' +
      '  <div class="setup-form" id="setup-form"></div>' +
      '  <div class="setup-feedback">' +
      '    <p class="setup-status" id="setup-status"></p>' +
      '    <p class="setup-detail" id="setup-detail"></p>' +
      '  </div>' +
      '  <p class="setup-hint" id="setup-hint"></p>' +
      '</div>';

    var formEl = document.getElementById('setup-form');
    var statusEl = document.getElementById('setup-status');
    var detailEl = document.getElementById('setup-detail');
    var hintEl = document.getElementById('setup-hint');

    function setStatus(text, kind, detail) {
      statusEl.textContent = text || '';
      statusEl.className = 'setup-status' + (kind ? ' ' + kind : '');
      detailEl.textContent = detail || '';
      detailEl.className = 'setup-detail' + (detail ? ' visible' : '');
    }

    function fieldRow(key, label, value, placeholder, onActivate, extra) {
      var row = element('button', 'field-button' + (extra || ''));
      row.type = 'button';
      row.tabIndex = -1;
      row.setAttribute('data-key', key);
      var labelEl = element('span', 'field-label', label);
      var valueEl = element(
        'span',
        'field-value' + (value ? '' : ' placeholder'),
        value || placeholder || 'Pulsa OK para editar'
      );
      row.appendChild(labelEl);
      row.appendChild(valueEl);
      activateOnClick(row, onActivate);
      return row;
    }

    function openField(key, title, current, password, placeholder, apply) {
      focusKey = key;
      var options = {
        title: title,
        value: current,
        password: password,
        placeholder: placeholder,
        maxLength: key === 'serverUrl' ? 300 : 200,
        onDone: function (value) {
          apply(password ? String(value || '') : String(value || '').trim());
          setStatus('', '', '');
          renderRows();
          applyFocus();
        },
        onCancel: function () {
          applyFocus();
        }
      };
      var useNative = !app.prefs || app.prefs.keyboardMode !== 'integrated';
      if (useNative && TV.NativeInput) {
        options.email = key === 'email';
        options.url = key === 'serverUrl';
        TV.NativeInput.open(options);
      } else {
        TV.Keyboard.open(options);
      }
    }

    function setMode(mode) {
      form.mode = mode;
      setStatus('', '', '');
      renderRows();
      applyFocus();
    }

    function submit() {
      if (busy) return;
      var serverUrl = TV.normalizeServerUrl(form.serverUrl);
      if (!TV.isHttpUrl(serverUrl)) {
        setStatus('Escribe una dirección válida.', 'error', 'Por ejemplo: http://192.168.1.10:2283');
        focusKey = 'url';
        applyFocus();
        return;
      }
      if (form.mode === 'account') {
        if (form.email.indexOf('@') === -1) {
          setStatus('Escribe el correo de tu cuenta Immich.', 'error', '');
          focusKey = 'email';
          applyFocus();
          return;
        }
        if (!form.password) {
          setStatus('Escribe la contraseña de tu cuenta.', 'error', '');
          focusKey = 'password';
          applyFocus();
          return;
        }
      } else if (!form.apiKey.trim()) {
        setStatus('Escribe una clave API de Immich.', 'error', 'Créala en Immich → Ajustes → Claves API.');
        focusKey = 'apikey';
        applyFocus();
        return;
      }

      busy = true;
      setStatus('Conectando con Immich…', 'info', '');
      updateBusy();
      app
        .connect({
          serverUrl: serverUrl,
          mode: form.mode,
          email: form.email.trim(),
          password: form.password,
          apiKey: form.apiKey.trim()
        })
        .then(function () {
          busy = false;
        })
        .catch(function (error) {
          busy = false;
          var message = (error && error.message) || 'No se pudo conectar.';
          var detail = '';
          if (error && (error.code === 'unauthorized' || error.status === 401)) {
            message =
              form.mode === 'apikey'
                ? 'La clave API no es válida.'
                : 'Correo o contraseña incorrectos.';
            detail =
              form.mode === 'apikey'
                ? 'Revisa la clave en Immich → Ajustes → Claves API.'
                : 'Comprueba los datos de tu cuenta Immich.';
          } else if (error && (error.code === 'forbidden' || error.status === 403)) {
            message = 'La clave API no tiene permisos suficientes.';
            detail = 'Necesita los permisos asset.read, asset.view, album.read y user.read.';
          } else if (error && error.code === 'network') {
            detail =
              'La TV no pudo leer la respuesta. Immich debe permitir CORS y el certificado HTTPS debe ser de confianza.';
          }
          setStatus(message, 'error', detail);
          updateBusy();
          applyFocus();
        });
    }

    function updateBusy() {
      var connect = formEl.querySelector('[data-key="connect"]');
      if (!connect) return;
      connect.classList.toggle('busy', busy);
      var label = connect.querySelector('.field-value');
      if (label) label.textContent = busy ? 'Conectando…' : 'Conectar';
      connect.disabled = false;
    }

    function renderRows() {
      rows = [];
      formEl.innerHTML = '';

      var urlRow = fieldRow(
        'url',
        'Servidor',
        form.serverUrl,
        'http://192.168.1.10:2283',
        function () {
          openField('serverUrl', 'Dirección del servidor', form.serverUrl, false, 'http://192.168.1.10:2283', function (value) {
            form.serverUrl = value;
          });
        }
      );
      formEl.appendChild(urlRow);
      rows.push({ key: 'url', el: urlRow });

      var modeRow = element('div', 'field-button mode-row');
      modeRow.setAttribute('data-key', 'mode');
      modeRow.tabIndex = -1;
      modeRow.appendChild(element('span', 'field-label', 'Acceso'));
      var segments = element('span', 'segments');
      var accountButton = element('span', 'segment' + (form.mode === 'account' ? ' selected' : ''), 'Cuenta');
      var keyButton = element('span', 'segment' + (form.mode === 'apikey' ? ' selected' : ''), 'Clave API');
      segments.appendChild(accountButton);
      segments.appendChild(keyButton);
      modeRow.appendChild(segments);
      activateOnClick(modeRow, function () {
        setMode(form.mode === 'account' ? 'apikey' : 'account');
      });
      formEl.appendChild(modeRow);
      rows.push({ key: 'mode', el: modeRow, left: function () { setMode('account'); }, right: function () { setMode('apikey'); } });

      if (form.mode === 'account') {
        var emailRow = fieldRow('email', 'Correo', form.email, 'tu@correo.com', function () {
          openField('email', 'Correo electrónico', form.email, false, 'tu@correo.com', function (value) {
            form.email = value;
          });
        });
        formEl.appendChild(emailRow);
        rows.push({ key: 'email', el: emailRow });

        var passwordRow = fieldRow('password', 'Contraseña', form.password ? '••••••••' : '', 'Pulsa OK para escribir', function () {
          openField('password', 'Contraseña', form.password, true, 'Contraseña de Immich', function (value) {
            form.password = value;
          });
        });
        formEl.appendChild(passwordRow);
        rows.push({ key: 'password', el: passwordRow });
      } else {
        var keyRow = fieldRow(
          'apikey',
          'Clave API',
          form.apiKey ? '••••••••' : '',
          'Pulsa OK para escribir',
          function () {
            openField('apikey', 'Clave API', form.apiKey, true, 'Clave API de Immich', function (value) {
              form.apiKey = value;
            });
          }
        );
        formEl.appendChild(keyRow);
        rows.push({ key: 'apikey', el: keyRow });
      }

      var useIntegratedKeyboard = !!app.prefs && app.prefs.keyboardMode === 'integrated';
      var keyboardRow = fieldRow(
        'keyboard',
        'Teclado',
        useIntegratedKeyboard ? 'Integrado' : 'Nativo de la TV',
        '',
        function () {
          app.setKeyboardMode(useIntegratedKeyboard ? 'native' : 'integrated');
          focusKey = 'keyboard';
          renderRows();
          applyFocus();
        },
        ' subtle'
      );
      formEl.appendChild(keyboardRow);
      rows.push({ key: 'keyboard', el: keyboardRow });

      var connectRow = element('button', 'field-button primary connect-row');
      connectRow.type = 'button';
      connectRow.tabIndex = -1;
      connectRow.setAttribute('data-key', 'connect');
      connectRow.appendChild(element('span', 'field-label', ''));
      connectRow.appendChild(element('span', 'field-value', 'Conectar'));
      activateOnClick(connectRow, submit);
      formEl.appendChild(connectRow);
      rows.push({ key: 'connect', el: connectRow });

      if (canGoBack) {
        var backRow = element('button', 'field-button subtle');
        backRow.type = 'button';
        backRow.tabIndex = -1;
        backRow.setAttribute('data-key', 'back');
        backRow.appendChild(element('span', 'field-label', ''));
        backRow.appendChild(element('span', 'field-value', 'Volver a ajustes'));
        activateOnClick(backRow, function () {
          app.closeSetup();
        });
        formEl.appendChild(backRow);
        rows.push({ key: 'back', el: backRow });
      }

      updateBusy();
      applyFocus();
    }

    function applyFocus() {
      var found = false;
      var i;
      for (i = 0; i < rows.length; i++) {
        rows[i].el.classList.remove('focused');
        if (rows[i].key === focusKey) {
          rows[i].el.classList.add('focused');
          found = true;
        }
      }
      if (!found && rows.length) {
        focusKey = rows[0].key;
        rows[0].el.classList.add('focused');
      }
    }

    function currentRowIndex() {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].key === focusKey) return i;
      }
      return 0;
    }

    function move(delta) {
      var next = currentRowIndex() + delta;
      if (next < 0) next = 0;
      if (next >= rows.length) next = rows.length - 1;
      focusKey = rows[next].key;
      applyFocus();
    }

    function handleKey(code) {
      if (TV.Keyboard.isOpen()) return false;
      if (TV.NativeInput && TV.NativeInput.isOpen()) return false;
      var current = rows[currentRowIndex()];
      if (code === 38) {
        move(-1);
        return true;
      }
      if (code === 40) {
        move(1);
        return true;
      }
      if (code === 37) {
        if (current && current.left) {
          current.left();
          return true;
        }
        return true;
      }
      if (code === 39) {
        if (current && current.right) {
          current.right();
          return true;
        }
        return true;
      }
      if (code === 13) {
        if (current && current.el.__activate) current.el.__activate();
        return true;
      }
      if (code === 10009 || code === 461 || code === 27) {
        app.setupBack();
        return true;
      }
      return false;
    }

    screen.__setupKey = handleKey;
    hintEl.textContent = canGoBack
      ? 'Flechas para moverte · OK para editar · Atrás para volver'
      : 'Flechas para moverte · OK para editar · ← → cambia el método de acceso';

    renderRows();
    focusKey = 'url';
    applyFocus();
    setStatus('', '', '');
    TV.setScreenAwake();
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */

  function settingsRow(label, value, options) {
    options = options || {};
    var row = element('button', 'setting-row' + (options.danger ? ' danger' : ''));
    row.type = 'button';
    row.tabIndex = -1;
    row.appendChild(element('span', 'setting-label', label));
    row.appendChild(element('span', 'setting-value', value));
    if (typeof options.onActivate === 'function') {
      activateOnClick(row, options.onActivate);
    } else {
      row.classList.add('static');
    }
    return row;
  }

  function renderSettings(app) {
    var container = document.getElementById('view-body');
    container.innerHTML = '';
    var list = element('div', 'settings-list');
    var items = [];
    var connection = app.connection;
    var prefs = app.prefs;

    var serverRow = settingsRow('Servidor', connection.serverUrl || '—', {
      onActivate: function () {
        app.openSetupFromSettings();
      }
    });
    list.appendChild(serverRow);
    items.push(serverRow);

    var userValue = connection.tokenType === 'apikey' ? 'Clave API' : connection.email || '—';
    if (connection.name) userValue += ' · ' + connection.name;
    list.appendChild(settingsRow('Cuenta', userValue));
    list.appendChild(settingsRow('Versión de Immich', connection.version || '—'));

    var intervalRow = settingsRow('Intervalo de presentación', prefs.slideshowSeconds + ' segundos', {
      onActivate: function () {
        app.cycleSlideshowInterval();
      }
    });
    list.appendChild(intervalRow);
    items.push(intervalRow);

    var autoRow = settingsRow('Iniciar presentación al abrir', prefs.autoSlideshow ? 'Sí' : 'No', {
      onActivate: function () {
        app.toggleAutoSlideshow();
      }
    });
    list.appendChild(autoRow);
    items.push(autoRow);

    var keyboardRow = settingsRow('Teclado en pantalla', prefs.keyboardMode === 'integrated' ? 'Integrado' : 'Nativo de la TV', {
      onActivate: function () {
        app.toggleKeyboardMode();
      }
    });
    list.appendChild(keyboardRow);
    items.push(keyboardRow);

    var logoutRow = settingsRow('Cerrar sesión en este televisor', '', {
      danger: true,
      onActivate: function () {
        app.confirmLogout();
      }
    });
    list.appendChild(logoutRow);
    items.push(logoutRow);

    container.appendChild(list);

    var note = element(
      'p',
      'settings-note',
      'La conexión y las preferencias se guardan solo en este televisor. Para más información sobre CORS y permisos, consulta el README del proyecto.'
    );
    container.appendChild(note);

    return { items: items, columns: 1, mode: 'list' };
  }

  TV.views = {
    renderSetup: renderSetup,
    renderGrid: renderGrid,
    renderAlbums: renderAlbums,
    renderSkeleton: renderSkeleton,
    renderMessage: renderMessage,
    renderSettings: renderSettings,
    columnsFor: columnsFor
  };
})(window);

/*
 * Application shell: boot, session handling, navigation, paging, dialogs and
 * remote-control key routing.
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;
  var PAGE_SIZE = 100;
  var app = {};

  var TIMELINE_VIEWS = {
    library: {
      title: 'Fotos',
      method: 'timelinePage',
      emptyTitle: 'Tu biblioteca está vacía',
      emptyText: 'Sube fotos o vídeos a Immich y aparecerán aquí.'
    },
    favorites: {
      title: 'Favoritos',
      method: 'favoritesPage',
      filter: 'favorite',
      emptyTitle: 'No hay favoritos',
      emptyText: 'Marca fotos o vídeos como favoritos en Immich para verlos aquí.'
    },
    videos: {
      title: 'Vídeos',
      method: 'videosPage',
      filter: 'video',
      emptyTitle: 'No hay vídeos',
      emptyText: 'Los vídeos de tu biblioteca aparecerán aquí.'
    }
  };

  var state = {
    connection: TV.loadConnection(),
    prefs: TV.loadPrefs(),
    api: null,
    view: 'library',
    setupReturn: false,
    timelines: {
      library: emptyPage(),
      favorites: emptyPage(),
      videos: emptyPage()
    },
    albums: { items: null, loading: false, promise: null },
    album: emptyAlbum(),
    currentAssets: null,
    yearFocus: false,
    yearIndex: 0,
    yearButtons: [],
    yearJumps: [],
    contentFocusIndex: 0
  };

  var toastTimer = null;

  var dialog = {
    open: false,
    index: 1,
    onConfirm: null,
    onCancel: null
  };

  function emptyPage() {
    return { items: [], page: 0, loading: false, done: false, promise: null };
  }

  function emptyAlbum() {
    return {
      id: '',
      name: '',
      items: [],
      page: 0,
      loading: false,
      done: false,
      promise: null,
      searchMode: ''
    };
  }

  function resetCaches() {
    state.timelines = {
      library: emptyPage(),
      favorites: emptyPage(),
      videos: emptyPage()
    };
    state.albums = { items: null, loading: false, promise: null };
    state.album = emptyAlbum();
    state.currentAssets = null;
    closeYearRail(false);
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function screen(name) {
    byId('screen-boot').hidden = name !== 'boot';
    byId('screen-setup').hidden = name !== 'setup';
    byId('screen-main').hidden = name !== 'main';
  }

  function setHeader(title, subtitle) {
    byId('view-title').textContent = title || '';
    byId('view-subtitle').textContent = subtitle || '';
  }

  function syncConnectionChrome() {
    var serverEl = byId('nav-server');
    if (!serverEl) return;
    var label = state.connection.serverUrl || '';
    label = label.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    serverEl.textContent = label;
  }

  function setFooter(text) {
    byId('footer-hint').textContent = text || '';
  }

  function body() {
    return byId('view-body');
  }

  function activateElement(el) {
    if (el && typeof el.__activate === 'function') el.__activate();
  }

  function api() {
    return state.api;
  }

  function toast(text, kind) {
    var el = byId('toast');
    if (!el) return;
    el.textContent = text;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 5200);
  }

  /* ------------------------------------------------------------------ */
  /* Dialogs                                                             */
  /* ------------------------------------------------------------------ */

  function updateDialogFocus() {
    var confirm = byId('dialog-confirm');
    var cancel = byId('dialog-cancel');
    confirm.classList.toggle('focused', dialog.index === 0);
    cancel.classList.toggle('focused', dialog.index === 1);
  }

  function openDialog(options) {
    dialog.open = true;
    dialog.index = options.defaultConfirm ? 0 : 1;
    dialog.onConfirm = options.onConfirm || null;
    dialog.onCancel = options.onCancel || null;
    byId('dialog-title').textContent = options.title || '';
    byId('dialog-text').textContent = options.message || '';
    var confirm = byId('dialog-confirm');
    var cancel = byId('dialog-cancel');
    confirm.textContent = options.confirmLabel || 'Aceptar';
    cancel.textContent = options.cancelLabel || 'Cancelar';
    confirm.className = 'dialog-button' + (options.danger ? ' danger' : '');
    cancel.className = 'dialog-button alt';
    byId('dialog-overlay').hidden = false;
    updateDialogFocus();
  }

  function closeDialog(confirmed) {
    if (!dialog.open) return;
    var callback = confirmed ? dialog.onConfirm : dialog.onCancel;
    dialog.open = false;
    dialog.onConfirm = null;
    dialog.onCancel = null;
    byId('dialog-overlay').hidden = true;
    if (typeof callback === 'function') callback();
  }

  function handleDialogKey(code) {
    if (!dialog.open) return false;
    if (code === 37 || code === 39) {
      dialog.index = dialog.index === 0 ? 1 : 0;
      updateDialogFocus();
      return true;
    }
    if (code === 13) {
      closeDialog(dialog.index === 0);
      return true;
    }
    if (code === 10009 || code === 461 || code === 27) {
      closeDialog(false);
      return true;
    }
    return false;
  }

  function askExit() {
    if (TV.Viewer.isOpen()) return;
    openDialog({
      title: '¿Salir de Immich TV?',
      message: 'Tu sesión y tus preferencias se conservan en este televisor.',
      confirmLabel: 'Salir',
      cancelLabel: 'Cancelar',
      onConfirm: function () {
        if (!TV.exitApp()) {
          toast('Cierra la pestaña del navegador para salir.', 'info');
        }
      }
    });
  }

  function confirmLogout() {
    openDialog({
      title: 'Cerrar sesión',
      message: 'Se borrarán de este televisor la sesión y la dirección del servidor. Tus fotos seguirán en Immich.',
      confirmLabel: 'Cerrar sesión',
      cancelLabel: 'Cancelar',
      danger: true,
      onConfirm: logout
    });
  }

  function logout() {
    TV.clearConnection();
    state.connection = TV.defaultConnection();
    state.api = null;
    state.setupReturn = false;
    resetCaches();
    TV.Focus.clear();
    TV.Keyboard.close();
    showSetup();
  }

  /* ------------------------------------------------------------------ */
  /* Setup / connection                                                  */
  /* ------------------------------------------------------------------ */

  function showSetup(options) {
    options = options || {};
    state.setupReturn = !!options.returnToSettings;
    if (TV.Viewer.isOpen()) TV.Viewer.close();
    if (TV.Keyboard.isOpen()) TV.Keyboard.close();
    if (TV.NativeInput.isOpen()) TV.NativeInput.dismiss();
    if (dialog.open) closeDialog(false);
    TV.Focus.clear();
    TV.Focus.setEnabled(false);
    screen('setup');
    TV.views.renderSetup(app);
    if (options.message) {
      setSetupFeedback(options.message, options.kind || 'error', options.detail || '');
    }
  }

  function setSetupFeedback(text, kind, detail) {
    var status = byId('setup-status');
    var detailEl = byId('setup-detail');
    if (!status) return;
    status.textContent = text || '';
    status.className = 'setup-status' + (kind ? ' ' + kind : '');
    detailEl.textContent = detail || '';
    detailEl.className = 'setup-detail' + (detail ? ' visible' : '');
  }

  function hideSetup() {
    state.setupReturn = false;
    TV.Focus.setEnabled(true);
  }

  function setupBack() {
    if (state.setupReturn && state.api) {
      closeSetup();
      return;
    }
    askExit();
  }

  function closeSetup() {
    if (!state.api) {
      showSetup();
      return;
    }
    hideSetup();
    var view = state.view;
    if (view === 'album' && state.album.id) {
      navigate('album', { albumId: state.album.id, albumName: state.album.name, refresh: true });
    } else if (view === 'albums' || view === 'settings' || TIMELINE_VIEWS[view]) {
      navigate(view);
    } else {
      navigate('library');
    }
  }

  function openSetupFromSettings() {
    showSetup({ returnToSettings: true });
  }

  function fetchVersion(apiInstance) {
    return apiInstance.serverVersion().catch(function () {
      return '';
    });
  }

  function connect(payload) {
    var serverUrl = TV.normalizeServerUrl(payload.serverUrl);
    var authPromise;

    if (payload.mode === 'apikey') {
      authPromise = (function () {
        var keyApi = new TV.ImmichApi(serverUrl, { token: payload.apiKey, tokenType: 'apikey' });
        return keyApi.me().then(function (user) {
          return { token: payload.apiKey, tokenType: 'apikey', user: user || {}, login: {} };
        });
      })();
    } else {
      authPromise = (function () {
        var loginApi = new TV.ImmichApi(serverUrl, {});
        return loginApi.login(payload.email, payload.password).then(function (result) {
          if (!result || !result.accessToken) {
            throw new TV.ApiError('El servidor no devolvió una sesión válida.', 0, 'protocol');
          }
          return {
            token: result.accessToken,
            tokenType: 'bearer',
            user: {
              id: result.userId,
              email: result.userEmail,
              name: result.name
            },
            login: result
          };
        });
      })();
    }

    return authPromise.then(function (auth) {
      var apiInstance = new TV.ImmichApi(serverUrl, { token: auth.token, tokenType: auth.tokenType });
      return fetchVersion(apiInstance).then(function (version) {
        var user = auth.user || {};
        var connection = TV.defaultConnection();
        connection.serverUrl = serverUrl;
        connection.mode = payload.mode;
        connection.token = auth.token;
        connection.tokenType = auth.tokenType;
        connection.userId = user.id || '';
        connection.email = user.email || payload.email || '';
        connection.name = user.name || '';
        connection.version = version || '';

        state.connection = connection;
        state.api = apiInstance;
        TV.saveConnection(connection);
        resetCaches();
        hideSetup();
        screen('main');
        navigate('library', { refresh: true });
        return connection;
      });
    });
  }

  function restoreSession() {
    state.api = TV.createApi(state.connection);
    screen('main');
    TV.Focus.setActiveView('library');
    setHeader('Conectando…', 'Validando la sesión guardada');
    setFooter('');
    TV.views.renderSkeleton(body(), 12, 'assets');
    TV.Focus.setContent({ items: [], columns: 1 });

    state.api
      .me()
      .then(function (user) {
        if (!state.api) return;
        state.connection.userId = user.id || state.connection.userId;
        state.connection.email = user.email || state.connection.email;
        state.connection.name = user.name || state.connection.name;
        TV.saveConnection(state.connection);
        fetchVersion(state.api).then(function (version) {
          if (version) {
            state.connection.version = version;
            TV.saveConnection(state.connection);
          }
        });
        screen('main');
        navigate('library', { refresh: true });
      })
      .catch(function (error) {
        state.api = null;
        if (error && (error.status === 401 || error.code === 'unauthorized')) {
          TV.clearConnection();
          state.connection = TV.defaultConnection();
          showSetup({
            message: 'La sesión guardada ya no es válida. Vuelve a iniciar sesión.',
            detail: 'Immich invalida los tokens al cambiar la contraseña o cerrar sesiones.'
          });
        } else {
          showSetup({
            message: (error && error.message) || 'No se pudo conectar con el servidor guardado.',
            detail:
              error && error.code === 'network'
                ? 'Comprueba que el televisor está en la misma red y que Immich permite CORS desde la TV.'
                : ''
          });
        }
      });
  }

  /* ------------------------------------------------------------------ */
  /* Data loading                                                        */
  /* ------------------------------------------------------------------ */

  function addUnique(target, incoming) {
    var seen = {};
    var i;
    for (i = 0; i < target.length; i++) seen[target[i].id] = true;
    var added = 0;
    for (i = 0; i < incoming.length; i++) {
      if (!incoming[i] || seen[incoming[i].id]) continue;
      seen[incoming[i].id] = true;
      target.push(incoming[i]);
      added += 1;
    }
    return added;
  }

  function networkDetail(error) {
    if (error && (error.code === 'network' || error.code === 'timeout')) {
      return 'Si el servidor está en tu red local, Immich debe permitir CORS desde la TV. Consulta la sección CORS del README.';
    }
    return '';
  }

  function handleApiError(error, context) {
    if (!error) return false;
    if (error.status === 401 || error.code === 'unauthorized') {
      if (state.api) {
        TV.clearConnection();
        state.connection = TV.defaultConnection();
        state.api = null;
        resetCaches();
        showSetup({
          message: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
          detail: ''
        });
      }
      return true;
    }
    if (error.status === 403 || error.code === 'forbidden') {
      toast('Permisos insuficientes para ' + context + ': ' + error.message, 'error');
      return false;
    }
    if (error.code === 'network') {
      toast('No se pudo conectar con Immich. Revisa la red y las cabeceras CORS.', 'error');
      return false;
    }
    toast((error.message || 'Error de Immich') + (context ? ' (' + context + ')' : ''), 'error');
    return false;
  }

  function renderLoadError(container, error, retry) {
    return TV.views.renderMessage(container, {
      title: 'No se pudo cargar el contenido',
      text: error && error.message ? error.message : 'Ha ocurrido un error inesperado.',
      detail: networkDetail(error),
      actionLabel: 'Reintentar',
      onAction: retry,
      icon: ''
    });
  }

  function filterAssetPage(items, filter) {
    if (!filter) return items || [];
    var out = [];
    var i;
    for (i = 0; i < (items || []).length; i++) {
      var asset = items[i];
      if (!asset) continue;
      if (filter === 'favorite' && !asset.isFavorite) continue;
      if (filter === 'video' && !TV.isVideo(asset)) continue;
      out.push(asset);
    }
    return out;
  }

  function loadTimeline(view, reset) {
    var config = TIMELINE_VIEWS[view];
    if (!config) return Promise.resolve(0);
    var page = state.timelines[view];
    if (page.loading) return page.promise || Promise.resolve(0);
    if (!reset && page.done) return Promise.resolve(0);

    if (reset) {
      page.items = [];
      page.page = 0;
      page.done = false;
    }
    page.loading = true;
    page.promise = state.api[config.method](page.page + 1, PAGE_SIZE)
      .then(function (result) {
        if (state.view !== view) {
          page.loading = false;
          page.promise = null;
          return 0;
        }
        var added = addUnique(page.items, filterAssetPage(result.items, config.filter));
        page.page += 1;
        /* Servers that ignore our filter still return full pages, so only
         * finish when the raw page was short. */
        page.done = result.items.length < PAGE_SIZE;
        page.loading = false;
        page.promise = null;
        renderTimelineView(reset);
        return added;
      })
      .catch(function (error) {
        page.loading = false;
        page.promise = null;
        if (state.view !== view) return 0;
        if (handleApiError(error, config.title.toLowerCase())) return 0;
        if (!page.items.length) {
          var result = renderLoadError(body(), error, function () {
            loadTimeline(view, true);
          });
          TV.Focus.setContent({
            items: result.items,
            columns: 1,
            onEnter: activateElement
          });
          setHeader(config.title, 'No se pudo cargar');
        } else {
          toast('No se pudieron cargar más elementos.', 'error');
        }
        return 0;
      });

    return page.promise;
  }

  function renderTimelineGrid(items, cacheKey, onEmpty) {
    var keepIndex = state.yearFocus ? state.contentFocusIndex : TV.Focus.currentIndex();
    var keepScroll = body().scrollTop;
    var result = TV.views.renderGrid(app, body(), items, {
      cacheKey: cacheKey,
      onOpen: openViewerAt,
      onYearJump: function (index) {
        TV.Focus.focusContent(index);
      }
    });
    state.yearButtons = result.rail
      ? Array.prototype.slice.call(result.rail.querySelectorAll('.year-button'))
      : [];
    state.yearJumps = result.jumpYears || [];
    TV.Focus.setContent({
      items: result.items,
      columns: result.columns,
      rows: result.rows,
      startIndex: keepIndex,
      resetScroll: false,
      onEnter: activateElement,
      onFocus: onGridFocus
    });
    body().scrollTop = keepScroll;
    state.contentFocusIndex = TV.Focus.currentIndex();
    if (typeof onEmpty === 'function' && !result.items.length) onEmpty();
    return result;
  }

  function renderTimelineView(firstPage) {
    var config = TIMELINE_VIEWS[state.view];
    if (!config) return;
    var page = state.timelines[state.view];
    var container = body();
    if (!page.items.length) {
      var empty = TV.views.renderMessage(container, {
        title: page.done ? config.emptyTitle : 'Sin elementos',
        text: config.emptyText,
        actionLabel: 'Actualizar',
        onAction: function () {
          loadTimeline(state.view, true);
        },
        icon: ''
      });
      state.yearButtons = [];
      state.yearJumps = [];
      TV.Focus.setContent({ items: empty.items, columns: 1, onEnter: activateElement });
      updateTimelineHeader();
      return;
    }
    renderTimelineGrid(page.items, state.view);
    state.currentAssets = page.items;
    updateTimelineHeader();
  }

  function updateTimelineHeader() {
    var config = TIMELINE_VIEWS[state.view];
    if (!config) return;
    var page = state.timelines[state.view];
    var count = page.items.length;
    setHeader(
      config.title,
      count ? TV.formatNumber(count) + (page.done ? ' elementos' : '+ elementos') : 'Tu cronología de Immich'
    );
  }

  function loadAlbums(reset) {
    if (state.albums.loading) return state.albums.promise || Promise.resolve(0);
    if (state.albums.items && !reset) {
      renderAlbumsView();
      return Promise.resolve(0);
    }
    state.albums.loading = true;
    TV.views.renderSkeleton(body(), 12, 'albums');
    TV.Focus.setContent({ items: [], columns: 1 });
    setHeader('Álbumes', 'Cargando…');

    state.albums.promise = state.api
      .albums()
      .then(function (albums) {
        state.albums.loading = false;
        state.albums.promise = null;
        if (state.view !== 'albums') return 0;
        state.albums.items = albums;
        renderAlbumsView();
        return albums.length;
      })
      .catch(function (error) {
        state.albums.loading = false;
        state.albums.promise = null;
        if (state.view !== 'albums') return 0;
        if (handleApiError(error, 'los álbumes')) return 0;
        var result = renderLoadError(body(), error, function () {
          loadAlbums(true);
        });
        TV.Focus.setContent({ items: result.items, columns: 1, onEnter: activateElement });
        setHeader('Álbumes', 'No se pudo cargar');
        return 0;
      });

    return state.albums.promise;
  }

  function renderAlbumsView() {
    var albums = state.albums.items || [];
    var container = body();
    setHeader('Álbumes', TV.formatNumber(albums.length) + (albums.length === 1 ? ' álbum' : ' álbumes'));
    if (!albums.length) {
      var empty = TV.views.renderMessage(container, {
        title: 'No hay álbumes',
        text: 'Crea álbumes en Immich para verlos aquí.',
        actionLabel: 'Actualizar',
        onAction: function () {
          loadAlbums(true);
        },
        icon: ''
      });
      TV.Focus.setContent({ items: empty.items, columns: 1, onEnter: activateElement });
      return;
    }
    var result = TV.views.renderAlbums(app, container, albums, {
      onOpen: openAlbumAt
    });
    TV.Focus.setContent({
      items: result.items,
      columns: result.columns,
      onEnter: activateElement
    });
    state.currentAssets = null;
  }

  function loadAlbum(reset) {
    var album = state.album;
    if (album.loading) return album.promise || Promise.resolve(0);
    if (!reset && album.done) return Promise.resolve(0);
    if (!album.id) return Promise.resolve(0);

    if (reset) {
      album.items = [];
      album.page = 0;
      album.done = false;
      album.searchMode = '';
      album.loading = true;

      return (album.promise = state.api
        .album(album.id)
        .catch(function (error) {
          if (error && (error.status === 401 || error.code === 'unauthorized')) throw error;
          return null;
        })
        .then(function (detail) {
          if (detail && detail.albumName) {
            album.name = detail.albumName;
            updateAlbumHeader();
          }
          if (detail && Array.isArray(detail.assets)) {
            /* Immich v1 / early v2 returned all album assets inline. */
            addUnique(album.items, detail.assets);
            album.done = true;
            album.loading = false;
            album.promise = null;
            if (state.view === 'album' && state.album.id === album.id) renderAlbumView();
            return album.items.length;
          }
          return fetchAlbumPage(album, 1).then(function (added) {
            album.loading = false;
            album.promise = null;
            if (state.view === 'album' && state.album.id === album.id) renderAlbumView();
            return added;
          });
        })
        .catch(function (error) {
          album.loading = false;
          album.promise = null;
          if (state.view !== 'album' || state.album.id !== album.id) return 0;
          if (handleApiError(error, 'el álbum')) return 0;
          var result = renderLoadError(body(), error, function () {
            loadAlbum(true);
          });
          TV.Focus.setContent({ items: result.items, columns: 1, onEnter: activateElement });
          setHeader(album.name || 'Álbum', 'No se pudo cargar');
          return 0;
        }));
    }

    album.loading = true;
    album.promise = fetchAlbumPage(album, album.page + 1)
      .then(function (added) {
        album.loading = false;
        album.promise = null;
        if (state.view === 'album' && state.album.id === album.id) renderAlbumView();
        return added;
      })
      .catch(function (error) {
        album.loading = false;
        album.promise = null;
        if (state.view !== 'album' || state.album.id !== album.id) return 0;
        if (!handleApiError(error, 'el álbum')) {
          toast('No se pudieron cargar más elementos del álbum.', 'error');
        }
        return 0;
      });

    return album.promise;
  }

  function fetchAlbumPage(album, page) {
    var tryMode = album.searchMode || 'plural';
    return state.api
      .albumSearchPage(album.id, page, PAGE_SIZE, tryMode === 'plural')
      .catch(function (error) {
        if (tryMode === 'plural' && error && (error.status === 400 || error.status === 422)) {
          album.searchMode = 'singular';
          return state.api.albumSearchPage(album.id, page, PAGE_SIZE, false);
        }
        throw error;
      })
      .then(function (result) {
        if (!album.searchMode) album.searchMode = tryMode;
        var added = addUnique(album.items, result.items);
        album.page = page;
        album.done = result.items.length < PAGE_SIZE;
        return added;
      });
  }

  function renderAlbumView() {
    var album = state.album;
    var container = body();
    if (!album.items.length) {
      var empty = TV.views.renderMessage(container, {
        title: 'Este álbum está vacío',
        text: 'Añade fotos o vídeos desde Immich.',
        actionLabel: 'Actualizar',
        onAction: function () {
          loadAlbum(true);
        },
        icon: ''
      });
      state.yearButtons = [];
      state.yearJumps = [];
      TV.Focus.setContent({ items: empty.items, columns: 1, onEnter: activateElement });
      updateAlbumHeader();
      return;
    }
    renderTimelineGrid(album.items, 'album-' + album.id);
    state.currentAssets = album.items;
    updateAlbumHeader();
  }

  function updateAlbumHeader() {
    if (state.view !== 'album') return;
    var album = state.album;
    var count = album.items.length;
    setHeader(album.name || 'Álbum', count ? TV.formatNumber(count) + (album.done ? ' elementos' : '+ elementos') : 'Álbum de Immich');
  }

  function renderSettingsView(startIndex) {
    var result = TV.views.renderSettings(app);
    setHeader('Ajustes', 'Conexión y reproducción');
    setFooter('OK cambiar · Atrás volver a la biblioteca');
    TV.Focus.setContent({
      items: result.items,
      columns: 1,
      mode: 'list',
      startIndex: startIndex || 0,
      onEnter: activateElement
    });
    state.currentAssets = null;
  }

  function onGridFocus(index) {
    var total = TV.Focus.getItems().length;
    if (!total || index < total - 8) return;
    if (TIMELINE_VIEWS[state.view]) loadTimeline(state.view, false);
    else if (state.view === 'album') loadAlbum(false);
  }

  function loadMoreForViewer() {
    if (TIMELINE_VIEWS[state.view]) {
      return loadTimeline(state.view, false).then(function (added) {
        return added > 0;
      });
    }
    if (state.view === 'album') {
      return loadAlbum(false).then(function (added) {
        return added > 0;
      });
    }
    return Promise.resolve(false);
  }

  function openViewerAt(index) {
    if (!state.currentAssets || !state.currentAssets[index] || !state.api) return;
    TV.Focus.setEnabled(false);
    TV.Viewer.open({
      api: state.api,
      assets: state.currentAssets,
      index: index,
      prefs: state.prefs,
      onNeedMore: loadMoreForViewer,
      onClose: function (lastIndex) {
        TV.Focus.setEnabled(true);
        TV.Focus.focusContent(lastIndex);
      }
    });
  }

  function openAlbumAt(index) {
    var albums = state.albums.items || [];
    var album = albums[index];
    if (!album) return;
    navigate('album', { albumId: album.id, albumName: album.albumName });
  }

  /* ------------------------------------------------------------------ */
  /* Year rail (Immich's vertical year index)                            */
  /* ------------------------------------------------------------------ */

  function activeRailEl() {
    var el = body().querySelector('.year-rail');
    return el || null;
  }

  function applyYearFocus() {
    var rail = activeRailEl();
    if (rail) rail.classList.toggle('focused', state.yearFocus);
    for (var i = 0; i < state.yearButtons.length; i++) {
      state.yearButtons[i].classList.toggle('focused', state.yearFocus && i === state.yearIndex);
    }
    if (state.yearFocus && state.yearButtons[state.yearIndex]) {
      try {
        state.yearButtons[state.yearIndex].scrollIntoView({ block: 'nearest' });
      } catch (e) {
        state.yearButtons[state.yearIndex].scrollIntoView(false);
      }
    }
  }

  function openYearRail() {
    if (!state.yearButtons.length) return;
    state.contentFocusIndex = TV.Focus.currentIndex();
    var focusedTile = TV.Focus.getItems()[state.contentFocusIndex];
    var assetIndex = focusedTile && typeof focusedTile.__index === 'number' ? focusedTile.__index : 0;
    var chosen = 0;
    for (var i = 0; i < state.yearJumps.length; i++) {
      if (state.yearJumps[i].firstIndex <= assetIndex) chosen = i;
    }
    state.yearFocus = true;
    state.yearIndex = chosen;
    TV.Focus.setEnabled(false);
    applyYearFocus();
    setFooter('↑ ↓ elegir año · OK saltar · Atrás volver a las fotos');
  }

  function closeYearRail(restoreFocus) {
    if (!state.yearFocus) return;
    state.yearFocus = false;
    applyYearFocus();
    TV.Focus.setEnabled(true);
    if (restoreFocus) TV.Focus.focusContent(state.contentFocusIndex);
    updateFooterForView();
  }

  function handleYearKey(code) {
    if (!state.yearFocus) return false;
    var count = state.yearButtons.length;
    if (code === 38) {
      state.yearIndex = state.yearIndex > 0 ? state.yearIndex - 1 : Math.max(0, count - 1);
      applyYearFocus();
      return true;
    }
    if (code === 40) {
      state.yearIndex = state.yearIndex < count - 1 ? state.yearIndex + 1 : 0;
      applyYearFocus();
      return true;
    }
    if (code === 13) {
      var button = state.yearButtons[state.yearIndex];
      closeYearRail(false);
      if (button && button.__activate) button.__activate();
      return true;
    }
    if (code === 37 || code === 39 || code === 457 || code === 10009 || code === 461 || code === 27) {
      closeYearRail(true);
      return true;
    }
    return false;
  }

  function updateFooterForView() {
    if (TIMELINE_VIEWS[state.view]) {
      setFooter('OK abrir · ← menú · Info años · Atrás salir');
    } else if (state.view === 'album') {
      setFooter('OK abrir · Info años · Atrás volver a álbumes');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  function navigate(view, options) {
    options = options || {};
    hideSetup();
    screen('main');
    syncConnectionChrome();
    TV.Keyboard.close();
    if (TV.NativeInput.isOpen()) TV.NativeInput.dismiss();
    closeYearRail(false);
    state.view = view;

    if (TIMELINE_VIEWS[view]) {
      var config = TIMELINE_VIEWS[view];
      var page = state.timelines[view];
      TV.Focus.setActiveView(view);
      updateFooterForView();
      if (options.refresh || !page.items.length) {
        TV.views.renderSkeleton(body(), 15, 'assets');
        TV.Focus.setContent({ items: [], columns: 1 });
        setHeader(config.title, 'Cargando…');
        loadTimeline(view, true);
      } else {
        renderTimelineView(true);
      }
      return;
    }

    if (view === 'albums') {
      TV.Focus.setActiveView('albums');
      setFooter('OK abrir álbum · ← menú · Atrás salir');
      setHeader('Álbumes', state.albums.items ? TV.formatNumber(state.albums.items.length) + ' álbumes' : 'Cargando…');
      if (!state.albums.items || options.refresh) loadAlbums(!!options.refresh);
      else renderAlbumsView();
      return;
    }

    if (view === 'album') {
      var albumId = options.albumId || state.album.id;
      var albumName = options.albumName || state.album.name || '';
      if (!albumId) {
        navigate('albums');
        return;
      }
      state.album = emptyAlbum();
      state.album.id = albumId;
      state.album.name = albumName;
      TV.Focus.setActiveView('albums');
      updateFooterForView();
      setHeader(albumName || 'Álbum', 'Cargando…');
      TV.views.renderSkeleton(body(), 15, 'assets');
      TV.Focus.setContent({ items: [], columns: 1 });
      loadAlbum(true);
      return;
    }

    if (view === 'settings') {
      TV.Focus.setActiveView('settings');
      renderSettingsView(0);
    }
  }

  function handleBack() {
    if (state.view === 'album') {
      navigate('albums');
      return;
    }
    if (state.view === 'settings' || (TIMELINE_VIEWS[state.view] && state.view !== 'library')) {
      navigate('library');
      return;
    }
    askExit();
  }

  function cycleSlideshowInterval() {
    var options = [5, 8, 10, 15, 20, 30, 60];
    var current = options.indexOf(state.prefs.slideshowSeconds);
    if (current === -1) current = 1;
    state.prefs.slideshowSeconds = options[(current + 1) % options.length];
    TV.savePrefs(state.prefs);
    renderSettingsView(TV.Focus.currentIndex());
  }

  function toggleAutoSlideshow() {
    state.prefs.autoSlideshow = !state.prefs.autoSlideshow;
    TV.savePrefs(state.prefs);
    renderSettingsView(TV.Focus.currentIndex());
  }

  function setKeyboardMode(mode) {
    state.prefs.keyboardMode = mode === 'integrated' ? 'integrated' : 'native';
    TV.savePrefs(state.prefs);
  }

  function toggleKeyboardMode() {
    setKeyboardMode(state.prefs.keyboardMode === 'native' ? 'integrated' : 'native');
    renderSettingsView(TV.Focus.currentIndex());
  }

  /* ------------------------------------------------------------------ */
  /* Remote control                                                      */
  /* ------------------------------------------------------------------ */

  function registerTizenKeys() {
    try {
      if (!TV.isTizen() || !global.tizen.tvinputdevice) return;
      var keys = [
        'MediaPlayPause',
        'MediaPlay',
        'MediaPause',
        'MediaStop',
        'MediaFastForward',
        'MediaRewind',
        'ChannelUp',
        'ChannelDown',
        'Info',
        'Exit'
      ];
      for (var i = 0; i < keys.length; i++) {
        try {
          global.tizen.tvinputdevice.registerKey(keys[i]);
        } catch (e) {
          /* key not available on this model */
        }
      }
    } catch (e) {
      /* ignore */
    }
  }

  var PREVENT_CODES = {
    13: true,
    19: true,
    33: true,
    34: true,
    37: true,
    38: true,
    39: true,
    40: true,
    179: true,
    412: true,
    413: true,
    415: true,
    417: true,
    427: true,
    428: true,
    457: true,
    461: true,
    10009: true,
    10182: true,
    10252: true
  };

  function onKeyDown(event) {
    var code = event.keyCode || event.which;

    if (code === 10182) {
      event.preventDefault();
      if (!dialog.open) askExit();
      return;
    }

    if (dialog.open) {
      if (handleDialogKey(code)) event.preventDefault();
      return;
    }

    if (TV.NativeInput.isOpen()) {
      /* Samsung TV: preventDefault() on keydown breaks native <input>/IME typing. */
      TV.NativeInput.handleEvent(event);
      event.stopPropagation();
      return;
    }

    if (TV.Keyboard.isOpen()) {
      if (TV.Keyboard.handleEvent(event)) event.preventDefault();
      return;
    }

    if (TV.Viewer.isOpen()) {
      if (TV.Viewer.handleKey(code)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (state.yearFocus) {
      if (handleYearKey(code)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if ((code === 457 || code === 73) && !byId('screen-main').hidden && state.yearButtons.length) {
      if (TIMELINE_VIEWS[state.view] || state.view === 'album') {
        openYearRail();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }

    if (!byId('screen-setup').hidden) {
      var handler = byId('screen-setup').__setupKey;
      if (typeof handler === 'function' && handler(code)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (!byId('screen-main').hidden) {
      var handled = false;
      if (TV.Focus.isNavFocused() && code === 13) {
        handled = TV.Focus.handleKey(code);
      } else {
        handled = TV.Focus.handleKey(code);
      }
      if (code === 10009 || code === 461 || code === 27) {
        handleBack();
        handled = true;
      }
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      } else if (PREVENT_CODES[code]) {
        event.preventDefault();
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  function bindChrome() {
    var navButtons = document.querySelectorAll('#nav-items [data-view]');
    var i;
    for (i = 0; i < navButtons.length; i++) {
      (function (button) {
        button.addEventListener('click', function (event) {
          event.preventDefault();
          if (byId('screen-main').hidden) return;
          navigate(button.getAttribute('data-view'));
        });
      })(navButtons[i]);
    }

    byId('dialog-confirm').addEventListener('click', function () {
      closeDialog(true);
    });
    byId('dialog-cancel').addEventListener('click', function () {
      closeDialog(false);
    });
  }

  function init() {
    TV.Keyboard.init();
    TV.NativeInput.init();
    TV.Viewer.init();
    TV.Focus.init({
      navEl: byId('nav-items'),
      contentEl: byId('view-body'),
      onNavSelect: function (view) {
        if (view) navigate(view);
      }
    });
    bindChrome();
    registerTizenKeys();
    TV.setScreenAwake();
    document.addEventListener('keydown', onKeyDown);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) TV.setScreenAwake();
    });

    var resizeTimer = null;
    global.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (state.yearFocus || TV.Viewer.isOpen()) return;
        if (TIMELINE_VIEWS[state.view] && state.timelines[state.view].items.length) {
          renderTimelineView(false);
        } else if (state.view === 'album' && state.album.items.length) {
          renderAlbumView();
        }
      }, 220);
    });

    if (state.connection.token) {
      restoreSession();
    } else {
      screen('setup');
      TV.views.renderSetup(app);
    }

    app.ready = true;
  }

  /* Exposed for views.js */
  Object.defineProperty(app, 'connection', {
    get: function () {
      return state.connection;
    }
  });
  Object.defineProperty(app, 'prefs', {
    get: function () {
      return state.prefs;
    }
  });
  Object.defineProperty(app, 'setupReturn', {
    get: function () {
      return state.setupReturn;
    }
  });

  app.connect = connect;
  app.api = api;
  app.closeSetup = closeSetup;
  app.setupBack = setupBack;
  app.openSetupFromSettings = openSetupFromSettings;
  app.cycleSlideshowInterval = cycleSlideshowInterval;
  app.toggleAutoSlideshow = toggleAutoSlideshow;
  app.setKeyboardMode = setKeyboardMode;
  app.toggleKeyboardMode = toggleKeyboardMode;
  app.confirmLogout = confirmLogout;
  app.toast = toast;

  TV.app = app;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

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
    explore: {
      people: emptyExploreCache(),
      places: emptyExploreCache(),
      memories: emptyExploreCache(),
      recent: emptyExploreCache()
    },
    search: {
      query: '',
      albums: [],
      assets: [],
      page: 0,
      loading: false,
      done: false,
      promise: null,
      error: '',
      fallback: false,
      token: 0
    },
    collection: emptyCollection(),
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
      searchMode: '',
      parent: 'albums'
    };
  }

  function emptyExploreCache() {
    return { items: null, loading: false, promise: null, error: '' };
  }

  function emptyCollection() {
    return {
      kind: '',
      key: '',
      title: '',
      subtitle: '',
      parent: 'explore',
      items: [],
      page: 0,
      loading: false,
      done: false,
      promise: null,
      fetch: null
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
    state.explore = {
      people: emptyExploreCache(),
      places: emptyExploreCache(),
      memories: emptyExploreCache(),
      recent: emptyExploreCache()
    };
    state.search = {
      query: '',
      albums: [],
      assets: [],
      page: 0,
      loading: false,
      done: false,
      promise: null,
      error: '',
      fallback: false
    };
    state.collection = emptyCollection();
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
    } else if (
      view === 'albums' ||
      view === 'settings' ||
      view === 'explore' ||
      view === 'search' ||
      view === 'about' ||
      (view === 'collection' && state.collection.key) ||
      TIMELINE_VIEWS[view]
    ) {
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
    /* Restore the previous scroll before setContent(), so ensureContentVisible()
     * can adjust it to keep the focused item on screen instead of being undone. */
    body().scrollTop = keepScroll;
    TV.Focus.setContent({
      items: result.items,
      columns: result.columns,
      rows: result.rows,
      startIndex: keepIndex,
      resetScroll: false,
      onEnter: activateElement,
      onFocus: onGridFocus
    });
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
      rows: result.rows,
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

  /* ------------------------------------------------------------------ */
  /* Explore: personas, lugares, recuerdos, añadidas recientemente       */
  /* ------------------------------------------------------------------ */

  function normalizeText(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function itemCountText(count) {
    return TV.formatNumber(count) + (count === 1 ? ' elemento' : ' elementos');
  }

  function normalizeAssetList(list) {
    var out = [];
    var i;
    for (i = 0; i < (list || []).length; i++) {
      var entry = list[i];
      if (!entry) continue;
      if (!entry.id && entry.asset && entry.asset.id) entry = entry.asset;
      if (entry.id) out.push(entry);
    }
    return out;
  }

  function personCards(people) {
    var cards = [];
    var i;
    for (i = 0; i < people.length; i++) {
      var p = people[i];
      if (!p || p.isHidden || !p.id) continue;
      var named = !!String(p.name || '').trim();
      var count = Number(p.assetCount || p.assetsCount || 0) || 0;
      cards.push({
        id: p.id,
        title: named ? String(p.name).trim() : 'Persona sin nombre',
        subtitle: count ? itemCountText(count) : 'Sin elementos',
        coverUrl: state.api.personThumbnailUrl(p.id),
        named: named
      });
    }
    cards.sort(function (a, b) {
      if (a.named !== b.named) return a.named ? -1 : 1;
      return normalizeText(a.title) < normalizeText(b.title) ? -1 : 1;
    });
    return cards;
  }

  function placeCards(markers) {
    var groups = {};
    var order = [];
    var i;
    for (i = 0; i < markers.length; i++) {
      var m = markers[i] || {};
      var city = String(m.city || '').trim();
      var country = String(m.country || '').trim();
      if (!city && !country) continue;
      var key = normalizeText(city) + '|' + normalizeText(country);
      if (!groups[key]) {
        groups[key] = {
          city: city,
          country: country,
          title: city ? (country ? city + ', ' + country : city) : country,
          count: 0,
          coverAssetId: m.id || m.assetId || ''
        };
        order.push(key);
      }
      groups[key].count += 1;
      if (!groups[key].coverAssetId && (m.id || m.assetId)) {
        groups[key].coverAssetId = m.id || m.assetId;
      }
    }
    var cards = [];
    for (i = 0; i < order.length; i++) {
      var place = groups[order[i]];
      cards.push({
        id: order[i],
        title: place.title,
        subtitle: itemCountText(place.count),
        coverAssetId: place.coverAssetId,
        city: place.city,
        country: place.country
      });
    }
    cards.sort(function (a, b) {
      return b.count - a.count || (normalizeText(a.title) < normalizeText(b.title) ? -1 : 1);
    });
    return cards;
  }

  function memoryCards(memories) {
    var cards = [];
    var i;
    for (i = 0; i < memories.length; i++) {
      var m = memories[i];
      if (!m || m.showOnMemories === false) continue;
      var assets = normalizeAssetList(m.assets || m.memoryAssets);
      var start = TV.formatDate(m.startDate);
      var end = TV.formatDate(m.endDate);
      var span = start && end && start !== end ? start + ' – ' + end : start || end || String(m.description || '');
      var count = Number(m.assetCount || assets.length || 0) || 0;
      var coverId = m.coverAssetId || (assets[0] && assets[0].id) || m.thumbnailAssetId || m.assetId || '';
      cards.push({
        id: m.id || 'memoria-' + i,
        title: String(m.name || '').trim() || 'Recuerdo',
        subtitle: span + (count ? (span ? ' · ' : '') + itemCountText(count) : ''),
        coverAssetId: coverId,
        assets: assets
      });
    }
    return cards;
  }

  function recentCards(assets) {
    if (!assets.length) return [];
    return [
      {
        id: 'recent',
        title: 'Añadidas recientemente',
        subtitle: itemCountText(assets.length) + ' · abrir cronología completa',
        coverAssetId: assets[0].id
      }
    ];
  }

  function filterPlaceAssets(items, place) {
    if (!place.city && !place.country) return items;
    var hasExif = false;
    var i;
    for (i = 0; i < items.length; i++) {
      var info = items[i] && items[i].exifInfo;
      if (info && (info.city || info.country)) {
        hasExif = true;
        break;
      }
    }
    if (!hasExif) return items;
    var out = [];
    for (i = 0; i < items.length; i++) {
      var exif = (items[i] && items[i].exifInfo) || {};
      var cityOk = !place.city || (exif.city && normalizeText(exif.city) === normalizeText(place.city));
      var countryOk = !place.country || (exif.country && normalizeText(exif.country) === normalizeText(place.country));
      if (cityOk && countryOk) out.push(items[i]);
    }
    return out;
  }

  function loadExploreSection(key, fetcher, transform, reset) {
    var cache = state.explore[key];
    if (cache.loading) return cache.promise || Promise.resolve(0);
    if (cache.items && !reset) return Promise.resolve(0);

    cache.loading = true;
    cache.error = '';
    cache.promise = fetcher()
      .then(function (raw) {
        cache.loading = false;
        cache.promise = null;
        cache.items = transform(raw);
        if (state.view === 'explore') renderExploreView();
        return cache.items.length;
      })
      .catch(function (error) {
        cache.loading = false;
        cache.promise = null;
        if (state.view !== 'explore') return 0;
        if (error && (error.status === 401 || error.code === 'unauthorized')) {
          handleApiError(error, 'explorar');
          return 0;
        }
        cache.error =
          error && (error.status === 404 || error.status === 400)
            ? 'Esta sección no está disponible en tu versión de Immich.'
            : (error && error.message) || 'No se pudo cargar esta sección.';
        renderExploreView();
        return 0;
      });
    return cache.promise;
  }

  function loadExplore(reset) {
    TV.Focus.setActiveView('explore');
    setHeader('Explorar', 'Personas, lugares, recuerdos y añadidas recientemente');
    setFooter('OK abrir · OK en la barra para buscar · ← menú · Atrás salir');
    if (reset) {
      state.explore = {
        people: emptyExploreCache(),
        places: emptyExploreCache(),
        memories: emptyExploreCache(),
        recent: emptyExploreCache()
      };
      TV.views.renderSkeleton(body(), 8, 'albums');
      TV.Focus.setContent({ items: [], columns: 1 });
    } else if (!state.explore.people.items && !state.explore.places.items) {
      TV.views.renderSkeleton(body(), 8, 'albums');
      TV.Focus.setContent({ items: [], columns: 1 });
    } else {
      renderExploreView();
    }

    return Promise.all([
      loadExploreSection('people', function () { return state.api.people(); }, personCards, reset),
      loadExploreSection('places', function () { return state.api.mapAssets(); }, placeCards, reset),
      loadExploreSection('memories', function () { return state.api.memories(); }, memoryCards, reset),
      loadExploreSection('recent', function () { return state.api.timelinePage(1, 24); }, function (r) {
        return recentCards(r.items || []);
      }, reset)
    ]);
  }

  function buildExploreSection(id, title, key, emptyText) {
    var cache = state.explore[key];
    var section = { id: id, title: title, cards: [], emptyText: emptyText };
    if (cache.loading && !cache.items) {
      section.note = 'Cargando…';
    } else if (cache.error && !cache.items) {
      section.note = cache.error;
    } else {
      section.cards = cache.items || [];
      section.subtitle = section.cards.length ? TV.formatNumber(section.cards.length) : '';
    }
    return section;
  }

  function renderExploreView(focusIndex) {
    var keep = typeof focusIndex === 'number'
      ? focusIndex
      : (state.view === 'explore' ? TV.Focus.currentIndex() : 0);
    var keepScroll = state.view === 'explore' ? body().scrollTop : 0;
    var peopleSection = buildExploreSection(
      'people',
      'Personas',
      'people',
      'Aún no hay personas identificadas en Immich.'
    );
    peopleSection.variant = 'person-tile';
    var sections = [
      peopleSection,
      buildExploreSection('places', 'Lugares', 'places', 'No se encontraron fotos con ubicación.'),
      buildExploreSection('memories', 'Recuerdos', 'memories', 'Todavía no hay recuerdos en Immich.'),
      buildExploreSection('recent', 'Añadidas recientemente', 'recent', 'Tu biblioteca está vacía.')
    ];

    var result = TV.views.renderExplore(app, body(), sections, {
      query: '',
      onEditQuery: function () {
        promptSearch('');
      },
      onOpen: openExploreItem
    });
    state.yearButtons = [];
    state.yearJumps = [];
    body().scrollTop = keepScroll;
    TV.Focus.setContent({
      items: result.items,
      rows: result.rows,
      columns: result.columns,
      startIndex: keep,
      resetScroll: false,
      onEnter: activateElement
    });
    setHeader('Explorar', 'Personas, lugares, recuerdos y añadidas recientemente');
    setFooter('OK abrir · OK en la barra para buscar · ← menú · Atrás salir');
    state.currentAssets = null;
  }

  function openExploreItem(sectionId, index) {
    var cache = state.explore[sectionId];
    var entry = cache && cache.items && cache.items[index];
    if (!entry) return;
    if (sectionId === 'people') {
      openCollection({
        kind: 'person',
        key: 'person-' + entry.id,
        title: entry.title,
        subtitle: 'Fotos de esta persona',
        fetch: function (page, size) {
          return state.api.personAssetsPage(entry.id, page, size);
        }
      });
    } else if (sectionId === 'places') {
      openCollection({
        kind: 'place',
        key: 'place-' + entry.id,
        title: entry.title,
        subtitle: 'Fotos de este lugar',
        fetch: function (page, size) {
          return state.api
            .placeAssetsPage(entry, page, size)
            .then(function (result) {
              return { items: filterPlaceAssets(result.items || [], entry) };
            })
            .catch(function (error) {
              if (error && (error.status === 400 || error.status === 422)) {
                return state.api.queryAssetsPage(entry.city || entry.country, page, size);
              }
              throw error;
            });
        }
      });
    } else if (sectionId === 'memories') {
      var inlineAssets = entry.assets || [];
      openCollection({
        kind: 'memory',
        key: 'memory-' + entry.id,
        title: entry.title,
        subtitle: entry.subtitle || 'Recuerdo',
        fetch: function () {
          if (inlineAssets.length) return Promise.resolve({ items: inlineAssets, done: true });
          return state.api.memory(entry.id).then(function (detail) {
            var assets = normalizeAssetList((detail && (detail.assets || detail.memoryAssets)) || []);
            return { items: assets, done: true };
          });
        }
      });
    } else if (sectionId === 'recent') {
      openCollection({
        kind: 'recent',
        key: 'recent',
        title: 'Añadidas recientemente',
        subtitle: 'Cronología completa de tu biblioteca',
        fetch: function (page, size) {
          return state.api.timelinePage(page, size);
        }
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Search: photos, videos and albums                                   */
  /* ------------------------------------------------------------------ */

  function promptSearch(initial) {
    var value = typeof initial === 'string' ? initial : '';
    if (state.prefs.keyboardMode === 'native') {
      TV.NativeInput.open({
        title: 'Buscar en Immich',
        value: value,
        placeholder: 'Fotos, vídeos, álbumes…',
        maxLength: 120,
        onDone: function (text) {
          runSearch(String(text || '').trim());
        }
      });
    } else {
      TV.Keyboard.open({
        title: 'Buscar en Immich',
        value: value,
        maxLength: 120,
        onDone: function (text) {
          runSearch(String(text || '').trim());
        }
      });
    }
  }

  function runSearch(query) {
    state.search = {
      query: query || '',
      albums: [],
      assets: [],
      page: 0,
      loading: false,
      done: false,
      promise: null,
      error: '',
      fallback: false
    };
    navigate('search');
    return loadSearch(true);
  }

  function matchingAlbums(query) {
    var albums = state.albums.items || [];
    var needle = normalizeText(query);
    var out = [];
    var i;
    for (i = 0; i < albums.length; i++) {
      if (normalizeText(albums[i].albumName).indexOf(needle) !== -1) out.push(albums[i]);
    }
    return out;
  }

  function loadAlbumsForSearch() {
    if (state.albums.items) return Promise.resolve(state.albums.items);
    return state.api
      .albums()
      .then(function (list) {
        state.albums.items = list;
        return list;
      })
      .catch(function () {
        return [];
      });
  }

  function collectSearchText(value) {
    if (!value) return '';
    if (Array.isArray(value)) {
      var parts = [];
      for (var i = 0; i < value.length; i++) parts.push(collectSearchText(value[i]));
      return parts.join(' ');
    }
    if (typeof value === 'object') {
      return collectSearchText(value.name || value.tagName || value.value || '');
    }
    return String(value);
  }

  function filterAssetsByQuery(assets, query) {
    var needle = normalizeText(query);
    var out = [];
    var i;
    for (i = 0; i < assets.length; i++) {
      var a = assets[i];
      var exif = a.exifInfo || {};
      var haystack = normalizeText(
        [
          a.originalFileName,
          a.filename,
          a.description,
          exif.city,
          exif.state,
          exif.country,
          exif.description,
          exif.model,
          exif.make,
          exif.lensModel,
          collectSearchText(exif.tags),
          collectSearchText(a.people),
          collectSearchText(a.tags),
          TV.assetDate(a)
        ].join(' ')
      );
      if (haystack.indexOf(needle) !== -1) out.push(a);
    }
    return out;
  }

  function fallbackSearch(query, size) {
    var s = state.search;
    if (s.fallbackPromise) return s.fallbackPromise;
    var collected = [];
    var page = 1;
    var maxPages = 10;

    function next() {
      return state.api.timelinePage(page, size).then(function (result) {
        collected = collected.concat(filterAssetsByQuery(result.items || [], query));
        page += 1;
        if (
          result.done === true || (result.items || []).length < size ||
          result.nextPage === null || page > maxPages
        ) {
          return { items: collected.slice(0, size), remaining: collected.slice(size), done: true };
        }
        return next();
      });
    }

    s.fallbackPromise = next().then(function (result) {
      s.fallbackItems = result.remaining;
      return { items: result.items, done: true };
    });
    return s.fallbackPromise;
  }

  function fetchSearchPage(query, page, size) {
    var s = state.search;
    if (s.fallback) {
      if (page === 1) {
        s.fallbackPromise = null;
        return fallbackSearch(query, size);
      }
      var rest = s.fallbackItems || [];
      var batch = rest.slice(0, size);
      s.fallbackItems = rest.slice(size);
      return Promise.resolve({ items: batch, done: true });
    }
    return state.api.queryAssetsPage(query, page, size).catch(function (error) {
      if (error && (error.status === 400 || error.status === 404 || error.status === 422)) {
        s.fallback = true;
        s.fallbackPromise = null;
        s.fallbackItems = [];
        return fetchSearchPage(query, page, size);
      }
      throw error;
    });
  }

  function loadSearch(reset) {
    var s = state.search;
    if (!s.query) return Promise.resolve(0);
    if (s.loading && !reset) return s.promise || Promise.resolve(0);
    if (!reset && s.done) return Promise.resolve(0);

    if (reset) {
      s.albums = [];
      s.assets = [];
      s.page = 0;
      s.done = false;
      s.error = '';
      s.fallback = false;
    }
    var token = (s.token || 0) + 1;
    s.token = token;
    s.loading = true;
    s.promise = Promise.all([
      reset ? loadAlbumsForSearch() : Promise.resolve(state.albums.items || []),
      fetchSearchPage(s.query, s.page + 1, PAGE_SIZE)
    ])
      .then(function (results) {
        if (state.view !== 'search' || state.search.query !== s.query || s.token !== token) {
          if (s.token === token) {
            s.loading = false;
            s.promise = null;
          }
          return 0;
        }
        s.albums = matchingAlbums(s.query);
        /* Some Immich versions ignore "query" when paging, returning the
         * whole library on later pages. Only keep assets that really match
         * the query and stop as soon as a page brings no matches. */
        var incoming = results[1].items || [];
        if (!s.fallback) incoming = filterAssetsByQuery(incoming, s.query);
        var added = addUnique(s.assets, incoming);
        s.page += 1;
        s.done = results[1].done === true || incoming.length < PAGE_SIZE;
        s.loading = false;
        s.promise = null;
        renderSearchView();
        return added;
      })
      .catch(function (error) {
        if (s.token === token) {
          s.loading = false;
          s.promise = null;
        }
        if (state.view !== 'search' || state.search.query !== s.query || s.token !== token) return 0;
        if (handleApiError(error, 'la búsqueda')) return 0;
        s.error = (error && error.message) || 'No se pudo buscar en Immich.';
        renderSearchView();
        return 0;
      });
    return s.promise;
  }

  function renderSearchView() {
    var s = state.search;
    var keep = state.view === 'search' ? TV.Focus.currentIndex() : 0;
    var keepScroll = state.view === 'search' ? body().scrollTop : 0;
    var focusedTile = TV.Focus.getItems()[keep];
    var keepAssetIndex = focusedTile && typeof focusedTile.__index === 'number' ? focusedTile.__index : 0;
    var timelineStart = 0;

    if (s.error) {
      var err = renderLoadError(body(), { message: s.error }, function () {
        s.error = '';
        loadSearch(true);
      });
      state.yearButtons = [];
      state.yearJumps = [];
      TV.Focus.setContent({ items: err.items, columns: 1, startIndex: 0, onEnter: activateElement });
      setHeader('Buscar', s.query || 'Fotos, vídeos y álbumes');
      return;
    }

    var result = TV.views.renderSearch(app, body(), {
      query: s.query,
      albums: s.albums,
      assets: s.assets,
      assetCount: s.assets.length,
      onEditQuery: function () {
        promptSearch(s.query);
      },
      onOpen: openViewerAt,
      onOpenAlbum: openSearchAlbumAt,
      onYearJump: function (assetIndex) {
        TV.Focus.focusContent(timelineStart + assetIndex);
      }
    });
    timelineStart = result.timelineStart;
    state.yearButtons = result.rail
      ? Array.prototype.slice.call(result.rail.querySelectorAll('.year-button'))
      : [];
    state.yearJumps = result.jumpYears || [];
    var startIndex = keep;
    if (state.view !== 'search' || (focusedTile && focusedTile.classList.contains('search-bar'))) {
      startIndex = 0;
    } else if (focusedTile && timelineStart > 0) {
      var idx = -1;
      for (var i = 0; i < result.items.length; i++) {
        if (result.items[i].__index === keepAssetIndex && i >= timelineStart) {
          idx = i;
          break;
        }
      }
      if (idx !== -1) startIndex = idx;
    }
    body().scrollTop = keepScroll;
    TV.Focus.setContent({
      items: result.items,
      rows: result.rows,
      columns: result.columns,
      startIndex: startIndex,
      resetScroll: false,
      onEnter: activateElement,
      onFocus: onSearchFocus
    });
    state.currentAssets = s.assets;
    setHeader('Buscar', s.query ? 'Resultados para «' + s.query + '»' : 'Fotos, vídeos y álbumes');
    setFooter('OK abrir · OK en la barra para buscar · Info años · ← menú · Atrás salir');
  }

  function onSearchFocus(index) {
    var s = state.search;
    var items = TV.Focus.getItems();
    if (!items.length || s.loading || s.done || s.assets.length < PAGE_SIZE) return;
    if (index < items.length - 8) return;
    loadSearch(false);
  }

  function openSearchAlbumAt(index) {
    var album = state.search.albums[index];
    if (!album) return;
    navigate('album', { albumId: album.id, albumName: album.albumName, returnTo: 'search' });
  }

  /* ------------------------------------------------------------------ */
  /* Collection view: assets of a person, place, memory or recent photos  */
  /* ------------------------------------------------------------------ */

  function openCollection(options) {
    state.collection = emptyCollection();
    state.collection.kind = options.kind;
    state.collection.key = options.key;
    state.collection.title = options.title;
    state.collection.subtitle = options.subtitle || '';
    state.collection.fetch = options.fetch;
    navigate('collection');
  }

  function loadCollection(reset) {
    var col = state.collection;
    if (col.loading) return col.promise || Promise.resolve(0);
    if (!reset && col.done) return Promise.resolve(0);
    if (!col.fetch) return Promise.resolve(0);

    if (reset) {
      col.items = [];
      col.page = 0;
      col.done = false;
    }
    var key = col.key;
    col.loading = true;
    col.promise = col.fetch(col.page + 1, PAGE_SIZE)
      .then(function (result) {
        if (state.view !== 'collection' || state.collection.key !== key) {
          col.loading = false;
          col.promise = null;
          return 0;
        }
        var added = addUnique(col.items, normalizeAssetList(result.items || []));
        col.page += 1;
        col.done = result.done === true || (result.items || []).length < PAGE_SIZE;
        col.loading = false;
        col.promise = null;
        renderCollectionView();
        return added;
      })
      .catch(function (error) {
        col.loading = false;
        col.promise = null;
        if (state.view !== 'collection' || state.collection.key !== key) return 0;
        if (handleApiError(error, col.title.toLowerCase())) return 0;
        if (!col.items.length) {
          var errView = renderLoadError(body(), error, function () {
            loadCollection(true);
          });
          state.yearButtons = [];
          state.yearJumps = [];
          TV.Focus.setContent({ items: errView.items, columns: 1, onEnter: activateElement });
          setHeader(col.title, 'No se pudo cargar');
        } else {
          toast('No se pudieron cargar más elementos.', 'error');
        }
        return 0;
      });
    return col.promise;
  }

  function renderCollectionView() {
    var col = state.collection;
    if (!col.items.length) {
      var empty = TV.views.renderMessage(body(), {
        title: 'Sin elementos',
        text: 'No hay fotos ni vídeos en esta sección.',
        actionLabel: 'Actualizar',
        onAction: function () {
          loadCollection(true);
        },
        icon: ''
      });
      state.yearButtons = [];
      state.yearJumps = [];
      TV.Focus.setContent({ items: empty.items, columns: 1, onEnter: activateElement });
      setHeader(col.title, col.subtitle);
      return;
    }
    renderTimelineGrid(col.items, 'collection-' + col.key);
    state.currentAssets = col.items;
    setHeader(col.title, TV.formatNumber(col.items.length) + (col.done ? ' elementos' : '+ elementos'));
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

  function renderAboutView() {
    var result = TV.views.renderAbout(app);
    setHeader('Acerca de', 'Créditos y versión de la aplicación');
    setFooter('OK abrir sección · ← menú · Atrás volver a Fotos');
    TV.Focus.setContent({
      items: result.items,
      columns: 1,
      mode: 'list',
      startIndex: 0,
      onEnter: activateElement
    });
    state.currentAssets = null;
  }

  function onGridFocus(index) {
    var total = TV.Focus.getItems().length;
    if (!total || index < total - 8) return;
    if (TIMELINE_VIEWS[state.view]) loadTimeline(state.view, false);
    else if (state.view === 'album') loadAlbum(false);
    else if (state.view === 'collection') loadCollection(false);
    else if (state.view === 'search') loadSearch(false);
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
    if (state.view === 'collection') {
      return loadCollection(false).then(function (added) {
        return added > 0;
      });
    }
    if (state.view === 'search') {
      return loadSearch(false).then(function (added) {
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
      setFooter(
        'OK abrir · Info años · Atrás volver a ' +
          (state.album.parent === 'search' ? 'la búsqueda' : 'álbumes')
      );
    } else if (state.view === 'explore') {
      setFooter('OK abrir · OK en la barra para buscar · ← menú · Atrás salir');
    } else if (state.view === 'search') {
      setFooter('OK abrir · OK en la barra para buscar · Info años · ← menú · Atrás salir');
    } else if (state.view === 'collection') {
      setFooter('OK abrir · Info años · ← menú · Atrás volver a Explorar');
    } else if (state.view === 'about') {
      setFooter('OK volver a Fotos · ← menú · Atrás salir');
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
      state.album.parent = options.returnTo === 'search' ? 'search' : 'albums';
      TV.Focus.setActiveView('albums');
      updateFooterForView();
      setHeader(albumName || 'Álbum', 'Cargando…');
      TV.views.renderSkeleton(body(), 15, 'assets');
      TV.Focus.setContent({ items: [], columns: 1 });
      loadAlbum(true);
      return;
    }

    if (view === 'explore') {
      loadExplore(!!options.refresh);
      return;
    }

    if (view === 'search') {
      TV.Focus.setActiveView('search');
      renderSearchView();
      return;
    }

    if (view === 'collection') {
      var col = state.collection;
      TV.Focus.setActiveView('explore');
      setHeader(col.title, 'Cargando…');
      setFooter('OK abrir · Info años · ← menú · Atrás volver a Explorar');
      TV.views.renderSkeleton(body(), 15, 'assets');
      TV.Focus.setContent({ items: [], columns: 1 });
      loadCollection(true);
      return;
    }

    if (view === 'settings') {
      TV.Focus.setActiveView('settings');
      renderSettingsView(0);
    }

    if (view === 'about') {
      TV.Focus.setActiveView('about');
      renderAboutView();
    }
  }

  function handleBack() {
    if (state.view === 'album') {
      navigate(state.album.parent || 'albums');
      return;
    }
    if (state.view === 'collection') {
      navigate(state.collection.parent || 'explore');
      return;
    }
    if (state.view === 'search') {
      navigate('library');
      return;
    }
    if (
      state.view === 'settings' ||
      state.view === 'about' ||
      (TIMELINE_VIEWS[state.view] && state.view !== 'library')
    ) {
      navigate('library');
      return;
    }
    if (state.view === 'explore') {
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
      if (
        TIMELINE_VIEWS[state.view] ||
        state.view === 'album' ||
        state.view === 'collection' ||
        state.view === 'search'
      ) {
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
        } else if (state.view === 'explore' && (state.explore.people.items || state.explore.places.items)) {
          renderExploreView();
        } else if (state.view === 'search') {
          renderSearchView();
        } else if (state.view === 'collection' && state.collection.items.length) {
          renderCollectionView();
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
  app.goToLibrary = function () { navigate('library'); };
  app.toast = toast;

  TV.app = app;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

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

  var TIMELINE_GAP = 8;

  function columnsFor(kind) {
    var width = global.innerWidth || 1920;
    var columns = width >= 1600 ? 6 : width >= 1180 ? 5 : 4;
    if (kind === 'albums') columns = Math.max(2, columns - 1);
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

  function createAssetTile(app, asset) {
    var tile = element('button', 'tile');
    tile.type = 'button';
    tile.tabIndex = -1;
    tile.__asset = asset;

    var thumb = element('span', 'thumb');
    var img = element('img');
    img.alt = '';
    img.setAttribute('src', app.api().thumbnailUrl(asset.id, 'thumbnail'));
    var hqUrl = app.api().thumbnailUrl(asset.id, 'preview');
    img.draggable = false;

    var shade = element('span', 'tile-shade');
    var date = element('span', 'tile-date', TV.formatDateTime(TV.assetDate(asset)));

    thumb.appendChild(img);
    thumb.appendChild(shade);
    thumb.appendChild(date);
    if (TV.isVideo(asset)) thumb.appendChild(videoBadge(asset));

    tile.appendChild(thumb);
    wireImage(img, thumb, hqUrl);
    activateOnClick(tile, function () {
      if (tile.__activate) tile.__activate();
    });
    return tile;
  }

  function groupByDay(assets) {
    var groups = [];
    var i;
    for (i = 0; i < assets.length; i++) {
      var parts = TV.localDateParts(TV.assetDate(assets[i]));
      var dayKey = parts ? parts.dateKey : 'sin-fecha';
      var monthKey = parts ? parts.monthKey : '';
      var last = groups.length ? groups[groups.length - 1] : null;
      if (!last || last.dayKey !== dayKey) {
        groups.push({
          dayKey: dayKey,
          monthKey: monthKey,
          dateValue: TV.assetDate(assets[i]),
          items: []
        });
        last = groups[groups.length - 1];
      }
      last.items.push({ asset: assets[i], index: i, ratio: TV.assetRatio(assets[i]) });
    }
    return groups;
  }

  function packRows(items, width, targetHeight) {
    var rows = [];
    var current = [];
    var ratioSum = 0;
    var i;
    for (i = 0; i < items.length; i++) {
      var item = items[i];
      var needed = (ratioSum + item.ratio) * targetHeight + current.length * TIMELINE_GAP;
      if (current.length && needed > width) {
        rows.push({ items: current, ratioSum: ratioSum, full: true });
        current = [];
        ratioSum = 0;
      }
      current.push(item);
      ratioSum += item.ratio;
    }
    if (current.length) {
      rows.push({ items: current, ratioSum: ratioSum, full: false });
    }
    return rows;
  }

  /**
   * Immich's web timeline uses a justified layout: photos keep their original
   * aspect ratio, share a row height and fill the row width, grouped by day
   * and month with a year rail on the right. Implemented with flexbox and
   * computed pixel sizes so Tizen 3.0 renders it identically to newer TVs.
   */
  function renderGrid(app, container, assets, options) {
    options = options || {};
    var cacheKey = options.cacheKey || 'default';
    /* Reuse DOM nodes only within the same collection, never across views. */
    if (!container.__timelineCache || container.__timelineCache.key !== cacheKey) {
      container.__timelineCache = { key: cacheKey, tiles: {} };
    }
    var cache = container.__timelineCache.tiles;
    container.innerHTML = '';

    var timeline = element('div', 'timeline');
    var content = element('div', 'timeline-content');
    var rail = element('div', 'year-rail');
    timeline.appendChild(content);
    timeline.appendChild(rail);
    container.appendChild(timeline);

    var measuredWidth = content.clientWidth || Math.max(160, (global.innerWidth || 1920) - 360);
    var width = Math.max(120, measuredWidth - 2);
    var targetHeight = Math.max(110, Math.min(340, Math.round(width / 4.5)));

    var groups = groupByDay(assets);
    var items = [];
    var rowIndices = [];
    var maxColumns = 1;
    var jumpYears = [];
    var seenYears = {};
    var lastMonth = '';

    var i;
    for (i = 0; i < groups.length; i++) {
      var group = groups[i];
      if (group.monthKey && group.monthKey !== lastMonth) {
        var monthHeading = element('div', 'month-heading', TV.formatMonthLabel(group.monthKey));
        monthHeading.setAttribute('data-month', group.monthKey);
        content.appendChild(monthHeading);
        lastMonth = group.monthKey;
      }

      var year = group.dayKey.slice(0, 4);
      if (!seenYears[year]) {
        seenYears[year] = true;
        jumpYears.push({ year: year, firstIndex: group.items[0].index, dayKey: group.dayKey });
      }

      var dayHeading = element('div', 'day-heading');
      dayHeading.setAttribute('data-day', group.dayKey);
      dayHeading.setAttribute('data-year', year);
      dayHeading.setAttribute('title', TV.formatDate(group.dateValue));
      dayHeading.appendChild(element('span', 'day-heading-title', TV.formatDayLabel(group.dateValue)));
      content.appendChild(dayHeading);

      var rows = packRows(group.items, width, targetHeight);
      var r;
      for (r = 0; r < rows.length; r++) {
        var row = rows[r];
        var rowHeight = row.full
          ? (width - (row.items.length - 1) * TIMELINE_GAP) / row.ratioSum
          : targetHeight;
        var rowEl = element('div', 'timeline-row');
        rowEl.style.height = Math.round(rowHeight) + 'px';
        rowEl.style.marginBottom = TIMELINE_GAP + 'px';

        var indices = [];
        var j;
        for (j = 0; j < row.items.length; j++) {
          var entry = row.items[j];
          var key = entry.asset.id || 'idx-' + entry.index;
          var tile = cache[key];
          if (!tile) {
            tile = createAssetTile(app, entry.asset);
            cache[key] = tile;
          }
          tile.__index = entry.index;
          tile.__activate = (function (index) {
            return function () {
              if (typeof options.onOpen === 'function') options.onOpen(index);
            };
          })(entry.index);
          tile.style.width = Math.round(entry.ratio * rowHeight) + 'px';
          tile.style.height = Math.round(rowHeight) + 'px';
          rowEl.appendChild(tile);
          items.push(tile);
          indices.push(items.length - 1);
        }
        rowIndices.push(indices);
        if (indices.length > maxColumns) maxColumns = indices.length;
        content.appendChild(rowEl);
      }
    }

    var y;
    for (y = 0; y < jumpYears.length; y++) {
      (function (jump) {
        var button = element('button', 'year-button', jump.year);
        button.type = 'button';
        button.tabIndex = -1;
        button.setAttribute('data-year', jump.year);
        button.__activate = function () {
          jump.scrollTo();
          if (typeof options.onYearJump === 'function') options.onYearJump(jump.firstIndex);
        };
        button.addEventListener('click', function (event) {
          event.preventDefault();
          button.__activate();
        });
        rail.appendChild(button);
        jump.scrollTo = function () {
          var target = content.querySelector('[data-day="' + jump.dayKey + '"]');
          if (target && target.scrollIntoView) {
            try {
              target.scrollIntoView({ block: 'start' });
            } catch (e) {
              target.scrollIntoView(true);
            }
          }
        };
      })(jumpYears[y]);
    }

    if (!jumpYears.length) rail.hidden = true;

    return {
      items: items,
      columns: maxColumns,
      rows: rowIndices,
      jumpYears: jumpYears,
      rail: rail
    };
  }

  function albumMetaText(album) {
    var start = TV.formatDate(album.startDate);
    var end = TV.formatDate(album.endDate);
    var count = typeof album.assetCount === 'number' ? album.assetCount : 0;
    var countText = TV.formatNumber(count) + (count === 1 ? ' elemento' : ' elementos');
    if (start && end && start !== end) return start + ' – ' + end + ' · ' + countText;
    if (start) return start + ' · ' + countText;
    return countText;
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

    var caption = element('span', 'album-caption');
    caption.appendChild(element('span', 'album-name', album.albumName || 'Álbum sin nombre'));
    caption.appendChild(element('span', 'album-count', albumMetaText(album)));

    tile.appendChild(cover);
    tile.appendChild(caption);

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
    var rows = [];
    var i;
    for (i = 0; i < albums.length; i++) {
      var tile = createAlbumTile(app, albums[i], i, options.onOpen);
      grid.appendChild(tile);
      items.push(tile);
    }
    applyColumns(grid, columns, 8);
    container.appendChild(grid);
    for (i = 0; i < items.length; i += columns) {
      var row = [];
      var c;
      for (c = i; c < Math.min(i + columns, items.length); c++) row.push(c);
      rows.push(row);
    }
    return { items: items, rows: rows, columns: columns };
  }

  /** Square/round card used by Explore sections and album search results. */
  function createExploreCard(app, entry, index, onOpen, variant) {
    var tile = element('button', 'album-tile' + (variant ? ' ' + variant : ''));
    tile.type = 'button';
    tile.tabIndex = -1;

    var cover = element('span', 'album-cover');
    var initial = (entry.title || '?').replace(/^\s+/, '').charAt(0).toUpperCase() || '?';
    function fallbackCover() {
      if (cover.classList.contains('empty')) return;
      cover.classList.add('empty');
      cover.appendChild(element('span', 'album-placeholder', initial));
    }
    if (entry.coverUrl) {
      var direct = element('img');
      direct.alt = '';
      direct.setAttribute('src', entry.coverUrl);
      direct.draggable = false;
      direct.addEventListener('error', fallbackCover);
      cover.appendChild(direct);
      wireImage(direct, cover, '');
    } else if (entry.coverAssetId) {
      var img = element('img');
      img.alt = '';
      img.setAttribute('src', app.api().thumbnailUrl(entry.coverAssetId, 'thumbnail'));
      img.draggable = false;
      img.addEventListener('error', fallbackCover);
      cover.appendChild(img);
      wireImage(img, cover, app.api().thumbnailUrl(entry.coverAssetId, 'preview'));
    } else {
      fallbackCover();
    }

    var caption = element('span', 'album-caption');
    caption.appendChild(element('span', 'album-name', entry.title || 'Sin nombre'));
    caption.appendChild(element('span', 'album-count', entry.subtitle || ''));
    tile.appendChild(cover);
    tile.appendChild(caption);

    activateOnClick(tile, function () {
      onOpen(index);
    });
    return tile;
  }

  function renderSearchBar(container, options) {
    var bar = element('button', 'search-bar');
    bar.type = 'button';
    bar.tabIndex = -1;
    bar.appendChild(element('span', 'search-bar-label', 'Buscar'));
    bar.appendChild(
      element(
        'span',
        'search-bar-value' + (options.query ? '' : ' placeholder'),
        options.query || 'Fotos, vídeos, álbumes… (pulsa OK)'
      )
    );
    activateOnClick(bar, function () {
      if (typeof options.onEditQuery === 'function') options.onEditQuery();
    });
    container.appendChild(bar);
    return bar;
  }

  function renderCardSection(app, container, section, options, state) {
    var heading = element('div', 'section-heading');
    heading.appendChild(document.createTextNode(section.title));
    if (section.subtitle) {
      heading.appendChild(element('span', 'section-heading-meta', ' · ' + section.subtitle));
    }
    container.appendChild(heading);

    if (section.note) {
      container.appendChild(element('p', 'section-note', section.note));
      return;
    }

    var cards = section.cards || [];
    if (!cards.length) {
      container.appendChild(element('p', 'section-note', section.emptyText || 'Sin elementos.'));
      return;
    }

    var grid = element('div', 'album-grid');
    var columns = columnsFor('albums');
    var offset = state.items.length;
    var i;
    for (i = 0; i < cards.length; i++) {
      (function (cardIndex) {
        var tile = createExploreCard(
          app,
          cards[cardIndex],
          cardIndex,
          function (index) {
            if (typeof options.onOpen === 'function') options.onOpen(section.id, index);
          },
          section.variant
        );
        grid.appendChild(tile);
        state.items.push(tile);
      })(i);
    }
    applyColumns(grid, columns, 8);
    container.appendChild(grid);

    var r;
    for (r = 0; r < cards.length; r += columns) {
      var row = [];
      var c;
      for (c = r; c < Math.min(r + columns, cards.length); c++) {
        row.push(offset + (c - r));
      }
      state.rows.push(row);
      if (row.length > state.columns) state.columns = row.length;
    }
  }

  /**
   * Explore hub: a search field plus stacked sections (Personas, Lugares,
   * Recuerdos, Añadidas recientemente), rendered as focusable card rows.
   */
  function renderExplore(app, container, sections, options) {
    options = options || {};
    container.innerHTML = '';
    var state = { items: [], rows: [], columns: 1 };
    var bar = renderSearchBar(container, options);
    state.items.push(bar);
    state.rows.push([0]);

    var i;
    for (i = 0; i < sections.length; i++) {
      renderCardSection(app, container, sections[i], options, state);
    }

    return {
      items: state.items,
      rows: state.rows,
      columns: state.columns
    };
  }

  /**
   * Search screen: a focusable native-keyboard field, matching album cards and
   * the same justified timeline used by the rest of the app.
   */
  function renderSearch(app, container, options) {
    options = options || {};
    container.innerHTML = '';
    var items = [];
    var rows = [];
    var maxColumns = 1;

    var bar = renderSearchBar(container, options);
    items.push(bar);
    rows.push([0]);

    if (!options.query) {
      var hintHost = element('div');
      container.appendChild(hintHost);
      renderMessage(hintHost, {
        title: 'Busca en tu biblioteca',
        text: 'Escribe un nombre, una ciudad, una fecha o cualquier palabra para encontrar fotos, vídeos y álbumes.',
        icon: ''
      });
      return { items: items, rows: rows, columns: 1, rail: null, jumpYears: [], timelineStart: 0 };
    }

    var albums = options.albums || [];
    if (albums.length) {
      var albumHeading = element('div', 'section-heading', 'Álbumes');
      container.appendChild(albumHeading);
      var albumGrid = element('div', 'album-grid');
      var albumCols = columnsFor('albums');
      var albumTiles = [];
      var a;
      for (a = 0; a < albums.length; a++) {
        var album = albums[a];
        var card = createExploreCard(
          app,
          {
            title: album.albumName || 'Álbum sin nombre',
            subtitle: albumMetaText(album),
            coverAssetId: album.albumThumbnailAssetId
          },
          a,
          function (index) {
            if (typeof options.onOpenAlbum === 'function') options.onOpenAlbum(index);
          }
        );
        albumGrid.appendChild(card);
        albumTiles.push(card);
      }
      applyColumns(albumGrid, albumCols, 8);
      container.appendChild(albumGrid);
      var offset = items.length;
      var r;
      for (r = 0; r < albumTiles.length; r += albumCols) {
        var row = [];
        var c;
        for (c = r; c < Math.min(r + albumCols, albumTiles.length); c++) {
          items.push(albumTiles[c]);
          row.push(offset + (c - r));
        }
        rows.push(row);
        if (row.length > maxColumns) maxColumns = row.length;
      }
    }

    var mediaHeading = element(
      'div',
      'section-heading',
      'Fotos y vídeos' + (options.assetCount ? ' · ' + TV.formatNumber(options.assetCount) : '')
    );
    container.appendChild(mediaHeading);
    var mediaHost = element('div', 'search-media');
    container.appendChild(mediaHost);
    var gridResult = renderGrid(app, mediaHost, options.assets || [], {
      cacheKey: 'search-' + options.query,
      onOpen: options.onOpen,
      onYearJump: options.onYearJump
    });
    var shift = items.length;
    var k;
    for (k = 0; k < gridResult.items.length; k++) items.push(gridResult.items[k]);
    for (k = 0; k < gridResult.rows.length; k++) {
      var shifted = [];
      var p;
      for (p = 0; p < gridResult.rows[k].length; p++) {
        shifted.push(gridResult.rows[k][p] + shift);
      }
      rows.push(shifted);
      if (shifted.length > maxColumns) maxColumns = shifted.length;
    }

    return {
      items: items,
      rows: rows,
      columns: maxColumns,
      rail: gridResult.rail,
      jumpYears: gridResult.jumpYears,
      timelineStart: shift
    };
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
    applyColumns(grid, columns, kind === 'albums' ? 8 : 12);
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

  function aboutBrand(src, alt, className, name) {
    var brand = element('div', 'about-brand');
    var logo = document.createElement('img');
    logo.className = 'about-brand-logo' + (className ? ' ' + className : '');
    logo.src = src;
    logo.alt = alt;
    brand.appendChild(logo);
    brand.appendChild(element('span', 'about-brand-name', name));
    return brand;
  }

  function renderAbout(app) {
    var container = document.getElementById('view-body');
    container.innerHTML = '';
    var panel = element('div', 'about-panel');

    var brands = element('div', 'about-brands');
    brands.appendChild(aboutBrand('icon.png', 'Immich', 'immich', 'Immich TV'));
    brands.appendChild(aboutBrand('assets/vera-technology.png', 'Vera Technology', '', 'Vera Technology'));
    panel.appendChild(brands);

    panel.appendChild(
      element('p', 'about-lead', 'Cliente no oficial de Immich para televisores Samsung Tizen.')
    );
    panel.appendChild(
      element('p', 'about-credit', '© 2026 Rafael Culebras & Vera Technology')
    );

    var meta = element('div', 'about-meta');
    meta.appendChild(element('span', 'about-meta-item', 'Versión ' + TV.APP_VERSION));
    meta.appendChild(element('span', 'about-meta-item', 'Solo lectura'));
    meta.appendChild(element('span', 'about-meta-item', 'github.com/rafajcc/immich-tv-tizen'));
    panel.appendChild(meta);

    panel.appendChild(
      element(
        'p',
        'about-note',
        'Immich forma parte de FUTO. Esta aplicación no está afiliada ni respaldada por Immich, FUTO ni Samsung. No sube, edita ni borra fotos ni vídeos de tu servidor.'
      )
    );

    var backButton = element('button', 'about-button', 'Volver a Fotos');
    backButton.type = 'button';
    backButton.tabIndex = -1;
    activateOnClick(backButton, function () {
      app.goToLibrary();
    });
    panel.appendChild(backButton);
    container.appendChild(panel);

    /* No focusable elements here: keep the remote focus on the side menu so
     * the button is not permanently highlighted on arrival. */
    return { items: [], columns: 1, mode: 'list' };
  }

  TV.views = {
    renderSetup: renderSetup,
    renderGrid: renderGrid,
    renderAlbums: renderAlbums,
    renderExplore: renderExplore,
    renderSearch: renderSearch,
    renderSkeleton: renderSkeleton,
    renderMessage: renderMessage,
    renderSettings: renderSettings,
    renderAbout: renderAbout,
    columnsFor: columnsFor
  };
})(window);

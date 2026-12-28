/*
 * Fullscreen viewer: photos with optional slideshow, videos with seek and
 * playback controls. All interaction is driven by the remote.
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;

  var els = {};
  var state = {
    open: false,
    api: null,
    assets: [],
    index: 0,
    prefs: { slideshowSeconds: 8, autoSlideshow: false },
    onClose: null,
    onNeedMore: null,
    playing: false,
    videoMode: false,
    loading: false,
    timer: null,
    chromeTimer: null,
    badgeTimer: null,
    loadToken: 0,
    slideRemaining: null,
    slideStartedAt: 0,
    retry: null,
    loadingMore: false
  };

  function init() {
    els.viewer = document.getElementById('viewer');
    els.stage = document.getElementById('viewer-stage');
    els.image = document.getElementById('viewer-image');
    els.video = document.getElementById('viewer-video');
    els.chrome = document.getElementById('viewer-chrome');
    els.title = document.getElementById('viewer-title');
    els.kind = document.getElementById('viewer-kind');
    els.counter = document.getElementById('viewer-counter');
    els.meta = document.getElementById('viewer-meta');
    els.hints = document.getElementById('viewer-hints');
    els.spinner = document.getElementById('viewer-spinner');
    els.progress = document.getElementById('viewer-progress');
    els.progressFill = document.getElementById('viewer-progress-fill');
    els.error = document.getElementById('viewer-error');
    els.badge = document.getElementById('viewer-playstate');

    els.video.addEventListener('timeupdate', onVideoProgress);
    els.video.addEventListener('ended', onVideoEnded);
    els.video.addEventListener('error', function () {
      if (!state.open || !state.videoMode) return;
      onMediaError('No se pudo reproducir este vídeo en el televisor.');
    });
    els.video.addEventListener('playing', function () {
      setLoading(false);
    });
    els.video.addEventListener('waiting', function () {
      setLoading(true);
    });

    els.stage.addEventListener('click', function () {
      if (!state.open) return;
      if (state.videoMode) toggleVideo();
      else toggleSlideshow();
      showChrome();
    });

    els.viewer.addEventListener('mousemove', function () {
      if (state.open) showChrome();
    });
  }

  function currentAsset() {
    return state.assets[state.index] || null;
  }

  function setLoading(value) {
    state.loading = !!value;
    els.spinner.hidden = !value;
  }

  function setError(text) {
    if (text) {
      els.error.textContent = text;
      els.error.hidden = false;
    } else {
      els.error.textContent = '';
      els.error.hidden = true;
    }
  }

  function flashBadge(text) {
    els.badge.textContent = text;
    els.badge.hidden = false;
    if (state.badgeTimer) clearTimeout(state.badgeTimer);
    state.badgeTimer = setTimeout(function () {
      els.badge.hidden = true;
    }, 1100);
  }

  function updateChrome() {
    var asset = currentAsset();
    if (!asset) return;
    var video = TV.isVideo(asset);
    var title = asset.originalFileName || (video ? 'Vídeo' : 'Foto');
    els.title.textContent = title;
    els.kind.textContent = video ? 'Vídeo' : 'Foto';
    els.counter.textContent = state.index + 1 + ' / ' + state.assets.length;

    var meta = TV.formatDate(TV.assetDate(asset));
    if (video) {
      var duration = TV.formatDuration(TV.assetDuration(asset));
      if (duration) meta = (meta ? meta + ' · ' : '') + duration;
    }
    els.meta.textContent = meta;

    if (video) {
      els.hints.textContent = '← → 10 s · ↑ ↓ 60 s · OK pausa · Atrás salir';
    } else {
      els.hints.textContent = state.playing
        ? '← → cambiar · OK pausar · Atrás salir'
        : '← → cambiar · OK iniciar presentación · Atrás salir';
    }
  }

  function showChrome() {
    els.chrome.classList.add('visible');
    if (state.chromeTimer) clearTimeout(state.chromeTimer);
    state.chromeTimer = setTimeout(function () {
      if (state.open) els.chrome.classList.remove('visible');
    }, 4500);
  }

  function clearProgress() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    els.progressFill.style.transition = 'none';
    els.progressFill.style.width = '0%';
    els.progress.hidden = true;
  }

  function freezeProgress() {
    var parentWidth = els.progress.getBoundingClientRect().width || 1;
    var fillWidth = els.progressFill.getBoundingClientRect().width || 0;
    els.progressFill.style.transition = 'none';
    els.progressFill.style.width = Math.max(0, Math.min(100, (fillWidth / parentWidth) * 100)) + '%';
  }

  function animateProgress(ms) {
    els.progress.hidden = false;
    els.progressFill.style.transition = 'none';
    els.progressFill.style.width = '0%';
    /* Force layout so the transition starts from zero. */
    void els.progressFill.offsetWidth;
    els.progressFill.style.transition = 'width ' + ms + 'ms linear';
    els.progressFill.style.width = '100%';
  }

  function slideDurationMs() {
    return Math.max(2, Number(state.prefs.slideshowSeconds) || 8) * 1000;
  }

  function beginSlideTimer() {
    if (!state.playing || state.videoMode || !state.open) return;
    if (state.timer) clearTimeout(state.timer);
    var ms = typeof state.slideRemaining === 'number' ? state.slideRemaining : slideDurationMs();
    if (ms < 100) ms = 100;
    state.slideStartedAt = Date.now();
    animateProgress(ms);
    state.timer = setTimeout(function () {
      state.timer = null;
      state.slideRemaining = null;
      advance(1);
    }, ms);
  }

  function pauseSlideTimer() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    var remaining = typeof state.slideRemaining === 'number' ? state.slideRemaining : slideDurationMs();
    var elapsed = Date.now() - (state.slideStartedAt || Date.now());
    state.slideRemaining = Math.max(200, remaining - elapsed);
    freezeProgress();
    els.progress.hidden = false;
  }

  function stopSlideshow() {
    state.playing = false;
    state.slideRemaining = null;
    clearProgress();
  }

  function preload(direction) {
    var target = state.assets[state.index + direction];
    if (!target || TV.isVideo(target)) return;
    try {
      var img = new global.Image();
      img.src = state.api.thumbnailUrl(target.id, 'preview');
    } catch (e) {
      /* ignore */
    }
  }

  function renderCurrent() {
    if (!state.open) return;
    var asset = currentAsset();
    if (!asset) {
      close();
      return;
    }

    clearProgress();
    setError('');
    setLoading(true);
    state.videoMode = TV.isVideo(asset);
    var token = ++state.loadToken;
    state.retry = renderCurrent;

    if (state.videoMode) {
      els.image.hidden = true;
      els.image.removeAttribute('src');
      els.video.hidden = false;
      els.progress.hidden = false;
      els.progressFill.style.transition = 'none';
      els.progressFill.style.width = '0%';
      els.video.src = state.api.videoUrl(asset.id);
      els.video.load();
      try {
        var promise = els.video.play();
        if (promise && promise.catch) {
          promise.catch(function () {
            setLoading(false);
          });
        }
      } catch (e) {
        setLoading(false);
      }
    } else {
      els.video.pause();
      els.video.hidden = true;
      els.video.removeAttribute('src');
      try {
        els.video.load();
      } catch (e) {
        /* ignore */
      }
      els.image.hidden = false;
      var previewUrl = state.api.thumbnailUrl(asset.id, 'preview');
      var fullUrl = state.api.thumbnailUrl(asset.id, 'fullsize');
      els.image.onload = function () {
        if (token !== state.loadToken) return;
        setLoading(false);
        if (state.playing) beginSlideTimer();
        /* Upgrade to the original-sized web preview for a sharp fullscreen
         * image; if the server cannot provide it, keep the preview. */
        if (els.image.getAttribute('src') !== fullUrl) {
          var hiRes = new global.Image();
          hiRes.onload = function () {
            if (token === state.loadToken && els.image.getAttribute('src') === previewUrl) {
              els.image.setAttribute('src', fullUrl);
            }
          };
          hiRes.src = fullUrl;
        }
      };
      els.image.onerror = function () {
        if (token !== state.loadToken) return;
        onMediaError('No se pudo cargar esta imagen.');
      };
      els.image.setAttribute('src', previewUrl);
    }

    updateChrome();
    preload(1);
    preload(-1);
    showChrome();
  }

  function onMediaError(message) {
    setLoading(false);
    clearProgress();
    setError(message + ' Pulsa OK para reintentar o → para continuar.');
    if (typeof state.retry === 'function') {
      /* re-render on OK */
    }
  }

  function onVideoProgress() {
    if (!state.videoMode) return;
    var duration = els.video.duration;
    if (!duration || !isFinite(duration)) return;
    els.progress.hidden = false;
    els.progressFill.style.transition = 'none';
    els.progressFill.style.width = Math.max(0, Math.min(100, (els.video.currentTime / duration) * 100)) + '%';
  }

  function onVideoEnded() {
    if (!state.open) return;
    if (state.playing) {
      advance(1);
    } else {
      flashBadge('Fin del vídeo');
      updateChrome();
    }
  }

  function seek(seconds) {
    if (!state.videoMode) return;
    var duration = els.video.duration || 0;
    var target = (els.video.currentTime || 0) + seconds;
    if (target < 0) target = 0;
    if (duration && target > duration) target = duration;
    try {
      els.video.currentTime = target;
      flashBadge((seconds > 0 ? '⏩ ' : '⏪ ') + Math.abs(seconds) + ' s');
    } catch (e) {
      /* ignore */
    }
    showChrome();
  }

  function toggleVideo() {
    if (els.video.paused) {
      var promise = els.video.play();
      if (promise && promise.catch) promise.catch(function () {});
      flashBadge('▶');
    } else {
      els.video.pause();
      flashBadge('❚❚');
    }
    showChrome();
    updateChrome();
  }

  function toggleSlideshow() {
    if (state.videoMode) {
      toggleVideo();
      return;
    }
    if (state.playing) {
      state.playing = false;
      pauseSlideTimer();
      flashBadge('❚❚ Pausa');
    } else {
      state.playing = true;
      state.slideRemaining = null;
      beginSlideTimer();
      flashBadge('▶ Presentación');
    }
    updateChrome();
  }

  function ensureMore(callback) {
    if (typeof state.onNeedMore !== 'function' || state.loadingMore) {
      callback(false);
      return;
    }
    state.loadingMore = true;
    state.onNeedMore()
      .then(function (grew) {
        state.loadingMore = false;
        callback(!!grew);
      })
      .catch(function () {
        state.loadingMore = false;
        callback(false);
      });
  }

  function advance(direction) {
    var target = state.index + direction;
    if (target < 0) {
      target = 0;
    }
    if (target < state.assets.length) {
      state.index = target;
      state.slideRemaining = null;
      renderCurrent();
      return;
    }
    /* End of the loaded list: try to fetch another page. */
    setLoading(true);
    ensureMore(function (grew) {
      if (!state.open) return;
      if (grew && state.index + 1 < state.assets.length) {
        state.index += 1;
        state.slideRemaining = null;
        renderCurrent();
      } else {
        setLoading(false);
        if (state.playing) {
          stopSlideshow();
          flashBadge('Fin de la lista');
          updateChrome();
        } else {
          flashBadge('Fin de la lista');
        }
      }
    });
  }

  function retryCurrent() {
    setError('');
    renderCurrent();
  }

  function open(options) {
    state.open = true;
    state.api = options.api;
    state.assets = options.assets || [];
    state.index = Math.max(0, Math.min(options.index || 0, state.assets.length - 1));
    state.prefs = options.prefs || TV.defaultPrefs();
    state.onClose = options.onClose || null;
    state.onNeedMore = options.onNeedMore || null;
    state.loadingMore = false;
    state.retry = null;
    state.slideRemaining = null;
    state.playing = !!state.prefs.autoSlideshow;

    els.viewer.hidden = false;
    renderCurrent();
    TV.setScreenAwake();
  }

  function close() {
    if (!state.open) return;
    var lastIndex = state.index;
    state.open = false;
    state.playing = false;
    state.loadToken += 1;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    if (state.chromeTimer) clearTimeout(state.chromeTimer);
    if (state.badgeTimer) clearTimeout(state.badgeTimer);
    els.video.pause();
    els.video.removeAttribute('src');
    try {
      els.video.load();
    } catch (e) {
      /* ignore */
    }
    els.image.removeAttribute('src');
    els.badge.hidden = true;
    els.error.hidden = true;
    els.spinner.hidden = true;
    els.viewer.hidden = true;
    clearProgress();
    var callback = state.onClose;
    state.onClose = null;
    state.api = null;
    if (typeof callback === 'function') callback(lastIndex);
  }

  function handleKey(code) {
    if (!state.open) return false;
    if (code === 10009 || code === 461 || code === 27) {
      close();
      return true;
    }
    if (code === 37) {
      if (state.videoMode) seek(-10);
      else advance(-1);
      return true;
    }
    if (code === 39) {
      if (state.videoMode) seek(10);
      else advance(1);
      return true;
    }
    if (code === 38) {
      if (state.videoMode) seek(60);
      else showChrome();
      return true;
    }
    if (code === 40) {
      if (state.videoMode) seek(-60);
      else showChrome();
      return true;
    }
    /* Page down/up and channel up/down skip to the next/previous asset. */
    if (code === 34 || code === 427) {
      advance(1);
      return true;
    }
    if (code === 33 || code === 428) {
      advance(-1);
      return true;
    }
    if (code === 417 || code === 412) {
      if (state.videoMode) seek(code === 417 ? 10 : -10);
      else showChrome();
      return true;
    }
    if (code === 13) {
      if (!els.error.hidden) {
        retryCurrent();
        return true;
      }
      if (state.videoMode) toggleVideo();
      else toggleSlideshow();
      return true;
    }
    if (code === 415 || code === 179 || code === 10252) {
      if (state.videoMode) toggleVideo();
      else toggleSlideshow();
      return true;
    }
    if (code === 19) {
      if (state.videoMode) {
        els.video.pause();
        updateChrome();
      } else if (state.playing) {
        toggleSlideshow();
      }
      return true;
    }
    if (code === 413) {
      if (state.videoMode) {
        els.video.pause();
        els.video.currentTime = 0;
      } else {
        stopSlideshow();
      }
      updateChrome();
      return true;
    }
    if (code === 457) {
      showChrome();
      return true;
    }
    return false;
  }

  TV.Viewer = {
    init: init,
    open: open,
    close: close,
    handleKey: handleKey,
    isOpen: function () {
      return state.open;
    },
    currentIndex: function () {
      return state.index;
    }
  };
})(window);

/*
 * Minimal Immich REST client built on XMLHttpRequest so it works on older
 * Chromium builds and gives us deterministic timeouts on Tizen.
 */
(function (global) {
  'use strict';

  var TV = global.ImmichTV;

  function ApiError(message, status, code, details) {
    this.name = 'ApiError';
    this.message = message || 'Error de red';
    this.status = status || 0;
    this.code = code || '';
    this.details = details || null;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, ApiError);
    }
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  TV.ApiError = ApiError;

  function extractMessage(xhr) {
    var text = xhr.responseText;
    if (!text) return '';
    try {
      var body = JSON.parse(text);
      if (body) {
        if (Array.isArray(body.message)) return body.message.join('. ');
        if (body.message) return String(body.message);
        if (body.error) return String(body.error);
      }
    } catch (e) {
      return text.slice(0, 240);
    }
    return '';
  }

  function statusCodeFor(xhr) {
    if (xhr.status === 0) return 'network';
    if (xhr.status === 401) return 'unauthorized';
    if (xhr.status === 403) return 'forbidden';
    if (xhr.status === 404) return 'not-found';
    if (xhr.status >= 500) return 'server';
    return 'http';
  }

  function ImmichApi(baseUrl, auth) {
    this.baseUrl = TV.normalizeServerUrl(baseUrl);
    this.auth = auth || {};
  }

  ImmichApi.prototype.isApiKey = function () {
    return this.auth.tokenType === 'apikey';
  };

  ImmichApi.prototype.authHeaders = function () {
    var headers = {};
    if (!this.auth.token) return headers;
    if (this.isApiKey()) {
      headers['x-api-key'] = this.auth.token;
    } else {
      headers.Authorization = 'Bearer ' + this.auth.token;
    }
    return headers;
  };

  /** Query-string credentials let <img>/<video> load media without headers. */
  ImmichApi.prototype.mediaQuery = function () {
    if (!this.auth.token) return '';
    var name = this.isApiKey() ? 'apiKey' : 'sessionKey';
    return name + '=' + encodeURIComponent(this.auth.token);
  };

  ImmichApi.prototype.withMediaAuth = function (url) {
    var query = this.mediaQuery();
    if (!query) return url;
    return url + (url.indexOf('?') === -1 ? '?' : '&') + query;
  };

  ImmichApi.prototype.request = function (method, path, body, options) {
    var self = this;
    options = options || {};
    var url = this.baseUrl + path;

    return new Promise(function (resolve, reject) {
      var xhr = new global.XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = options.timeout || 25000;

      var headers = self.authHeaders();
      var name;
      for (name in headers) {
        if (Object.prototype.hasOwnProperty.call(headers, name)) {
          try {
            xhr.setRequestHeader(name, headers[name]);
          } catch (e) {
            /* ignore forbidden header */
          }
        }
      }
      if (body !== null && typeof body !== 'undefined') {
        try {
          xhr.setRequestHeader('Content-Type', 'application/json');
        } catch (e) {
          /* ignore */
        }
      }
      if (options.headers) {
        for (name in options.headers) {
          if (Object.prototype.hasOwnProperty.call(options.headers, name)) {
            try {
              xhr.setRequestHeader(name, options.headers[name]);
            } catch (e) {
              /* ignore */
            }
          }
        }
      }

      xhr.onload = function () {
        var payload = null;
        if (xhr.responseText) {
          try {
            payload = JSON.parse(xhr.responseText);
          } catch (e) {
            payload = xhr.responseText;
          }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(payload);
          return;
        }
        var message = extractMessage(xhr);
        if (!message) {
          if (xhr.status === 0) {
            message = 'No se pudo conectar con el servidor.';
          } else {
            message = 'El servidor respondió con el código ' + xhr.status + '.';
          }
        }
        reject(new ApiError(message, xhr.status, statusCodeFor(xhr), payload));
      };

      xhr.onerror = function () {
        reject(
          new ApiError(
            'No se pudo conectar con el servidor. Comprueba la dirección, la red del televisor y las cabeceras CORS de Immich.',
            0,
            'network'
          )
        );
      };

      xhr.ontimeout = function () {
        reject(new ApiError('El servidor tardó demasiado en responder.', 0, 'timeout'));
      };

      try {
        xhr.send(body === null || typeof body === 'undefined' ? null : JSON.stringify(body));
      } catch (e) {
        reject(new ApiError('No se pudo enviar la petición: ' + e.message, 0, 'network'));
      }
    });
  };

  ImmichApi.prototype.get = function (path, options) {
    return this.request('GET', path, null, options);
  };

  ImmichApi.prototype.post = function (path, body, options) {
    return this.request('POST', path, body || {}, options);
  };

  /* ------------------------------------------------------------------ */
  /* Authentication and server information                              */
  /* ------------------------------------------------------------------ */

  ImmichApi.prototype.login = function (email, password) {
    return this.post('/api/auth/login', { email: email, password: password }, { timeout: 25000 });
  };

  ImmichApi.prototype.me = function () {
    return this.get('/api/users/me', { timeout: 15000 });
  };

  ImmichApi.prototype.ping = function () {
    return this.get('/api/server/ping', { timeout: 12000 });
  };

  ImmichApi.prototype.serverVersion = function () {
    return this.get('/api/server/version', { timeout: 12000 }).then(function (result) {
      if (!result) return '';
      if (typeof result === 'string') return result;
      if (typeof result.major === 'number') {
        return result.major + '.' + result.minor + '.' + result.patch;
      }
      if (result.version) return String(result.version);
      return '';
    });
  };

  /* ------------------------------------------------------------------ */
  /* Library data                                                        */
  /* ------------------------------------------------------------------ */

  ImmichApi.prototype.albums = function () {
    return this.get('/api/albums').then(function (result) {
      return Array.isArray(result) ? result : [];
    });
  };

  ImmichApi.prototype.album = function (albumId) {
    return this.get('/api/albums/' + encodeURIComponent(albumId));
  };

  /**
   * GET /api/search/metadata is the most portable listing endpoint:
   * available from early v1 releases through v4 (flat page/size/order fields
   * are deprecated but still accepted). Returns {items, count}.
   */
  ImmichApi.prototype.search = function (body, options) {
    return this.post('/api/search/metadata', body, options).then(function (result) {
      if (!result) return { items: [], count: 0, raw: result };
      var assets = result.assets || result;
      if (Array.isArray(assets)) {
        return { items: assets, count: assets.length, raw: result };
      }
      var items = assets.items || assets.data || [];
      return {
        items: Array.isArray(items) ? items : [],
        count: typeof assets.count === 'number' ? assets.count : items.length,
        nextPage: assets.nextPage,
        nextCursor: assets.nextCursor,
        raw: result
      };
    });
  };

  ImmichApi.prototype.timelinePage = function (page, size) {
    return this.search({ page: page, size: size, order: 'desc' }, { timeout: 30000 });
  };

  ImmichApi.prototype.favoritesPage = function (page, size) {
    return this.search(
      { page: page, size: size, order: 'desc', isFavorite: true },
      { timeout: 30000 }
    );
  };

  ImmichApi.prototype.videosPage = function (page, size) {
    return this.search(
      { page: page, size: size, order: 'desc', type: 'VIDEO' },
      { timeout: 30000 }
    );
  };

  ImmichApi.prototype.people = function () {
    var self = this;
    return this.get('/api/people', { timeout: 30000 })
      .catch(function (error) {
        if (error && (error.status === 404 || error.status === 400)) {
          return self.get('/api/person', { timeout: 30000 });
        }
        throw error;
      })
      .then(function (result) {
        var list = Array.isArray(result)
          ? result
          : (result && (result.people || result.items)) || [];
        return Array.isArray(list) ? list : [];
      });
  };

  ImmichApi.prototype.personAssetsPage = function (personId, page, size) {
    var self = this;
    return this.search(
      { page: page, size: size, order: 'desc', personIds: [personId] },
      { timeout: 30000 }
    ).catch(function (error) {
      if (error && (error.status === 400 || error.status === 422)) {
        return self.search(
          { page: page, size: size, order: 'desc', personId: personId },
          { timeout: 30000 }
        );
      }
      throw error;
    });
  };

  /** Map markers, grouped by city/country to build the "Lugares" section. */
  ImmichApi.prototype.mapAssets = function () {
    var self = this;
    return this.get('/api/map/assets?bbox=-90,-180,90,180', { timeout: 30000 })
      .catch(function (error) {
        if (error && (error.status === 400 || error.status === 404)) {
          return self.get('/api/map/assets', { timeout: 30000 });
        }
        throw error;
      })
      .then(function (result) {
        var list = Array.isArray(result)
          ? result
          : result && result.type === 'FeatureCollection' && Array.isArray(result.features)
          ? result.features.map(function (feature) {
              return feature.properties || {};
            })
          : (result && (result.assets || result.items)) || [];
        return Array.isArray(list) ? list : [];
      });
  };

  ImmichApi.prototype.memories = function () {
    return this.get('/api/memories', { timeout: 30000 }).then(function (result) {
      var list = Array.isArray(result)
        ? result
        : (result && (result.items || result.memories)) || [];
      return Array.isArray(list) ? list : [];
    });
  };

  ImmichApi.prototype.memory = function (id) {
    return this.get('/api/memories/' + encodeURIComponent(id), { timeout: 30000 });
  };

  ImmichApi.prototype.queryAssetsPage = function (query, page, size) {
    return this.search(
      { page: page, size: size, order: 'desc', query: query },
      { timeout: 30000 }
    );
  };

  ImmichApi.prototype.placeAssetsPage = function (place, page, size) {
    var body = { page: page, size: size, order: 'desc' };
    if (place.city) body.city = place.city;
    if (place.country) body.country = place.country;
    return this.search(body, { timeout: 30000 });
  };

  ImmichApi.prototype.albumSearchPage = function (albumId, page, size, usePlural) {
    var body = { page: page, size: size, order: 'desc' };
    if (usePlural) {
      body.albumIds = [albumId];
    } else {
      body.albumId = albumId;
    }
    return this.search(body, { timeout: 30000 });
  };

  /* ------------------------------------------------------------------ */
  /* Media URLs (token in the query string so the TV can load them)     */
  /* ------------------------------------------------------------------ */

  ImmichApi.prototype.thumbnailUrl = function (assetId, size) {
    var url =
      this.baseUrl +
      '/api/assets/' +
      encodeURIComponent(assetId) +
      '/thumbnail?size=' +
      encodeURIComponent(size || 'thumbnail');
    return this.withMediaAuth(url);
  };

  ImmichApi.prototype.originalUrl = function (assetId) {
    return this.withMediaAuth(this.baseUrl + '/api/assets/' + encodeURIComponent(assetId) + '/original');
  };

  ImmichApi.prototype.videoUrl = function (assetId) {
    return this.withMediaAuth(
      this.baseUrl + '/api/assets/' + encodeURIComponent(assetId) + '/video/playback'
    );
  };

  ImmichApi.prototype.personThumbnailUrl = function (personId) {
    return this.withMediaAuth(
      this.baseUrl + '/api/people/' + encodeURIComponent(personId) + '/thumbnail?size=thumbnail'
    );
  };

  TV.ImmichApi = ImmichApi;

  TV.createApi = function (connection) {
    return new ImmichApi(connection.serverUrl, {
      token: connection.token,
      tokenType: connection.tokenType
    });
  };
})(window);

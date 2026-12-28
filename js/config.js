/*
 * Immich TV - configuration, storage helpers and formatting utilities.
 * Plain ES5/ES2015 syntax on purpose: Tizen 5.0 runs Chromium 63.
 */
(function (global) {
  'use strict';

  var TV = (global.ImmichTV = global.ImmichTV || {});

  TV.CONNECTION_KEY = 'immichtv.connection.v1';
  TV.PREFS_KEY = 'immichtv.preferences.v1';
  TV.APP_NAME = 'Immich TV';
  TV.APP_VERSION = '1.2.0';

  TV.defaultConnection = function () {
    return {
      serverUrl: '',
      mode: 'account',
      token: '',
      tokenType: '',
      email: '',
      name: '',
      userId: '',
      version: ''
    };
  };

  TV.defaultPrefs = function () {
    return {
      slideshowSeconds: 8,
      autoSlideshow: false,
      keyboardMode: 'native',
      stillOnOpenMigration: true
    };
  };

  TV.readJSON = function (key) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  };

  TV.writeJSON = function (key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  };

  TV.removeKey = function (key) {
    try {
      global.localStorage.removeItem(key);
    } catch (e) {
      /* ignore */
    }
  };

  TV.loadConnection = function () {
    var saved = TV.readJSON(TV.CONNECTION_KEY) || {};
    var base = TV.defaultConnection();
    var key;
    for (key in base) {
      if (Object.prototype.hasOwnProperty.call(base, key) && typeof saved[key] !== 'undefined') {
        base[key] = saved[key];
      }
    }
    base.serverUrl = TV.normalizeServerUrl(base.serverUrl);
    return base;
  };

  TV.saveConnection = function (connection) {
    TV.writeJSON(TV.CONNECTION_KEY, connection);
  };

  TV.clearConnection = function () {
    TV.removeKey(TV.CONNECTION_KEY);
  };

  TV.loadPrefs = function () {
    var saved = TV.readJSON(TV.PREFS_KEY) || {};
    var base = TV.defaultPrefs();
    var key;
    for (key in base) {
      if (Object.prototype.hasOwnProperty.call(base, key) && typeof saved[key] !== 'undefined') {
        base[key] = saved[key];
      }
    }
    if (typeof base.slideshowSeconds !== 'number' || base.slideshowSeconds < 2) {
      base.slideshowSeconds = TV.defaultPrefs().slideshowSeconds;
    }
    if (base.keyboardMode !== 'native' && base.keyboardMode !== 'integrated') {
      base.keyboardMode = TV.defaultPrefs().keyboardMode;
    }
    /* One-time migration from 1.0.x: opening a photo no longer starts the
     * slideshow automatically, matching Immich's web viewer. */
    if (!saved.stillOnOpenMigration) {
      base.autoSlideshow = false;
      base.stillOnOpenMigration = true;
      TV.writeJSON(TV.PREFS_KEY, base);
    }
    return base;
  };

  TV.savePrefs = function (prefs) {
    TV.writeJSON(TV.PREFS_KEY, prefs);
  };

  /**
   * Accepts "immich.local:2283", "https://photos.example.com/", or a URL that
   * ends in /api and turns it into a clean base URL without a trailing slash.
   */
  TV.normalizeServerUrl = function (raw) {
    var url = String(raw || '').trim();
    if (!url) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
      url = 'http://' + url;
    }
    url = url.replace(/\/+$/, '');
    url = url.replace(/\/api$/i, '');
    return url;
  };

  TV.isHttpUrl = function (raw) {
    return /^https?:\/\/[^\s/]+/i.test(TV.normalizeServerUrl(raw));
  };

  TV.isVideo = function (asset) {
    if (!asset) return false;
    return asset.type === 'VIDEO' || asset.isVideo === true;
  };

  TV.assetDate = function (asset) {
    if (!asset) return '';
    return asset.localDateTime || asset.fileCreatedAt || (asset.exifInfo && asset.exifInfo.dateTimeOriginal) || '';
  };

  TV.assetDuration = function (asset) {
    if (!asset) return '';
    if (asset.duration) return asset.duration;
    if (asset.exifInfo && asset.exifInfo.duration) return asset.exifInfo.duration;
    return '';
  };

  TV.months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  TV.weekdays = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

  /**
   * Immich's localDateTime carries the local wall clock with a trailing "Z"
   * (for example "2026-12-18T22:29:51.000Z"). Parsing the fields directly
   * avoids shifting the day when the TV is set to a different timezone.
   */
  TV.localDateParts = function (value) {
    if (!value) return null;
    var text = String(value);
    var match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(text);
    if (!match) {
      var date = value instanceof Date ? value : new Date(text);
      if (isNaN(date.getTime())) return null;
      return {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
        hour: date.getHours(),
        minute: date.getMinutes(),
        weekday: date.getDay(),
        dateKey:
          date.getFullYear() +
          '-' +
          (date.getMonth() + 1 < 10 ? '0' : '') +
          (date.getMonth() + 1) +
          '-' +
          (date.getDate() < 10 ? '0' : '') +
          date.getDate()
      };
    }
    var year = parseInt(match[1], 10);
    var month = parseInt(match[2], 10);
    var day = parseInt(match[3], 10);
    var hour = match[4] ? parseInt(match[4], 10) : 0;
    var minute = match[5] ? parseInt(match[5], 10) : 0;
    var weekday = new Date(year, month - 1, day).getDay();
    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: minute,
      weekday: weekday,
      dateKey: match[1] + '-' + match[2] + '-' + match[3],
      monthKey: match[1] + '-' + match[2]
    };
  };

  TV.formatDate = function (value) {
    var parts = TV.localDateParts(value);
    if (!parts) return '';
    return parts.day + ' ' + TV.months[parts.month - 1] + ' ' + parts.year;
  };

  TV.formatDayLabel = function (value) {
    var parts = TV.localDateParts(value);
    if (!parts) return '';
    var name = TV.weekdays[parts.weekday];
    return name.charAt(0).toUpperCase() + name.slice(1) + ', ' + parts.day + ' ' + TV.months[parts.month - 1];
  };

  TV.formatMonthLabel = function (monthKey) {
    var parts = String(monthKey || '').split('-');
    if (parts.length < 2) return '';
    var month = parseInt(parts[1], 10);
    if (!month || month < 1 || month > 12) return '';
    return TV.months[month - 1] + ' ' + parts[0];
  };

  TV.formatDateTime = function (value) {
    var parts = TV.localDateParts(value);
    if (!parts) return TV.formatDate(value);
    return (
      TV.formatDate(value) +
      ' · ' +
      (parts.hour < 10 ? '0' : '') +
      parts.hour +
      ':' +
      (parts.minute < 10 ? '0' : '') +
      parts.minute
    );
  };

  /** Aspect ratio (width / height) used by Immich's justified timeline. */
  TV.assetRatio = function (asset) {
    if (!asset) return 1;
    var ratio = Number(asset.ratio);
    if (ratio && isFinite(ratio) && ratio > 0) return Math.max(0.4, Math.min(3, ratio));
    var width = Number(asset.width);
    var height = Number(asset.height);
    if (width > 0 && height > 0) return Math.max(0.4, Math.min(3, width / height));
    return 1;
  };

  TV.formatDuration = function (value) {
    if (value === null || typeof value === 'undefined' || value === '') return '';
    var total = 0;
    var parts;
    if (typeof value === 'number') {
      total = value > 1000 ? value / 1000 : value;
    } else {
      var text = String(value).trim();
      if (/^\d+(\.\d+)?$/.test(text)) {
        var number = parseFloat(text);
        total = number > 1000 ? number / 1000 : number;
      } else {
        text = text.split('.')[0];
        parts = text.split(':');
        if (parts.length === 3) {
          total = parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseInt(parts[2], 10);
        } else if (parts.length === 2) {
          total = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
        } else {
          total = parseInt(text, 10) || 0;
        }
      }
    }
    total = Math.max(0, Math.round(total));
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var seconds = total % 60;
    if (hours > 0) {
      return hours + ':' + (minutes < 10 ? '0' : '') + minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
    }
    return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
  };

  TV.formatNumber = function (value) {
    var number = Number(value);
    if (!isFinite(number)) return '0';
    return String(number).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };

  TV.escapeHtml = function (value) {
    return String(value === null || typeof value === 'undefined' ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  TV.parseVersion = function (value) {
    var match = String(value || '').match(/(\d+)\.(\d+)\.(\d+)/);
    if (!match) return null;
    return [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10)];
  };

  TV.compareVersion = function (a, b) {
    var left = TV.parseVersion(a);
    var right = TV.parseVersion(b);
    if (!left || !right) return 0;
    for (var i = 0; i < 3; i++) {
      if (left[i] !== right[i]) return left[i] - right[i];
    }
    return 0;
  };

  TV.isTizen = function () {
    return typeof global.tizen !== 'undefined';
  };

  TV.hasTizenObject = function (name) {
    return TV.isTizen() && global.tizen[name];
  };

  TV.exitApp = function () {
    try {
      if (TV.isTizen() && global.tizen.application) {
        global.tizen.application.getCurrentApplication().exit();
        return true;
      }
    } catch (e) {
      /* ignore */
    }
    return false;
  };

  TV.setScreenAwake = function () {
    try {
      if (TV.isTizen() && global.tizen.power) {
        global.tizen.power.request('SCREEN', 'SCREEN_NORMAL');
      }
    } catch (e) {
      /* privilege may be missing; not fatal */
    }
  };
})(window);

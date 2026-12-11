/**
 * PolarisView Shared Performance & Scheduling Utilities.
 * Zero-dependency helpers for RAF coalescing, trailing debounce,
 * single-entry memoization, and visibility-aware rendering.
 */
(function (global) {
  'use strict';

  function rafThrottle(fn) {
    let rafId = null;
    let lastArgs = null;
    let lastThis = null;
    const hasRaf = typeof global.requestAnimationFrame === 'function';

    function invoke() {
      rafId = null;
      const args = lastArgs;
      const ctx = lastThis;
      lastArgs = null;
      lastThis = null;
      fn.apply(ctx, args || []);
    }

    function throttled(...args) {
      lastArgs = args;
      lastThis = this;
      if (!hasRaf) {
        invoke();
        return;
      }
      if (rafId === null) {
        rafId = global.requestAnimationFrame(invoke);
      }
    }

    throttled.cancel = function () {
      if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(rafId);
      }
      rafId = null;
      lastArgs = null;
      lastThis = null;
    };

    throttled.flush = function () {
      if (rafId !== null) {
        throttled.cancel();
        fn.apply(lastThis, lastArgs || []);
      }
    };

    return throttled;
  }

  function debounce(fn, waitMs = 120) {
    let timerId = null;
    let lastArgs = null;
    let lastThis = null;

    function debounced(...args) {
      lastArgs = args;
      lastThis = this;
      if (timerId !== null) global.clearTimeout(timerId);
      timerId = global.setTimeout(() => {
        timerId = null;
        const a = lastArgs;
        const ctx = lastThis;
        lastArgs = null;
        lastThis = null;
        fn.apply(ctx, a || []);
      }, waitMs);
    }

    debounced.cancel = function () {
      if (timerId !== null) global.clearTimeout(timerId);
      timerId = null;
      lastArgs = null;
      lastThis = null;
    };

    debounced.flush = function () {
      if (timerId !== null) {
        global.clearTimeout(timerId);
        timerId = null;
        const a = lastArgs;
        const ctx = lastThis;
        lastArgs = null;
        lastThis = null;
        fn.apply(ctx, a || []);
      }
    };

    return debounced;
  }

  function memoizeLast(fn, keyFn) {
    let hasValue = false;
    let lastKey = null;
    let lastResult = null;

    function memoized(...args) {
      const key = keyFn ? keyFn(...args) : args[0];
      if (hasValue && key === lastKey) return lastResult;
      lastKey = key;
      lastResult = fn.apply(this, args);
      hasValue = true;
      return lastResult;
    }

    memoized.clear = function () {
      hasValue = false;
      lastKey = null;
      lastResult = null;
    };

    return memoized;
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.style && el.style.display === 'none') return false;
    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    return true;
  }

  global.PerfUtils = {
    rafThrottle,
    debounce,
    memoizeLast,
    isElementVisible
  };
})(typeof window !== 'undefined' ? window : globalThis);

(function () {
  "use strict";
  if (typeof globalThis === "undefined") {
    if (typeof window !== "undefined") window.globalThis = window;
    else if (typeof self !== "undefined") self.globalThis = self;
  }
  if (typeof window !== "undefined") {
    try {
      if (!window.crypto) window.crypto = {};
      if (!window.crypto.getRandomValues) {
        window.crypto.getRandomValues = function (arr) {
          for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
          return arr;
        };
      }
    } catch (error) {}
    if (!window.AbortController) {
      window.AbortController = function () {
        var signal = this.signal = {
          aborted: false,
          listeners: [],
          addEventListener: function (name, fn) {
            if (name === "abort") this.listeners.push(fn);
          },
          removeEventListener: function (name, fn) {
            this.listeners = this.listeners.filter(function (item) { return item !== fn; });
          }
        };
        this.abort = function () {
          signal.aborted = true;
          signal.listeners.forEach(function (fn) { fn(); });
        };
      };
    }
    if (!window.ResizeObserver) {
      window.ResizeObserver = function (fn) {
        this.observe = function (element) {
          try {
            fn([{ target: element, contentRect: element.getBoundingClientRect() }]);
          } catch (error) {}
        };
        this.disconnect = function () {};
        this.unobserve = function () {};
      };
    }
    if (typeof window.CustomEvent !== "function") {
      window.CustomEvent = function (name, params) {
        params = params || { bubbles: false, cancelable: false, detail: null };
        var event = document.createEvent("CustomEvent");
        event.initCustomEvent(name, params.bubbles, params.cancelable, params.detail);
        return event;
      };
    }
    if (window.HTMLMediaElement) {
      try {
        var originalPlay = window.HTMLMediaElement.prototype.play;
        window.HTMLMediaElement.prototype.play = function () {
          try {
            var result = originalPlay.apply(this, arguments);
            if (result && typeof result.then === "function") return result;
            return Promise.resolve();
          } catch (error) {
            return Promise.resolve();
          }
        };
      } catch (error) {}
    }
  }
  if (typeof Object.assign !== "function") {
    Object.assign = function (target) {
      if (target == null) throw new TypeError("Target is null");
      var result = Object(target);
      for (var i = 1; i < arguments.length; i++) {
        var source = arguments[i];
        if (source == null) continue;
        for (var key in Object(source)) {
          if (Object.prototype.hasOwnProperty.call(source, key)) result[key] = source[key];
        }
      }
      return result;
    };
  }
  if (!Array.from) Array.from = function (value) { return Array.prototype.slice.call(value); };
  if (!Object.values) Object.values = function (value) { return Object.keys(value).map(function (key) { return value[key]; }); };
  if (typeof ArrayBuffer !== "undefined" && !ArrayBuffer.isView) {
    ArrayBuffer.isView = function (value) { return !!(value && value.buffer instanceof ArrayBuffer); };
  }
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (length, filler) {
      var text = String(this);
      filler = String(filler || " ");
      while (text.length < length) text = filler + text;
      return text.slice(-length);
    };
  }
  if (!String.prototype.padEnd) {
    String.prototype.padEnd = function (length, filler) {
      var text = String(this);
      filler = String(filler || " ");
      while (text.length < length) text += filler;
      return text.slice(0, length);
    };
  }
  if (!String.prototype.includes) String.prototype.includes = function (value) { return this.indexOf(value) >= 0; };
  if (!String.prototype.startsWith) String.prototype.startsWith = function (value) { return this.slice(0, value.length) === value; };
  if (!String.prototype.endsWith) String.prototype.endsWith = function (value) { return this.slice(-value.length) === value; };
  if (!Array.prototype.includes) Array.prototype.includes = function (value) { return this.indexOf(value) >= 0; };
  if (!Array.prototype.find) {
    Array.prototype.find = function (fn, thisArg) {
      for (var i = 0; i < this.length; i++) {
        if (fn.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }
  if (!Array.prototype.findIndex) {
    Array.prototype.findIndex = function (fn, thisArg) {
      for (var i = 0; i < this.length; i++) {
        if (fn.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    };
  }
  if (!Number.isSafeInteger) {
    Number.isSafeInteger = function (value) {
      return typeof value === "number" && isFinite(value) && Math.floor(value) === value && Math.abs(value) <= 9007199254740991;
    };
  }
  if (typeof Element !== "undefined") {
    if (!Element.prototype.matches) {
      Element.prototype.matches = Element.prototype.webkitMatchesSelector || Element.prototype.mozMatchesSelector || Element.prototype.msMatchesSelector || Element.prototype.oMatchesSelector || function (selector) {
        var nodes = (this.document || this.ownerDocument).querySelectorAll(selector);
        var index = nodes.length;
        while (--index >= 0 && nodes.item(index) !== this) {}
        return index > -1;
      };
    }
    if (!Element.prototype.closest) {
      Element.prototype.closest = function (selector) {
        var node = this;
        do {
          if (node.matches && node.matches(selector)) return node;
          node = node.parentElement || node.parentNode;
        } while (node !== null && node.nodeType === 1);
        return null;
      };
    }
    if (!Element.prototype.replaceChildren) {
      Element.prototype.replaceChildren = function () {
        while (this.firstChild) this.removeChild(this.firstChild);
        for (var i = 0; i < arguments.length; i++) {
          this.appendChild(typeof arguments[i] === "string" ? document.createTextNode(arguments[i]) : arguments[i]);
        }
      };
    }
    if (!Element.prototype.append) {
      Element.prototype.append = function () {
        for (var i = 0; i < arguments.length; i++) {
          this.appendChild(typeof arguments[i] === "string" ? document.createTextNode(arguments[i]) : arguments[i]);
        }
      };
    }
    if (!Element.prototype.before) {
      Element.prototype.before = function () {
        for (var i = 0; i < arguments.length; i++) {
          this.parentNode.insertBefore(typeof arguments[i] === "string" ? document.createTextNode(arguments[i]) : arguments[i], this);
        }
      };
    }
  }
  if (typeof DocumentFragment !== "undefined") {
    if (!DocumentFragment.prototype.replaceChildren) {
      DocumentFragment.prototype.replaceChildren = function () {
        while (this.firstChild) this.removeChild(this.firstChild);
        for (var i = 0; i < arguments.length; i++) {
          this.appendChild(typeof arguments[i] === "string" ? document.createTextNode(arguments[i]) : arguments[i]);
        }
      };
    }
    if (!DocumentFragment.prototype.append) {
      DocumentFragment.prototype.append = function () {
        for (var i = 0; i < arguments.length; i++) {
          this.appendChild(typeof arguments[i] === "string" ? document.createTextNode(arguments[i]) : arguments[i]);
        }
      };
    }
  }
})();

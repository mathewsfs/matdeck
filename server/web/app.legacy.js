/* GERADO por scripts/legacy-build/build.js a partir de app.js — não edite à mão.
 * ES5 para Safari 9 / iOS 9 (iPad 2). Regenerar: cd scripts/legacy-build && npm run build */
/*
 * Prelúdio ES5 do app.legacy.js: polyfills mínimos para o Safari 9 (iPad 2, iOS 9.3) e um shim
 * que traduz eventos de toque em Pointer Events, que o deck usa em todas as teclas e no deslize.
 * Só entra no bundle legado; o app.js moderno nunca passa por aqui.
 */
(function () {
    'use strict';

    // fetch (Safari 10.1+): o deck só usa res.ok, res.status e res.text()
    if (typeof window.fetch !== 'function') {
        window.fetch = function (url, opts) {
            opts = opts || {};
            return new Promise(function (resolve, reject) {
                var xhr = new XMLHttpRequest();
                var settled = false;
                var fail = function (msg) { if (!settled) { settled = true; reject(new TypeError(msg)); } };
                xhr.open(opts.method || 'GET', url, true);
                var headers = opts.headers || {};
                Object.keys(headers).forEach(function (k) { xhr.setRequestHeader(k, headers[k]); });
                xhr.onload = function () {
                    var body = xhr.responseText || '';
                    settled = true;
                    resolve({
                        ok: xhr.status >= 200 && xhr.status < 300,
                        status: xhr.status,
                        text: function () { return Promise.resolve(body); },
                        json: function () { try { return Promise.resolve(JSON.parse(body)); } catch (e) { return Promise.reject(e); } }
                    });
                };
                xhr.onerror = function () { fail('Falha de rede'); };
                xhr.ontimeout = function () { fail('Tempo esgotado'); };
                // window.stop() e navegações interrompem o pedido: uns navegadores avisam com abort, outros só com
                // loadend (o Firefox, medido). Sem isto a promessa ficaria pendente para sempre e a sessão do deck
                // travaria junto
                xhr.onabort = function () { fail('Pedido cancelado'); };
                xhr.onloadend = function () { fail('Pedido interrompido'); };
                xhr.send(opts.body === undefined ? null : opts.body);
            });
        };
    }

    // NodeList.forEach (Safari 10+)
    if (window.NodeList && !NodeList.prototype.forEach) NodeList.prototype.forEach = Array.prototype.forEach;

    // NodeList/HTMLCollection/DOMTokenList iteráveis (Safari 10+): o deck faz for...of e [...lista] sobre
    // querySelectorAll; sem isto o helper do Babel lança "Invalid attempt to iterate non-iterable instance"
    if (typeof Symbol === 'function' && Symbol.iterator && Array.prototype[Symbol.iterator]) {
        [window.NodeList, window.HTMLCollection, window.DOMTokenList].forEach(function (C) {
            if (C && C.prototype && !C.prototype[Symbol.iterator]) C.prototype[Symbol.iterator] = Array.prototype[Symbol.iterator];
        });
    }

    // Element.matches / closest
    var ep = window.Element && Element.prototype;
    if (ep) {
        if (!ep.matches) ep.matches = ep.webkitMatchesSelector || ep.msMatchesSelector;
        if (!ep.closest) {
            ep.closest = function (sel) {
                var el = this;
                while (el && el.nodeType === 1) {
                    if (el.matches(sel)) return el;
                    el = el.parentElement;
                }
                return null;
            };
        }
        if (!ep.remove) ep.remove = function () { if (this.parentNode) this.parentNode.removeChild(this); };
    }

    // Pointer Events (Safari 13+) a partir de toques. O alvo do pointerdown fica "capturado" para o
    // identificador do toque, como o navegador faz com toques reais; preventDefault no evento
    // sintético é repassado ao evento de toque (bloqueia rolagem e o click emulado).
    if (!window.PointerEvent && 'ontouchstart' in window) {
        // Captura e não passivo: o Chrome trata touchstart/touchmove no document como passivos e ignoraria
        // o preventDefault; em navegadores sem o objeto de opções ele vira `true` (captura), que é o que importa
        var LISTEN = { capture: true, passive: false };
        var captured = {};
        var primaryId = null;

        // Expressões, não declarações: o Safari 9 rejeita declaração de função dentro de bloco em strict mode
        var fire = function (type, touch, source, el, pressed) {
            if (!el) return;
            var ev = document.createEvent('Event');
            ev.initEvent(type, true, type !== 'pointercancel');
            ev.pointerId = touch.identifier + 2; // 1 é o mouse
            ev.pointerType = 'touch';
            ev.isPrimary = touch.identifier === primaryId;
            ev.clientX = touch.clientX;
            ev.clientY = touch.clientY;
            ev.pageX = touch.pageX;
            ev.pageY = touch.pageY;
            ev.screenX = touch.screenX;
            ev.screenY = touch.screenY;
            ev.button = type === 'pointermove' ? -1 : 0;
            ev.buttons = pressed ? 1 : 0;
            ev.pressure = pressed ? 0.5 : 0;
            ev.width = 1;
            ev.height = 1;
            el.dispatchEvent(ev);
            // Só o pointermove cancelado bloqueia o toque (rolagem durante o arraste do fader). Cancelar o
            // touchstart suprimiria o click que os botões esperam; nos Pointer Events reais isso não acontece.
            if (type === 'pointermove' && ev.defaultPrevented && source.cancelable) source.preventDefault();
        };

        var each = function (e, fn) {
            var list = e.changedTouches;
            for (var i = 0; i < list.length; i++) fn(list[i]);
        };

        document.addEventListener('touchstart', function (e) {
            each(e, function (t) {
                if (primaryId === null) primaryId = t.identifier;
                var el = t.target && t.target.nodeType === 1 ? t.target : (t.target && t.target.parentElement);
                captured[t.identifier] = el;
                fire('pointerdown', t, e, el, true);
            });
        }, LISTEN);

        document.addEventListener('touchmove', function (e) {
            each(e, function (t) { fire('pointermove', t, e, captured[t.identifier] || t.target, true); });
        }, LISTEN);

        var release = function (type) {
            return function (e) {
                each(e, function (t) {
                    fire(type, t, e, captured[t.identifier] || t.target, false);
                    delete captured[t.identifier];
                    if (t.identifier === primaryId) primaryId = null;
                });
            };
        };
        document.addEventListener('touchend', release('pointerup'), LISTEN);
        document.addEventListener('touchcancel', release('pointercancel'), LISTEN);
    }
})();

/**
 * Copyright (c) 2014-present, Facebook, Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

var runtime = (function (exports) {
  "use strict";

  var Op = Object.prototype;
  var hasOwn = Op.hasOwnProperty;
  var defineProperty = Object.defineProperty || function (obj, key, desc) { obj[key] = desc.value; };
  var undefined; // More compressible than void 0.
  var $Symbol = typeof Symbol === "function" ? Symbol : {};
  var iteratorSymbol = $Symbol.iterator || "@@iterator";
  var asyncIteratorSymbol = $Symbol.asyncIterator || "@@asyncIterator";
  var toStringTagSymbol = $Symbol.toStringTag || "@@toStringTag";

  function define(obj, key, value) {
    Object.defineProperty(obj, key, {
      value: value,
      enumerable: true,
      configurable: true,
      writable: true
    });
    return obj[key];
  }
  try {
    // IE 8 has a broken Object.defineProperty that only works on DOM objects.
    define({}, "");
  } catch (err) {
    define = function(obj, key, value) {
      return obj[key] = value;
    };
  }

  function wrap(innerFn, outerFn, self, tryLocsList) {
    // If outerFn provided and outerFn.prototype is a Generator, then outerFn.prototype instanceof Generator.
    var protoGenerator = outerFn && outerFn.prototype instanceof Generator ? outerFn : Generator;
    var generator = Object.create(protoGenerator.prototype);
    var context = new Context(tryLocsList || []);

    // The ._invoke method unifies the implementations of the .next,
    // .throw, and .return methods.
    defineProperty(generator, "_invoke", { value: makeInvokeMethod(innerFn, self, context) });

    return generator;
  }
  exports.wrap = wrap;

  // Try/catch helper to minimize deoptimizations. Returns a completion
  // record like context.tryEntries[i].completion. This interface could
  // have been (and was previously) designed to take a closure to be
  // invoked without arguments, but in all the cases we care about we
  // already have an existing method we want to call, so there's no need
  // to create a new function object. We can even get away with assuming
  // the method takes exactly one argument, since that happens to be true
  // in every case, so we don't have to touch the arguments object. The
  // only additional allocation required is the completion record, which
  // has a stable shape and so hopefully should be cheap to allocate.
  function tryCatch(fn, obj, arg) {
    try {
      return { type: "normal", arg: fn.call(obj, arg) };
    } catch (err) {
      return { type: "throw", arg: err };
    }
  }

  var GenStateSuspendedStart = "suspendedStart";
  var GenStateSuspendedYield = "suspendedYield";
  var GenStateExecuting = "executing";
  var GenStateCompleted = "completed";

  // Returning this object from the innerFn has the same effect as
  // breaking out of the dispatch switch statement.
  var ContinueSentinel = {};

  // Dummy constructor functions that we use as the .constructor and
  // .constructor.prototype properties for functions that return Generator
  // objects. For full spec compliance, you may wish to configure your
  // minifier not to mangle the names of these two functions.
  function Generator() {}
  function GeneratorFunction() {}
  function GeneratorFunctionPrototype() {}

  // This is a polyfill for %IteratorPrototype% for environments that
  // don't natively support it.
  var IteratorPrototype = {};
  define(IteratorPrototype, iteratorSymbol, function () {
    return this;
  });

  var getProto = Object.getPrototypeOf;
  var NativeIteratorPrototype = getProto && getProto(getProto(values([])));
  if (NativeIteratorPrototype &&
      NativeIteratorPrototype !== Op &&
      hasOwn.call(NativeIteratorPrototype, iteratorSymbol)) {
    // This environment has a native %IteratorPrototype%; use it instead
    // of the polyfill.
    IteratorPrototype = NativeIteratorPrototype;
  }

  var Gp = GeneratorFunctionPrototype.prototype =
    Generator.prototype = Object.create(IteratorPrototype);
  GeneratorFunction.prototype = GeneratorFunctionPrototype;
  defineProperty(Gp, "constructor", { value: GeneratorFunctionPrototype, configurable: true });
  defineProperty(
    GeneratorFunctionPrototype,
    "constructor",
    { value: GeneratorFunction, configurable: true }
  );
  GeneratorFunction.displayName = define(
    GeneratorFunctionPrototype,
    toStringTagSymbol,
    "GeneratorFunction"
  );

  // Helper for defining the .next, .throw, and .return methods of the
  // Iterator interface in terms of a single ._invoke method.
  function defineIteratorMethods(prototype) {
    ["next", "throw", "return"].forEach(function(method) {
      define(prototype, method, function(arg) {
        return this._invoke(method, arg);
      });
    });
  }

  exports.isGeneratorFunction = function(genFun) {
    var ctor = typeof genFun === "function" && genFun.constructor;
    return ctor
      ? ctor === GeneratorFunction ||
        // For the native GeneratorFunction constructor, the best we can
        // do is to check its .name property.
        (ctor.displayName || ctor.name) === "GeneratorFunction"
      : false;
  };

  exports.mark = function(genFun) {
    if (Object.setPrototypeOf) {
      Object.setPrototypeOf(genFun, GeneratorFunctionPrototype);
    } else {
      genFun.__proto__ = GeneratorFunctionPrototype;
      define(genFun, toStringTagSymbol, "GeneratorFunction");
    }
    genFun.prototype = Object.create(Gp);
    return genFun;
  };

  // Within the body of any async function, `await x` is transformed to
  // `yield regeneratorRuntime.awrap(x)`, so that the runtime can test
  // `hasOwn.call(value, "__await")` to determine if the yielded value is
  // meant to be awaited.
  exports.awrap = function(arg) {
    return { __await: arg };
  };

  function AsyncIterator(generator, PromiseImpl) {
    function invoke(method, arg, resolve, reject) {
      var record = tryCatch(generator[method], generator, arg);
      if (record.type === "throw") {
        reject(record.arg);
      } else {
        var result = record.arg;
        var value = result.value;
        if (value &&
            typeof value === "object" &&
            hasOwn.call(value, "__await")) {
          return PromiseImpl.resolve(value.__await).then(function(value) {
            invoke("next", value, resolve, reject);
          }, function(err) {
            invoke("throw", err, resolve, reject);
          });
        }

        return PromiseImpl.resolve(value).then(function(unwrapped) {
          // When a yielded Promise is resolved, its final value becomes
          // the .value of the Promise<{value,done}> result for the
          // current iteration.
          result.value = unwrapped;
          resolve(result);
        }, function(error) {
          // If a rejected Promise was yielded, throw the rejection back
          // into the async generator function so it can be handled there.
          return invoke("throw", error, resolve, reject);
        });
      }
    }

    var previousPromise;

    function enqueue(method, arg) {
      function callInvokeWithMethodAndArg() {
        return new PromiseImpl(function(resolve, reject) {
          invoke(method, arg, resolve, reject);
        });
      }

      return previousPromise =
        // If enqueue has been called before, then we want to wait until
        // all previous Promises have been resolved before calling invoke,
        // so that results are always delivered in the correct order. If
        // enqueue has not been called before, then it is important to
        // call invoke immediately, without waiting on a callback to fire,
        // so that the async generator function has the opportunity to do
        // any necessary setup in a predictable way. This predictability
        // is why the Promise constructor synchronously invokes its
        // executor callback, and why async functions synchronously
        // execute code before the first await. Since we implement simple
        // async functions in terms of async generators, it is especially
        // important to get this right, even though it requires care.
        previousPromise ? previousPromise.then(
          callInvokeWithMethodAndArg,
          // Avoid propagating failures to Promises returned by later
          // invocations of the iterator.
          callInvokeWithMethodAndArg
        ) : callInvokeWithMethodAndArg();
    }

    // Define the unified helper method that is used to implement .next,
    // .throw, and .return (see defineIteratorMethods).
    defineProperty(this, "_invoke", { value: enqueue });
  }

  defineIteratorMethods(AsyncIterator.prototype);
  define(AsyncIterator.prototype, asyncIteratorSymbol, function () {
    return this;
  });
  exports.AsyncIterator = AsyncIterator;

  // Note that simple async functions are implemented on top of
  // AsyncIterator objects; they just return a Promise for the value of
  // the final result produced by the iterator.
  exports.async = function(innerFn, outerFn, self, tryLocsList, PromiseImpl) {
    if (PromiseImpl === void 0) PromiseImpl = Promise;

    var iter = new AsyncIterator(
      wrap(innerFn, outerFn, self, tryLocsList),
      PromiseImpl
    );

    return exports.isGeneratorFunction(outerFn)
      ? iter // If outerFn is a generator, return the full iterator.
      : iter.next().then(function(result) {
          return result.done ? result.value : iter.next();
        });
  };

  function makeInvokeMethod(innerFn, self, context) {
    var state = GenStateSuspendedStart;

    return function invoke(method, arg) {
      if (state === GenStateExecuting) {
        throw new Error("Generator is already running");
      }

      if (state === GenStateCompleted) {
        if (method === "throw") {
          throw arg;
        }

        // Be forgiving, per GeneratorResume behavior specified since ES2015:
        // ES2015 spec, step 3: https://262.ecma-international.org/6.0/#sec-generatorresume
        // Latest spec, step 2: https://tc39.es/ecma262/#sec-generatorresume
        return doneResult();
      }

      context.method = method;
      context.arg = arg;

      while (true) {
        var delegate = context.delegate;
        if (delegate) {
          var delegateResult = maybeInvokeDelegate(delegate, context);
          if (delegateResult) {
            if (delegateResult === ContinueSentinel) continue;
            return delegateResult;
          }
        }

        if (context.method === "next") {
          // Setting context._sent for legacy support of Babel's
          // function.sent implementation.
          context.sent = context._sent = context.arg;

        } else if (context.method === "throw") {
          if (state === GenStateSuspendedStart) {
            state = GenStateCompleted;
            throw context.arg;
          }

          context.dispatchException(context.arg);

        } else if (context.method === "return") {
          context.abrupt("return", context.arg);
        }

        state = GenStateExecuting;

        var record = tryCatch(innerFn, self, context);
        if (record.type === "normal") {
          // If an exception is thrown from innerFn, we leave state ===
          // GenStateExecuting and loop back for another invocation.
          state = context.done
            ? GenStateCompleted
            : GenStateSuspendedYield;

          if (record.arg === ContinueSentinel) {
            continue;
          }

          return {
            value: record.arg,
            done: context.done
          };

        } else if (record.type === "throw") {
          state = GenStateCompleted;
          // Dispatch the exception by looping back around to the
          // context.dispatchException(context.arg) call above.
          context.method = "throw";
          context.arg = record.arg;
        }
      }
    };
  }

  // Call delegate.iterator[context.method](context.arg) and handle the
  // result, either by returning a { value, done } result from the
  // delegate iterator, or by modifying context.method and context.arg,
  // setting context.delegate to null, and returning the ContinueSentinel.
  function maybeInvokeDelegate(delegate, context) {
    var methodName = context.method;
    var method = delegate.iterator[methodName];
    if (method === undefined) {
      // A .throw or .return when the delegate iterator has no .throw
      // method, or a missing .next method, always terminate the
      // yield* loop.
      context.delegate = null;

      // Note: ["return"] must be used for ES3 parsing compatibility.
      if (methodName === "throw" && delegate.iterator["return"]) {
        // If the delegate iterator has a return method, give it a
        // chance to clean up.
        context.method = "return";
        context.arg = undefined;
        maybeInvokeDelegate(delegate, context);

        if (context.method === "throw") {
          // If maybeInvokeDelegate(context) changed context.method from
          // "return" to "throw", let that override the TypeError below.
          return ContinueSentinel;
        }
      }
      if (methodName !== "return") {
        context.method = "throw";
        context.arg = new TypeError(
          "The iterator does not provide a '" + methodName + "' method");
      }

      return ContinueSentinel;
    }

    var record = tryCatch(method, delegate.iterator, context.arg);

    if (record.type === "throw") {
      context.method = "throw";
      context.arg = record.arg;
      context.delegate = null;
      return ContinueSentinel;
    }

    var info = record.arg;

    if (! info) {
      context.method = "throw";
      context.arg = new TypeError("iterator result is not an object");
      context.delegate = null;
      return ContinueSentinel;
    }

    if (info.done) {
      // Assign the result of the finished delegate to the temporary
      // variable specified by delegate.resultName (see delegateYield).
      context[delegate.resultName] = info.value;

      // Resume execution at the desired location (see delegateYield).
      context.next = delegate.nextLoc;

      // If context.method was "throw" but the delegate handled the
      // exception, let the outer generator proceed normally. If
      // context.method was "next", forget context.arg since it has been
      // "consumed" by the delegate iterator. If context.method was
      // "return", allow the original .return call to continue in the
      // outer generator.
      if (context.method !== "return") {
        context.method = "next";
        context.arg = undefined;
      }

    } else {
      // Re-yield the result returned by the delegate method.
      return info;
    }

    // The delegate iterator is finished, so forget it and continue with
    // the outer generator.
    context.delegate = null;
    return ContinueSentinel;
  }

  // Define Generator.prototype.{next,throw,return} in terms of the
  // unified ._invoke helper method.
  defineIteratorMethods(Gp);

  define(Gp, toStringTagSymbol, "Generator");

  // A Generator should always return itself as the iterator object when the
  // @@iterator function is called on it. Some browsers' implementations of the
  // iterator prototype chain incorrectly implement this, causing the Generator
  // object to not be returned from this call. This ensures that doesn't happen.
  // See https://github.com/facebook/regenerator/issues/274 for more details.
  define(Gp, iteratorSymbol, function() {
    return this;
  });

  define(Gp, "toString", function() {
    return "[object Generator]";
  });

  function pushTryEntry(locs) {
    var entry = { tryLoc: locs[0] };

    if (1 in locs) {
      entry.catchLoc = locs[1];
    }

    if (2 in locs) {
      entry.finallyLoc = locs[2];
      entry.afterLoc = locs[3];
    }

    this.tryEntries.push(entry);
  }

  function resetTryEntry(entry) {
    var record = entry.completion || {};
    record.type = "normal";
    delete record.arg;
    entry.completion = record;
  }

  function Context(tryLocsList) {
    // The root entry object (effectively a try statement without a catch
    // or a finally block) gives us a place to store values thrown from
    // locations where there is no enclosing try statement.
    this.tryEntries = [{ tryLoc: "root" }];
    tryLocsList.forEach(pushTryEntry, this);
    this.reset(true);
  }

  exports.keys = function(val) {
    var object = Object(val);
    var keys = [];
    for (var key in object) {
      keys.push(key);
    }
    keys.reverse();

    // Rather than returning an object with a next method, we keep
    // things simple and return the next function itself.
    return function next() {
      while (keys.length) {
        var key = keys.pop();
        if (key in object) {
          next.value = key;
          next.done = false;
          return next;
        }
      }

      // To avoid creating an additional object, we just hang the .value
      // and .done properties off the next function object itself. This
      // also ensures that the minifier will not anonymize the function.
      next.done = true;
      return next;
    };
  };

  function values(iterable) {
    if (iterable != null) {
      var iteratorMethod = iterable[iteratorSymbol];
      if (iteratorMethod) {
        return iteratorMethod.call(iterable);
      }

      if (typeof iterable.next === "function") {
        return iterable;
      }

      if (!isNaN(iterable.length)) {
        var i = -1, next = function next() {
          while (++i < iterable.length) {
            if (hasOwn.call(iterable, i)) {
              next.value = iterable[i];
              next.done = false;
              return next;
            }
          }

          next.value = undefined;
          next.done = true;

          return next;
        };

        return next.next = next;
      }
    }

    throw new TypeError(typeof iterable + " is not iterable");
  }
  exports.values = values;

  function doneResult() {
    return { value: undefined, done: true };
  }

  Context.prototype = {
    constructor: Context,

    reset: function(skipTempReset) {
      this.prev = 0;
      this.next = 0;
      // Resetting context._sent for legacy support of Babel's
      // function.sent implementation.
      this.sent = this._sent = undefined;
      this.done = false;
      this.delegate = null;

      this.method = "next";
      this.arg = undefined;

      this.tryEntries.forEach(resetTryEntry);

      if (!skipTempReset) {
        for (var name in this) {
          // Not sure about the optimal order of these conditions:
          if (name.charAt(0) === "t" &&
              hasOwn.call(this, name) &&
              !isNaN(+name.slice(1))) {
            this[name] = undefined;
          }
        }
      }
    },

    stop: function() {
      this.done = true;

      var rootEntry = this.tryEntries[0];
      var rootRecord = rootEntry.completion;
      if (rootRecord.type === "throw") {
        throw rootRecord.arg;
      }

      return this.rval;
    },

    dispatchException: function(exception) {
      if (this.done) {
        throw exception;
      }

      var context = this;
      function handle(loc, caught) {
        record.type = "throw";
        record.arg = exception;
        context.next = loc;

        if (caught) {
          // If the dispatched exception was caught by a catch block,
          // then let that catch block handle the exception normally.
          context.method = "next";
          context.arg = undefined;
        }

        return !! caught;
      }

      for (var i = this.tryEntries.length - 1; i >= 0; --i) {
        var entry = this.tryEntries[i];
        var record = entry.completion;

        if (entry.tryLoc === "root") {
          // Exception thrown outside of any try block that could handle
          // it, so set the completion value of the entire function to
          // throw the exception.
          return handle("end");
        }

        if (entry.tryLoc <= this.prev) {
          var hasCatch = hasOwn.call(entry, "catchLoc");
          var hasFinally = hasOwn.call(entry, "finallyLoc");

          if (hasCatch && hasFinally) {
            if (this.prev < entry.catchLoc) {
              return handle(entry.catchLoc, true);
            } else if (this.prev < entry.finallyLoc) {
              return handle(entry.finallyLoc);
            }

          } else if (hasCatch) {
            if (this.prev < entry.catchLoc) {
              return handle(entry.catchLoc, true);
            }

          } else if (hasFinally) {
            if (this.prev < entry.finallyLoc) {
              return handle(entry.finallyLoc);
            }

          } else {
            throw new Error("try statement without catch or finally");
          }
        }
      }
    },

    abrupt: function(type, arg) {
      for (var i = this.tryEntries.length - 1; i >= 0; --i) {
        var entry = this.tryEntries[i];
        if (entry.tryLoc <= this.prev &&
            hasOwn.call(entry, "finallyLoc") &&
            this.prev < entry.finallyLoc) {
          var finallyEntry = entry;
          break;
        }
      }

      if (finallyEntry &&
          (type === "break" ||
           type === "continue") &&
          finallyEntry.tryLoc <= arg &&
          arg <= finallyEntry.finallyLoc) {
        // Ignore the finally entry if control is not jumping to a
        // location outside the try/catch block.
        finallyEntry = null;
      }

      var record = finallyEntry ? finallyEntry.completion : {};
      record.type = type;
      record.arg = arg;

      if (finallyEntry) {
        this.method = "next";
        this.next = finallyEntry.finallyLoc;
        return ContinueSentinel;
      }

      return this.complete(record);
    },

    complete: function(record, afterLoc) {
      if (record.type === "throw") {
        throw record.arg;
      }

      if (record.type === "break" ||
          record.type === "continue") {
        this.next = record.arg;
      } else if (record.type === "return") {
        this.rval = this.arg = record.arg;
        this.method = "return";
        this.next = "end";
      } else if (record.type === "normal" && afterLoc) {
        this.next = afterLoc;
      }

      return ContinueSentinel;
    },

    finish: function(finallyLoc) {
      for (var i = this.tryEntries.length - 1; i >= 0; --i) {
        var entry = this.tryEntries[i];
        if (entry.finallyLoc === finallyLoc) {
          this.complete(entry.completion, entry.afterLoc);
          resetTryEntry(entry);
          return ContinueSentinel;
        }
      }
    },

    "catch": function(tryLoc) {
      for (var i = this.tryEntries.length - 1; i >= 0; --i) {
        var entry = this.tryEntries[i];
        if (entry.tryLoc === tryLoc) {
          var record = entry.completion;
          if (record.type === "throw") {
            var thrown = record.arg;
            resetTryEntry(entry);
          }
          return thrown;
        }
      }

      // The context.catch method must only be called with a location
      // argument that corresponds to a known catch block.
      throw new Error("illegal catch attempt");
    },

    delegateYield: function(iterable, resultName, nextLoc) {
      this.delegate = {
        iterator: values(iterable),
        resultName: resultName,
        nextLoc: nextLoc
      };

      if (this.method === "next") {
        // Deliberately forget the last sent value so that we don't
        // accidentally pass it on to the delegate.
        this.arg = undefined;
      }

      return ContinueSentinel;
    }
  };

  // Regardless of whether this script is executing as a CommonJS module
  // or not, return the runtime object so that we can declare the variable
  // regeneratorRuntime in the outer scope, which allows this module to be
  // injected easily by `bin/regenerator --include-runtime script.js`.
  return exports;

}(
  // If this script is executing as a CommonJS module, use module.exports
  // as the regeneratorRuntime namespace. Otherwise create a new empty
  // object. Either way, the resulting object will be used to initialize
  // the regeneratorRuntime variable at the top of this file.
  typeof module === "object" ? module.exports : {}
));

try {
  regeneratorRuntime = runtime;
} catch (accidentalStrictMode) {
  // This module should not be running in strict mode, so the above
  // assignment should always work unless something is misconfigured. Just
  // in case runtime.js accidentally runs in strict mode, in modern engines
  // we can explicitly access globalThis. In older engines we can escape
  // strict mode using a global Function call. This could conceivably fail
  // if a Content Security Policy forbids using Function, but in that case
  // the proper solution is to fix the accidental strict mode problem. If
  // you've misconfigured your bundler to force strict mode and applied a
  // CSP to forbid Function, and you're not willing to fix either of those
  // problems, please detail your unique predicament in a GitHub issue.
  if (typeof globalThis === "object") {
    globalThis.regeneratorRuntime = runtime;
  } else {
    Function("r", "regeneratorRuntime = r")(runtime);
  }
}

'use strict';

function _regenerator() { var e, t, r = "function" == typeof Symbol ? Symbol : {}, n = r.iterator || "@@iterator", o = r.toStringTag || "@@toStringTag"; function i(r, n, o, i) { var c = n && n.prototype instanceof Generator ? n : Generator, u = Object.create(c.prototype); return _regeneratorDefine2(u, "_invoke", function (r, n, o) { var i, c, u, f = 0, p = o || [], y = !1, G = { p: 0, n: 0, v: e, a: d, f: d.bind(e, 4), d: function d(t, r) { return i = t, c = 0, u = e, G.n = r, a; } }; function d(r, n) { for (c = r, u = n, t = 0; !y && f && !o && t < p.length; t++) { var o, i = p[t], d = G.p, l = i[2]; r > 3 ? (o = l === n) && (u = i[(c = i[4]) ? 5 : (c = 3, 3)], i[4] = i[5] = e) : i[0] <= d && ((o = r < 2 && d < i[1]) ? (c = 0, G.v = n, G.n = i[1]) : d < l && (o = r < 3 || i[0] > n || n > l) && (i[4] = r, i[5] = n, G.n = l, c = 0)); } if (o || r > 1) return a; throw y = !0, n; } return function (o, p, l) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && d(p, l), c = p, u = l; (t = c < 2 ? e : u) || !y;) { i || (c ? c < 3 ? (c > 1 && (G.n = -1), d(c, u)) : G.n = u : G.v = u); try { if (f = 2, i) { if (c || (o = "next"), t = i[o]) { if (!(t = t.call(i, u))) throw TypeError("iterator result is not an object"); if (!t.done) return t; u = t.value, c < 2 && (c = 0); } else 1 === c && (t = i.return) && t.call(i), c < 2 && (u = TypeError("The iterator does not provide a '" + o + "' method"), c = 1); i = e; } else if ((t = (y = G.n < 0) ? u : r.call(n, G)) !== a) break; } catch (t) { i = e, c = 1, u = t; } finally { f = 1; } } return { value: t, done: y }; }; }(r, o, i), !0), u; } var a = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} t = Object.getPrototypeOf; var c = [][n] ? t(t([][n]())) : (_regeneratorDefine2(t = {}, n, function () { return this; }), t), u = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(c); function f(e) { return Object.setPrototypeOf ? Object.setPrototypeOf(e, GeneratorFunctionPrototype) : (e.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(e, o, "GeneratorFunction")), e.prototype = Object.create(u), e; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(u, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, o, "GeneratorFunction"), _regeneratorDefine2(u), _regeneratorDefine2(u, o, "Generator"), _regeneratorDefine2(u, n, function () { return this; }), _regeneratorDefine2(u, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: f }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function ownKeys(e, r) { var t = Object.keys(e); if (Object.getOwnPropertySymbols) { var o = Object.getOwnPropertySymbols(e); r && (o = o.filter(function (r) { return Object.getOwnPropertyDescriptor(e, r).enumerable; })), t.push.apply(t, o); } return t; }
function _objectSpread(e) { for (var r = 1; r < arguments.length; r++) { var t = null != arguments[r] ? arguments[r] : {}; r % 2 ? ownKeys(Object(t), !0).forEach(function (r) { _defineProperty(e, r, t[r]); }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(e, Object.getOwnPropertyDescriptors(t)) : ownKeys(Object(t)).forEach(function (r) { Object.defineProperty(e, r, Object.getOwnPropertyDescriptor(t, r)); }); } return e; }
function _defineProperty(e, r, t) { return (r = _toPropertyKey(r)) in e ? Object.defineProperty(e, r, { value: t, enumerable: !0, configurable: !0, writable: !0 }) : e[r] = t, e; }
function _toPropertyKey(t) { var i = _toPrimitive(t, "string"); return "symbol" == _typeof(i) ? i : i + ""; }
function _toPrimitive(t, e) { if ("object" != _typeof(t) || !t) return t; var r; if ("undefined" != typeof Symbol && void 0 !== (r = t[Symbol.toPrimitive])) { var i = r.call(t, e || "default"); if ("object" != _typeof(i)) return i; throw new TypeError("@@toPrimitive must return a primitive value."); } return ("string" === e ? String : Number)(t); }
function _slicedToArray(r, e) { return _arrayWithHoles(r) || _iterableToArrayLimit(r, e) || _unsupportedIterableToArray(r, e) || _nonIterableRest(); }
function _nonIterableRest() { throw new TypeError("Invalid attempt to destructure non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method."); }
function _iterableToArrayLimit(r, l) { var t = null == r ? null : "undefined" != typeof Symbol && r[Symbol.iterator] || r["@@iterator"]; if (null != t) { var e, n, i, u, a = [], f = !0, o = !1; try { if (i = (t = t.call(r)).next, 0 === l) { if (Object(t) !== t) return; f = !1; } else for (; !(f = (e = i.call(t)).done) && (a.push(e.value), a.length !== l); f = !0); } catch (r) { o = !0, n = r; } finally { try { if (!f && null != t.return && (u = t.return(), Object(u) !== u)) return; } finally { if (o) throw n; } } return a; } }
function _arrayWithHoles(r) { if (Array.isArray(r)) return r; }
function _toConsumableArray(r) { return _arrayWithoutHoles(r) || _iterableToArray(r) || _unsupportedIterableToArray(r) || _nonIterableSpread(); }
function _nonIterableSpread() { throw new TypeError("Invalid attempt to spread non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method."); }
function _iterableToArray(r) { if ("undefined" != typeof Symbol && null != r[Symbol.iterator] || null != r["@@iterator"]) return Array.from(r); }
function _arrayWithoutHoles(r) { if (Array.isArray(r)) return _arrayLikeToArray(r); }
function _typeof(o) { "@babel/helpers - typeof"; return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function (o) { return typeof o; } : function (o) { return o && "function" == typeof Symbol && o.constructor === Symbol && o !== Symbol.prototype ? "symbol" : typeof o; }, _typeof(o); }
function _createForOfIteratorHelper(r, e) { var t = "undefined" != typeof Symbol && r[Symbol.iterator] || r["@@iterator"]; if (!t) { if (Array.isArray(r) || (t = _unsupportedIterableToArray(r)) || e && r && "number" == typeof r.length) { t && (r = t); var _n = 0, F = function F() {}; return { s: F, n: function n() { return _n >= r.length ? { done: !0 } : { done: !1, value: r[_n++] }; }, e: function e(r) { throw r; }, f: F }; } throw new TypeError("Invalid attempt to iterate non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method."); } var o, a = !0, u = !1; return { s: function s() { t = t.call(r); }, n: function n() { var r = t.next(); return a = r.done, r; }, e: function e(r) { u = !0, o = r; }, f: function f() { try { a || null == t.return || t.return(); } finally { if (u) throw o; } } }; }
function _unsupportedIterableToArray(r, a) { if (r) { if ("string" == typeof r) return _arrayLikeToArray(r, a); var t = {}.toString.call(r).slice(8, -1); return "Object" === t && r.constructor && (t = r.constructor.name), "Map" === t || "Set" === t ? Array.from(r) : "Arguments" === t || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(t) ? _arrayLikeToArray(r, a) : void 0; } }
function _arrayLikeToArray(r, a) { (null == a || a > r.length) && (a = r.length); for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e]; return n; }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
window.MATDECK_APP_LOADED = true;
var CLIENT_VERSION = (document.querySelector('meta[name="matdeck-version"]') || {}).content || '';
var CLIENT_BUILD = (document.querySelector('meta[name="matdeck-build"]') || {}).content || '';
(function detectFlexGap() {
  try {
    var box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
    box.appendChild(document.createElement('div'));
    box.appendChild(document.createElement('div'));
    document.documentElement.appendChild(box);
    var supported = box.scrollHeight === 1;
    document.documentElement.removeChild(box);
    if (!supported) document.documentElement.classList.add('no-flex-gap');
  } catch (e) {}
})();
var NO_FLEX_GAP = document.documentElement.classList.contains('no-flex-gap');
var NO_GRID = function detectGrid() {
  try {
    if (/[?&]compat=1\b/.test(location.search)) return true;
    return !(window.CSS && typeof CSS.supports === 'function' && CSS.supports('display', 'grid'));
  } catch (e) {
    return false;
  }
}();
if (NO_GRID) document.documentElement.classList.add('no-grid');
var PREVIEW = /(?:^|[?&])previa=1(?:&|$)/.test(location.search) && window.parent !== window;
var previewSafe = null;
var previewReady = false;
var previewAdjust = null;
if (!NO_GRID && !NO_FLEX_GAP) document.documentElement.classList.add('nova');
var NO_OBJECT_FIT = !('objectFit' in document.documentElement.style);
if (navigator.standalone === true) document.documentElement.classList.add('ios-standalone');
var ws = null;
var wsReconnectTimer = null;
var wsConnectTimer = null;
var lastWsMessageAt = 0;
var lastWsStatsStamp = 0;
var statusFailures = 0;
var currentProfile = 'default';
var currentProfileName = '';
var drawnProfile = null;
var keysData = [];
var profileList = null;
var hasLoadedProfile = false;
var connectionState = 'connecting';
var serverAddress = '';
var activeDragCleanups = new Set();
var VOLUME_THROTTLE_MS = 50;
var DRAG_THRESHOLD_PX = 6;
var SWIPE_MIN_X = 80;
var SWIPE_MAX_Y = 40;
var SWIPE_LABEL_MS = 900;
var FONT_KEY = 'matdeck.font';
var THEME_CHOICE_KEY = 'matdeck.tema';
var THEMES = ['dia', 'noite', 'madrugada'];
var THEME_HOURS_DEFAULT = {
  dia: '06:00',
  noite: '18:00',
  madrugada: '00:00'
};
var THEME_HOUR_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
var DECK_PAGINAS = ['faces-e-perfis', 'so-perfis', 'so-faces'];
var THEME_TICK_MS = 60000;
var $ = function $(id) {
  return document.getElementById(id);
};
var gridWrap = $('deck-grid-wrap');
var gridEl = $('deck-grid');
var dotsEl = $('deck-dots');
var profileNameEl = $('deck-profile-name');
var deckOverlay = $('deck-overlay');
var deckOverlayTitle = $('deck-overlay-title');
var deckOverlaySub = $('deck-overlay-sub');
var deckOverlayMain = $('deck-overlay-main');
var pairCard = $('pair-card');
var pairForm = $('pair-form');
var pairPin = $('pair-pin');
var pairSubmit = $('pair-submit');
var pairStatus = $('pair-status');
var swipeLabel = $('swipe-label');
var hardwareHud = $('hardware-hud');
var connDot = $('deck-ring');
var sheetBackdrop = $('sheet');
var sheetClose = $('sheet-close');
var sheetTitle = $('sheet-title');
var sheetStatusDot = $('sheet-status-dot');
var sheetProfile = $('sheet-profile');
var sheetIp = $('sheet-ip');
var profileSheet = $('profile-sheet');
var profileSheetClose = $('profile-sheet-close');
var profileListEl = $('profile-list');
var themeSeg = $('tema-seg');
var fontSeg = $('font-seg');
var btnFullscreen = $('btn-fullscreen');
var btnFullscreenLabel = $('btn-fullscreen-label');
var hudCpuVal = $('hud-cpu-val');
var hudCpuTemp = $('hud-cpu-temp');
var hudCpuBar = $('hud-cpu-bar');
var hudGpuVal = $('hud-gpu-val');
var hudGpuTemp = $('hud-gpu-temp');
var hudGpuBar = $('hud-gpu-bar');
var hudVramVal = $('hud-vram-val');
var hudVramPct = $('hud-vram-pct');
var hudVramBar = $('hud-vram-bar');
var hudRamVal = $('hud-ram-val');
var hudRamPct = $('hud-ram-pct');
var hudRamBar = $('hud-ram-bar');
var hudGpuCard = $('hud-gpu');
var hudVramCard = $('hud-vram');
var hudRamCard = $('hud-ram');
var toastContainer = $('toast-container');
var API_TIMEOUT_MS = 8000;
function apiFetch(_x, _x2, _x3) {
  return _apiFetch.apply(this, arguments);
}
function _apiFetch() {
  _apiFetch = _asyncToGenerator(_regenerator().m(function _callee2(url, options, timeoutMs) {
    var ms, ctrl, timer, deadline, request;
    return _regenerator().w(function (_context2) {
      while (1) switch (_context2.p = _context2.n) {
        case 0:
          ms = timeoutMs > 0 ? timeoutMs : API_TIMEOUT_MS;
          ctrl = typeof AbortController === 'function' ? new AbortController() : null;
          timer = null;
          deadline = new Promise(function (resolve) {
            timer = setTimeout(function () {
              if (ctrl) {
                try {
                  ctrl.abort();
                } catch (e) {}
              }
              resolve({
                ok: false,
                status: 0,
                data: null,
                error: new Error('Tempo esgotado')
              });
            }, ms);
          });
          request = _asyncToGenerator(_regenerator().m(function _callee() {
            var res, data, text, _t;
            return _regenerator().w(function (_context) {
              while (1) switch (_context.p = _context.n) {
                case 0:
                  _context.p = 0;
                  _context.n = 1;
                  return fetch(url, ctrl ? Object.assign({}, options, {
                    signal: ctrl.signal
                  }) : options);
                case 1:
                  res = _context.v;
                  data = null;
                  _context.n = 2;
                  return res.text();
                case 2:
                  text = _context.v;
                  if (text) {
                    try {
                      data = JSON.parse(text);
                    } catch (e) {
                      data = null;
                    }
                  }
                  return _context.a(2, {
                    ok: res.ok,
                    status: res.status,
                    data: data
                  });
                case 3:
                  _context.p = 3;
                  _t = _context.v;
                  return _context.a(2, {
                    ok: false,
                    status: 0,
                    data: null,
                    error: _t
                  });
              }
            }, _callee, null, [[0, 3]]);
          }))();
          _context2.p = 1;
          _context2.n = 2;
          return Promise.race([request, deadline]);
        case 2:
          return _context2.a(2, _context2.v);
        case 3:
          _context2.p = 3;
          clearTimeout(timer);
          return _context2.f(3);
        case 4:
          return _context2.a(2);
      }
    }, _callee2, null, [[1,, 3, 4]]);
  }));
  return _apiFetch.apply(this, arguments);
}
function wsSend(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
    return true;
  }
  return false;
}
function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
function setHidden(el, hidden) {
  if (!el) return;
  if (hidden) el.setAttribute('hidden', '');else el.removeAttribute('hidden');
}
function fmtTemp(temp) {
  return temp === null || temp === undefined || Number.isNaN(Number(temp)) ? '--°C' : "".concat(Math.round(temp), "\xB0C");
}
function fmtPct(v) {
  return v === null || v === undefined || Number.isNaN(Number(v)) ? '--%' : "".concat(Math.round(v), "%");
}
function fmtGb(v) {
  return v === null || v === undefined || Number.isNaN(Number(v)) ? '-- GB' : "".concat(Number(v).toFixed(1), " GB");
}
function storageGet(key) {
  if (PREVIEW) return null;
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}
function storageSet(key, value) {
  if (PREVIEW) return;
  try {
    localStorage.setItem(key, value);
  } catch (e) {}
}
function storageRemove(key) {
  if (PREVIEW) return;
  try {
    localStorage.removeItem(key);
  } catch (e) {}
}
function toast(message) {
  var opts = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
  var _opts$type = opts.type,
    type = _opts$type === void 0 ? 'info' : _opts$type,
    _opts$duration = opts.duration,
    duration = _opts$duration === void 0 ? 4000 : _opts$duration,
    _opts$title = opts.title,
    title = _opts$title === void 0 ? '' : _opts$title,
    _opts$onClose = opts.onClose,
    onClose = _opts$onClose === void 0 ? null : _opts$onClose;
  var el = document.createElement('div');
  el.className = "toast toast-".concat(type);
  el.setAttribute('role', type === 'error' || type === 'poke' ? 'alert' : 'status');
  var body = document.createElement('div');
  body.className = 'toast-body';
  if (title) {
    var titleEl = document.createElement('span');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    body.appendChild(titleEl);
  }
  if (message) {
    var text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    body.appendChild(text);
  }
  var close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Fechar aviso');
  close.innerHTML = '<svg class="ico" aria-hidden="true"><use xlink:href="#i-close" href="#i-close"/></svg>';
  el.appendChild(body);
  el.appendChild(close);
  toastContainer.appendChild(el);
  var timer = null;
  var closed = false;
  var dismiss = function dismiss() {
    if (closed) return;
    closed = true;
    if (timer) clearTimeout(timer);
    el.classList.add('toast-leaving');
    setTimeout(function () {
      return el.remove();
    }, 180);
    if (typeof onClose === 'function') onClose();
  };
  close.addEventListener('click', dismiss);
  if (duration > 0) timer = setTimeout(dismiss, duration);
  while (toastContainer.children.length > 4) toastContainer.firstElementChild.remove();
  return dismiss;
}
var NOTIFY_TYPE_BY_LEVEL = {
  info: 'info',
  success: 'success',
  warn: 'warning',
  poke: 'poke'
};
var NOTIFY_TTL_MIN = 1500;
var NOTIFY_TTL_MAX = 30000;
var notifyDismissers = new Map();
function showServerNotification(n) {
  var title = typeof n.title === 'string' ? n.title.trim() : '';
  var text = typeof n.text === 'string' ? n.text.trim() : '';
  if (!title && !text) return;
  var level = NOTIFY_TYPE_BY_LEVEL[n.level] ? n.level : 'info';
  var ttl = Number(n.ttlMs);
  var duration = clamp(Number.isFinite(ttl) && ttl > 0 ? ttl : 5000, NOTIFY_TTL_MIN, NOTIFY_TTL_MAX);
  var id = typeof n.id === 'string' || typeof n.id === 'number' ? String(n.id) : null;
  if (id && notifyDismissers.has(id)) notifyDismissers.get(id)();
  var dismiss = toast(text || title, {
    type: NOTIFY_TYPE_BY_LEVEL[level],
    title: text ? title : '',
    duration: duration,
    onClose: function onClose() {
      if (id && notifyDismissers.get(id) === dismiss) notifyDismissers.delete(id);
    }
  });
  if (id) notifyDismissers.set(id, dismiss);
  if (level === 'poke') pokeAttention();
}
function pokeAttention() {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate([120, 60, 120]);
  } catch (e) {}
  playBeep();
}
var beepCtx = null;
function playBeep() {
  try {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!beepCtx) beepCtx = new Ctx();
    if (beepCtx.state === 'suspended') {
      beepCtx.resume().catch(function () {});
    }
    var t = beepCtx.currentTime;
    var osc = beepCtx.createOscillator();
    var gain = beepCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.setValueAtTime(1175, t + 0.09);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(gain);
    gain.connect(beepCtx.destination);
    osc.start(t);
    osc.stop(t + 0.22);
  } catch (e) {}
}
var OFFLINE_GRACE_MS = 2000;
var OFFLINE_LONG_MS = 15000;
var connectionLostAt = 0;
var everConnected = false;
var offlineUiTimer = null;
function offlineCopy(elapsedMs, hasProfile) {
  if (elapsedMs >= OFFLINE_LONG_MS) return {
    title: 'Servidor indisponível',
    sub: 'Verifique se o MatDeck está em execução neste PC. Tentando reconectar...'
  };
  if (hasProfile) return {
    title: 'Reconectando...',
    sub: 'As teclas voltam a responder assim que a conexão for restabelecida.'
  };
  return {
    title: 'Conectando ao servidor...',
    sub: 'As teclas aparecem assim que o MatDeck responder.'
  };
}
function reconnectDelay(justLost) {
  return justLost ? 300 : 2500;
}
function setConnectionState(state) {
  connectionState = state;
  if (state === 'connected') {
    connectionLostAt = 0;
    everConnected = true;
    if (offlineUiTimer) {
      clearTimeout(offlineUiTimer);
      offlineUiTimer = null;
    }
    document.body.classList.remove('is-offline');
    renderConnectionUI();
    if (hasLoadedProfile) hideDeckOverlay();else showDeckOverlay('Carregando perfil...', 'Aguardando o servidor enviar as teclas.', true);
    return;
  }
  if (!connectionLostAt) connectionLostAt = Date.now();
  renderConnectionUI();
  if (hasLoadedProfile && !document.body.classList.contains('is-offline')) {
    if (!offlineUiTimer) offlineUiTimer = setTimeout(function () {
      offlineUiTimer = null;
      if (connectionState !== 'connected') showOfflineUi();
    }, OFFLINE_GRACE_MS);
    return;
  }
  showOfflineUi();
}
function showOfflineUi() {
  var copy = offlineCopy(Date.now() - connectionLostAt, hasLoadedProfile);
  document.body.classList.add('is-offline');
  showDeckOverlay(copy.title, copy.sub, true);
}
function showDeckOverlay(title, sub, busy) {
  if (deckOverlayTitle.textContent !== title) deckOverlayTitle.textContent = title;
  if (deckOverlaySub.textContent !== (sub || '')) deckOverlaySub.textContent = sub || '';
  setHidden(deckOverlay, false);
  gridEl.setAttribute('aria-busy', busy ? 'true' : 'false');
}
function hideDeckOverlay() {
  setHidden(deckOverlay, true);
  gridEl.setAttribute('aria-busy', 'false');
}
var WS_CONNECT_TIMEOUT_MS = 10000;
var WS_CONNECT_GRACE_MS = 4000;
var WS_STALE_MS = 20000;
var STATUS_FAILS_TO_RECONNECT = 2;
var wsAttemptAt = 0;
var lastHelloClasse = null;
function noteServerMessage(msg) {
  lastWsMessageAt = Date.now();
  if (msg && msg.event === 'hardwareStats' && msg.stats && msg.stats.timestamp) lastWsStatsStamp = Number(msg.stats.timestamp) || lastWsStatsStamp;
}
function connectionVerdict(s) {
  if (s.state === 'connected') {
    if (!s.statusOk) return s.failures >= STATUS_FAILS_TO_RECONNECT ? 'reconnect' : 'none';
    var wsStamp = Number(s.wsStamp) || 0;
    var httpStamp = Number(s.httpStamp) || 0;
    if (wsStamp > 0 && httpStamp - wsStamp > WS_STALE_MS && s.silentMs > WS_STALE_MS) return 'reconnect';
    return 'none';
  }
  if (s.state === 'connecting') return s.statusOk && !s.busy && s.connectingMs > WS_CONNECT_GRACE_MS ? 'reconnect' : 'none';
  if (s.state === 'offline' && s.statusOk && !s.busy) return 'resume';
  return 'none';
}
function detachSocket(sock) {
  if (!sock) return;
  sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
  try {
    sock.close();
  } catch (e) {}
}
function dropDeadSocket() {
  if (wsConnectTimer) {
    clearTimeout(wsConnectTimer);
    wsConnectTimer = null;
  }
  detachSocket(ws);
  ws = null;
  statusFailures = 0;
  setConnectionState('offline');
  cancelAllDrags();
  startSession();
}
function initWebSocket() {
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  if (wsConnectTimer) {
    clearTimeout(wsConnectTimer);
    wsConnectTimer = null;
  }
  detachSocket(ws);
  ws = null;
  var loc = window.location;
  var wsUrl = (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/deck';
  setConnectionState('connecting');
  try {
    ws = new WebSocket(wsUrl);
  } catch (e) {
    setConnectionState('offline');
    wsReconnectTimer = setTimeout(function () {
      wsReconnectTimer = null;
      initWebSocket();
    }, 2500);
    return;
  }
  var sock = ws;
  wsAttemptAt = Date.now();
  wsConnectTimer = setTimeout(function () {
    wsConnectTimer = null;
    if (ws === sock && sock.readyState === 0) dropDeadSocket();
  }, WS_CONNECT_TIMEOUT_MS);
  var opened = false;
  ws.onopen = function () {
    opened = true;
    if (wsConnectTimer) {
      clearTimeout(wsConnectTimer);
      wsConnectTimer = null;
    }
    statusFailures = 0;
    noteServerMessage(null);
    setConnectionState('connected');
    var hello = helloPayload();
    if (wsSend(hello)) {
      lastHelloClasse = hello.classe || null;
      noteHelloSent(hello);
    }
  };
  ws.onmessage = function (event) {
    try {
      var msg = JSON.parse(event.data);
      noteServerMessage(msg);
      handleServerMessage(msg);
    } catch (e) {
      console.error('Erro ao ler WebSocket:', e);
      toast('Erro ao processar mensagem do servidor: ' + (e && e.message || e), {
        type: 'error',
        duration: 8000
      });
    }
  };
  ws.onclose = function () {
    if (wsConnectTimer) {
      clearTimeout(wsConnectTimer);
      wsConnectTimer = null;
    }
    setConnectionState('offline');
    cancelAllDrags();
    if (!wsReconnectTimer) wsReconnectTimer = setTimeout(function () {
      wsReconnectTimer = null;
      startSession();
    }, reconnectDelay(opened));
  };
  ws.onerror = function () {
    try {
      sock.close();
    } catch (e) {}
  };
}
function layoutDump() {
  var props = ['display', 'position', 'flexDirection', 'justifyContent', 'alignItems', 'flex', 'width', 'height', 'fontSize', 'padding', 'textAlign', 'objectFit', 'objectPosition', 'transform', 'marginLeft'];
  var _node = function node(el, depth) {
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var out = {
      c: (el.getAttribute('class') || el.tagName).slice(0, 70),
      r: [r.left, r.top, r.width, r.height].map(Math.round),
      sw: el.scrollWidth,
      cw: el.clientWidth,
      t: el.children.length ? '' : (el.textContent || '').slice(0, 30)
    };
    for (var _i = 0, _props = props; _i < _props.length; _i++) {
      var p = _props[_i];
      out[p] = cs[p];
    }
    if (depth > 0 && el.children.length) out.ch = Array.from(el.children).slice(0, 10).map(function (c) {
      return _node(c, depth - 1);
    });
    return out;
  };
  var layout = null;
  if (lastLayout) {
    var rects = {};
    for (var _i2 = 0, _Object$keys = Object.keys(lastLayout.res.porId); _i2 < _Object$keys.length; _i2++) {
      var id = _Object$keys[_i2];
      var b = lastLayout.res.porId[id];
      rects[id] = [b.x, b.y, b.larg, b.alt, b.pagina];
    }
    layout = {
      classe: lastLayout.res.classe,
      pagina: currentPage,
      paginas: lastLayout.res.paginas.length,
      vp: lastLayout.vp,
      rects: rects
    };
  }
  var dump = {
    ua: navigator.userAgent,
    w: window.innerWidth,
    h: window.innerHeight,
    html: document.documentElement.className,
    keys: Array.from(gridEl.children).map(function (k) {
      return _node(k, 3);
    }),
    layout: layout
  };
  var faceIds = FACE_IDS.filter(function (id) {
    return faceLayouts[id];
  });
  if (faceIds.length) {
    dump.faces = {};
    var _iterator = _createForOfIteratorHelper(faceIds),
      _step;
    try {
      for (_iterator.s(); !(_step = _iterator.n()).done;) {
        var _id = _step.value;
        var res = faceLayouts[_id];
        var _rects = {};
        for (var _i3 = 0, _Object$keys2 = Object.keys(res.porId); _i3 < _Object$keys2.length; _i3++) {
          var uid = _Object$keys2[_i3];
          var _b = res.porId[uid];
          _rects[uid] = [_b.x, _b.y, _b.larg, _b.alt, _b.pagina];
        }
        dump.faces[_id] = {
          classe: res.classe,
          paginas: res.paginas.length,
          rects: _rects
        };
      }
    } catch (err) {
      _iterator.e(err);
    } finally {
      _iterator.f();
    }
    dump.secao = {
      tipo: shown.tipo,
      id: shown.id,
      n: shown.tipo === 'perfil' ? currentPage : shown.n
    };
  }
  return dump;
}
function helloPayload() {
  var hello = {
    event: 'clientHello',
    device: 'Web Client',
    version: CLIENT_VERSION,
    build: CLIENT_BUILD,
    width: window.innerWidth,
    height: window.innerHeight,
    caps: ['layout', 'faces']
  };
  if (lastLayout) {
    var vp = lastLayout.vp;
    hello.viewport = {
      w: vp.w,
      h: vp.h,
      safe: [vp.safe.t, vp.safe.r, vp.safe.b, vp.safe.l],
      dpr: window.devicePixelRatio || 1
    };
    hello.classe = lastLayout.res.classe;
  }
  var cur = locate(sections()).cur;
  if (cur.tipo === 'face') hello.pagina = {
    tipo: 'face',
    id: cur.id
  };else if (hasLoadedProfile) hello.pagina = {
    tipo: 'perfil',
    id: currentProfile
  };
  return hello;
}
function noteHelloSent(hello) {
  lastSentPage = hello.pagina ? pageKey(hello.pagina.tipo, hello.pagina.id) : '';
}
function markReloadedFor(version, storage) {
  try {
    if (!storage || storage.getItem('matdeck-reloaded-for') === version) return false;
    storage.setItem('matdeck-reloaded-for', version);
    return storage.getItem('matdeck-reloaded-for') === version;
  } catch (e) {
    return false;
  }
}
function sessionStorageOrNull() {
  try {
    return window.sessionStorage || null;
  } catch (e) {
    return null;
  }
}
function applyProfile(msg) {
  var rows = msg.rows || 3;
  var cols = msg.cols || 5;
  var nextKeys = Array.isArray(msg.keys) ? msg.keys : [];
  var drawnShape = function drawnShape(k) {
    var el = document.getElementById("deck-key-".concat(k.index));
    return keyShape(k, el ? el.classList.contains('key-unavailable') : undefined);
  };
  var inPlace = hasLoadedProfile && msg.id === drawnProfile && rows === gridRows && cols === gridCols && sameKeyShapes(keysData, nextKeys, drawnShape);
  if (msg.id !== drawnProfile) currentPage = 0;
  drawnProfile = msg.id;
  currentProfile = msg.id;
  currentProfileName = msg.name || msg.id || '';
  hudWanted = msg.showHardwareHud === true;
  hasLoadedProfile = true;
  hideDeckOverlay();
  if (inPlace) {
    syncKeysInPlace(nextKeys);
    requestRelayout();
  } else {
    keysData = nextKeys;
    renderGrid(rows, cols);
  }
  renderConnectionUI();
}
function handleServerMessage(msg) {
  if (!msg || _typeof(msg) !== 'object') return;
  switch (msg.event) {
    case 'loadProfile':
      applyProfile(msg);
      break;
    case 'loadFace':
      applyFace(msg);
      break;
    case 'updateKey':
      {
        if (typeof msg.profile === 'string' && msg.profile.slice(0, 5) === 'face:') {
          applyFaceUpdate(msg);
          break;
        }
        var idx = msg.keyIndex;
        if (msg.key && typeof idx === 'number') {
          var existing = keysData.find(function (k) {
            return k && k.index === idx;
          });
          if (existing) {
            var hadAction = MatDeckLayout.hasAction(existing);
            Object.assign(existing, msg.key);
            updateSingleKeyUI(idx);
            if (MatDeckLayout.hasAction(existing) !== hadAction) requestRelayout();
          }
        }
        break;
      }
    case 'hardwareStats':
      updateHardwareHud(msg.stats);
      break;
    case 'layoutDump':
      wsSend({
        event: 'layoutDump',
        dump: layoutDump()
      });
      break;
    case 'reload':
      if (msg.force) {
        setTimeout(function () {
          return reloadWhenServerUp();
        }, 300);
        break;
      }
      if (msg.version) setTimeout(function () {
        return reloadWhenServerUp(function () {
          return markReloadedFor(msg.version, sessionStorageOrNull());
        });
      }, 300);
      break;
    case 'notify':
      showServerNotification(msg);
      break;
    case 'profileList':
      if (Array.isArray(msg.profiles)) {
        profileList = msg.profiles.filter(function (p) {
          return p && p.id;
        });
        if (msg.current) currentProfile = msg.current;
        var entry = profileList.find(function (p) {
          return p.id === currentProfile;
        });
        if (entry && entry.name) currentProfileName = entry.name;
        renderConnectionUI();
      }
      break;
    case 'deckConfig':
      deckConfig = sanitizeDeckConfig(msg);
      storageSet('matdeck.deckConfig', JSON.stringify(deckConfig));
      applyTema();
      requestRelayout();
      settle();
      break;
    default:
      break;
  }
}
var TEMP_HOT = 75;
function setBar(bar, pct, isHot) {
  var v = pct === null || pct === undefined || Number.isNaN(Number(pct)) ? 0 : clamp(Number(pct), 0, 100);
  bar.style.width = "".concat(v, "%");
  bar.classList.toggle('is-hot', !!isHot);
}
function updateHardwareHud(stats) {
  if (!stats) return;
  var hotMarks = stats.hot || {};
  if (stats.cpu) {
    var hot = typeof hotMarks.cpu === 'boolean' ? hotMarks.cpu : typeof stats.cpu.temp === 'number' && stats.cpu.temp >= TEMP_HOT;
    hudCpuVal.textContent = fmtPct(stats.cpu.usage);
    hudCpuTemp.textContent = fmtTemp(stats.cpu.temp);
    hudCpuTemp.classList.toggle('is-hot', hot);
    hudCpuTemp.classList.toggle('is-unknown', stats.cpu.temp === null || stats.cpu.temp === undefined);
    setBar(hudCpuBar, stats.cpu.usage, hot);
  }
  if (stats.gpu) {
    var gpuAvailable = stats.gpu.available !== false;
    hudGpuCard.classList.toggle('is-unavailable', !gpuAvailable);
    hudVramCard.classList.toggle('is-unavailable', !gpuAvailable);
    hudGpuCard.title = gpuAvailable ? '' : 'Nenhuma GPU monitorada neste PC';
    hudVramCard.title = gpuAvailable ? '' : 'Nenhuma GPU monitorada neste PC';
    if (gpuAvailable) {
      var _hot = typeof hotMarks.gpu === 'boolean' ? hotMarks.gpu : typeof stats.gpu.temp === 'number' && stats.gpu.temp >= TEMP_HOT;
      hudGpuVal.textContent = fmtPct(stats.gpu.usage);
      hudGpuTemp.textContent = fmtTemp(stats.gpu.temp);
      hudGpuTemp.classList.toggle('is-hot', _hot);
      hudGpuTemp.classList.toggle('is-unknown', stats.gpu.temp === null || stats.gpu.temp === undefined);
      setBar(hudGpuBar, stats.gpu.usage, _hot);
      hudVramVal.textContent = fmtGb(stats.gpu.vramUsedGB);
      hudVramPct.textContent = fmtPct(stats.gpu.vramPercent);
      setBar(hudVramBar, stats.gpu.vramPercent);
    } else {
      hudGpuVal.textContent = '--%';
      hudGpuTemp.textContent = '--°C';
      hudGpuTemp.classList.remove('is-hot');
      setBar(hudGpuBar, 0);
      hudVramVal.textContent = '-- GB';
      hudVramPct.textContent = '--%';
      setBar(hudVramBar, 0);
    }
  }
  if (stats.ram) {
    hudRamVal.textContent = fmtGb(stats.ram.usedGB);
    hudRamPct.textContent = fmtPct(stats.ram.percent);
    setBar(hudRamBar, stats.ram.percent);
    if (typeof stats.ram.freeGB === 'number') {
      hudRamCard.title = "".concat(stats.ram.freeGB.toFixed(1), " GB livres");
    }
  }
}
function cancelAllDrags() {
  for (var _i4 = 0, _arr = _toConsumableArray(activeDragCleanups); _i4 < _arr.length; _i4++) {
    var cleanup = _arr[_i4];
    cleanup();
  }
  activeDragCleanups.clear();
}
var gridRows = 3;
var gridCols = 5;
function spanOf(cfg) {
  var cols = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : gridCols;
  var rows = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : gridRows;
  if (!cfg) return {
    cols: 1,
    rows: 1
  };
  var c = Math.max(1, parseInt(cfg.colSpan, 10) || 1);
  var r = Math.max(1, parseInt(cfg.rowSpan, 10) || (cfg.tall && isSliderKey(cfg) ? 2 : 1));
  var col = cfg.index % cols;
  var row = Math.floor(cfg.index / cols);
  c = Math.min(c, cols - col);
  r = Math.min(r, rows - row);
  return {
    cols: c,
    rows: r
  };
}
function isTallKey(cfg) {
  if (!cfg || !isSliderKey(cfg) || isWideKey(cfg)) return false;
  var sp = spanOf(cfg);
  return sp.rows > 1 && sp.cols === 1;
}
var DECK_SKIN = 'v2';
var keyNodes = new Map();
var layoutRev = 0;
var lastLayout = null;
var hudWanted = false;
var currentPage = 0;
var FACE_IDS = ['mesa', 'tocando', 'sistema'];
var faceDocs = {};
var faceLayouts = {};
var facesEpoch = 0;
var shown = {
  tipo: 'perfil',
  id: '',
  n: 0
};
var relayoutPending = false;
function sanitizeDeckConfig(raw) {
  var value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch (e) {
      value = null;
    }
  }
  var v = value && _typeof(value) === 'object' ? value : {};
  var hours = v.temaHorarios && _typeof(v.temaHorarios) === 'object' ? v.temaHorarios : {};
  var temaHorarios = {};
  var _iterator2 = _createForOfIteratorHelper(THEMES),
    _step2;
  try {
    for (_iterator2.s(); !(_step2 = _iterator2.n()).done;) {
      var t = _step2.value;
      temaHorarios[t] = typeof hours[t] === 'string' && THEME_HOUR_RE.test(hours[t]) ? hours[t] : THEME_HOURS_DEFAULT[t];
    }
  } catch (err) {
    _iterator2.e(err);
  } finally {
    _iterator2.f();
  }
  return {
    perfilCelular: v.perfilCelular === 'em-fila' ? 'em-fila' : 'por-linha',
    tema: v.tema === 'auto' || THEMES.indexOf(v.tema) >= 0 ? v.tema : 'auto',
    temaHorarios: temaHorarios,
    paginas: DECK_PAGINAS.indexOf(v.paginas) >= 0 ? v.paginas : DECK_PAGINAS[0]
  };
}
var deckConfig = sanitizeDeckConfig(storageGet('matdeck.deckConfig'));
var FACE_WAIT_MS = 3000;
var DOT_W = 16;
var DOT_TAP_W = 44;
var NAME_TAP_H = 44;
var PAGE_KEY = 'matdeck.pagina';
var lastSentPage = '';
function sanitizePage(raw) {
  var v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch (e) {
      v = null;
    }
  }
  if (!v || _typeof(v) !== 'object' || typeof v.id !== 'string') return null;
  if (v.tipo === 'face' && FACE_IDS.indexOf(v.id) >= 0) return {
    tipo: 'face',
    id: v.id
  };
  if (v.tipo === 'perfil' && v.id) return {
    tipo: 'perfil',
    id: v.id
  };
  return null;
}
function pageKey(tipo, id) {
  return tipo + ':' + id;
}
var rememberedPage = sanitizePage(storageGet(PAGE_KEY));
var faceReserve = !!rememberedPage && rememberedPage.tipo === 'face' && deckConfig.paginas !== 'so-perfis';
var firstJump = !rememberedPage && deckConfig.paginas !== 'so-perfis';
if (faceReserve) {
  shown = {
    tipo: 'face',
    id: rememberedPage.id,
    n: 0
  };
  setTimeout(function () {
    faceReserve = false;
    applyTrack();
    renderDots();
    applyWall();
  }, FACE_WAIT_MS);
}
function measureStage() {
  var w = gridWrap.clientWidth;
  var h = gridWrap.clientHeight;
  return w > 0 && h > 0 ? {
    w: w,
    h: h,
    safe: previewSafe || readSafeInsets()
  } : null;
}
function stageViewport() {
  var vp = measureStage();
  if (!vp || pickViewportHeight({
    innerHeight: vp.h
  }, typeof screen !== 'undefined' ? screen : null) === null) return null;
  return vp;
}
function layoutDoc() {
  return {
    tipo: 'perfil',
    id: currentProfile,
    cols: gridCols,
    rows: gridRows,
    keys: keysData
  };
}
function placeRect(el, b, vpW) {
  var span = b.w > 1 || b.h > 1;
  if (el.classList.contains('key-span') !== span) el.classList.toggle('key-span', span);
  var x = b.x,
    larg = b.larg;
  if (!NO_GRID && el.classList.contains('key-tall')) {
    var narrow = Math.max(84, Math.round(larg * 0.58));
    x += Math.round((larg - narrow) / 2);
    larg = narrow;
  }
  var left = b.pagina * vpW + x;
  var radius = el._raio !== undefined ? el._raio + 'px' : MatDeckLayout.raio(larg, b.alt) + 'px';
  var rect = left + ',' + b.y + ',' + larg + ',' + b.alt + ',' + radius;
  if (el._rect === rect) return false;
  el._rect = rect;
  el.style.left = left + 'px';
  el.style.top = b.y + 'px';
  el.style.width = larg + 'px';
  el.style.height = b.alt + 'px';
  el.style.borderRadius = radius;
  return true;
}
function relayout(force) {
  var vp = stageViewport();
  var low = !vp;
  if (low) {
    if (lastLayout && lastLayout.rev === layoutRev && !lastLayout.low) return false;
    vp = measureStage();
    if (!vp) return false;
  }
  var classe = MatDeckLayout.classeDe(vp);
  var hudOn = hudWanted && /^tablet/.test(classe);
  if (hudOn) {
    var m = MatDeckLayout.metricas(classe, vp, 'perfil', DECK_SKIN);
    var hudRect = m.esq + ',' + m.topo + ',' + m.dir;
    if (hardwareHud._rect !== hudRect) {
      hardwareHud._rect = hudRect;
      hardwareHud.style.left = m.esq + 'px';
      hardwareHud.style.top = m.topo + 'px';
      hardwareHud.style.right = m.dir + 'px';
    }
  }
  if (hardwareHud.hasAttribute('hidden') === hudOn) setHidden(hardwareHud, !hudOn);
  var opts = {
    pele: DECK_SKIN,
    reservaTopo: hudOn ? hardwareHud.offsetHeight : 0,
    perfilCelular: deckConfig.perfilCelular,
    semFlexGap: NO_FLEX_GAP
  };
  var occupancy = [];
  var _iterator3 = _createForOfIteratorHelper(keysData),
    _step3;
  try {
    for (_iterator3.s(); !(_step3 = _iterator3.n()).done;) {
      var k = _step3.value;
      if (k && MatDeckLayout.hasAction(k)) occupancy.push(k.index);
    }
  } catch (err) {
    _iterator3.e(err);
  } finally {
    _iterator3.f();
  }
  var key = JSON.stringify([vp, opts, layoutRev, occupancy, facesKey()]);
  if (!force && lastLayout && lastLayout.key === key) return false;
  var res = MatDeckLayout.calcular(layoutDoc(), vp, opts);
  var faceRes = computeFaces(vp);
  if (low && (hasBadRect(res) || FACE_IDS.some(function (id) {
    return faceRes[id] && hasBadRect(faceRes[id]);
  }))) return false;
  var resized = false;
  var _iterator4 = _createForOfIteratorHelper(keyNodes),
    _step4;
  try {
    for (_iterator4.s(); !(_step4 = _iterator4.n()).done;) {
      var _step4$value = _slicedToArray(_step4.value, 2),
        id = _step4$value[0],
        el = _step4$value[1];
      var b = Object.prototype.hasOwnProperty.call(res.porId, id) ? res.porId[id] : null;
      if (!b) {
        if (!el.hasAttribute('hidden')) setHidden(el, true);
        continue;
      }
      if (el.hasAttribute('hidden')) {
        setHidden(el, false);
        resized = true;
      }
      var before = el._rect || '';
      if (placeRect(el, b, vp.w) && before.split(',').slice(2).join() !== el._rect.split(',').slice(2).join()) resized = true;
    }
  } catch (err) {
    _iterator4.e(err);
  } finally {
    _iterator4.f();
  }
  lastLayout = {
    res: res,
    vp: vp,
    key: key,
    rev: layoutRev,
    low: low
  };
  if (placeFaces(faceRes, vp)) resized = true;
  applySafeInsets(vp.safe);
  applyTrack();
  renderDots();
  if (res.classe !== lastHelloClasse) {
    var hello = helloPayload();
    if (wsSend(hello)) {
      lastHelloClasse = res.classe;
      noteHelloSent(hello);
    }
  }
  if (resized) requestAnimationFrame(fitAllIcons);
  if (PREVIEW && previewReady) postPreview('layout', previewLayout());
  return true;
}
function requestRelayout() {
  relayoutPending = true;
  flushRelayout();
}
function flushRelayout() {
  if (!relayoutPending || fingerOnDeck()) return;
  relayoutPending = false;
  relayout(false);
}
function fingerOnDeck() {
  var _iterator5 = _createForOfIteratorHelper(stagePointers),
    _step5;
  try {
    for (_iterator5.s(); !(_step5 = _iterator5.n()).done;) {
      var _step5$value = _slicedToArray(_step5.value, 2),
        id = _step5$value[0],
        target = _step5$value[1];
      if (!gridWrap.contains(target)) stagePointers.delete(id);
    }
  } catch (err) {
    _iterator5.e(err);
  } finally {
    _iterator5.f();
  }
  activePointers = stagePointers.size;
  if (activePointers > 0) return true;
  var _iterator6 = _createForOfIteratorHelper(keyNodes.values()),
    _step6;
  try {
    for (_iterator6.s(); !(_step6 = _iterator6.n()).done;) {
      var el = _step6.value;
      if (el.classList.contains('is-pressed') || el.classList.contains('is-dragging')) return true;
    }
  } catch (err) {
    _iterator6.e(err);
  } finally {
    _iterator6.f();
  }
  var _iterator7 = _createForOfIteratorHelper(FACE_IDS),
    _step7;
  try {
    for (_iterator7.s(); !(_step7 = _iterator7.n()).done;) {
      var _id2 = _step7.value;
      var entry = faceDocs[_id2];
      if (!entry) continue;
      var _iterator8 = _createForOfIteratorHelper(entry.nodes.values()),
        _step8;
      try {
        for (_iterator8.s(); !(_step8 = _iterator8.n()).done;) {
          var _el = _step8.value;
          if (_el.classList.contains('is-pressed') || _el.classList.contains('is-dragging')) return true;
        }
      } catch (err) {
        _iterator8.e(err);
      } finally {
        _iterator8.f();
      }
    }
  } catch (err) {
    _iterator7.e(err);
  } finally {
    _iterator7.f();
  }
  return false;
}
function faceHeld() {
  for (var _i5 = 0, _FACE_IDS = FACE_IDS; _i5 < _FACE_IDS.length; _i5++) {
    var id = _FACE_IDS[_i5];
    var entry = faceDocs[id];
    if (!entry) continue;
    var _iterator9 = _createForOfIteratorHelper(entry.nodes.values()),
      _step9;
    try {
      for (_iterator9.s(); !(_step9 = _iterator9.n()).done;) {
        var el = _step9.value;
        if (el._held) return true;
      }
    } catch (err) {
      _iterator9.e(err);
    } finally {
      _iterator9.f();
    }
  }
  return false;
}
function showPage(n) {
  var pages = lastLayout ? lastLayout.res.paginas.length : 1;
  var page = Math.max(0, Math.min(pages - 1, Math.floor(Number(n)) || 0));
  currentPage = page;
  shown = {
    tipo: 'perfil',
    id: currentProfile,
    n: page
  };
  applyTrack();
  renderDots();
  settle();
  return page;
}
function goTo(tipo, id, n) {
  var sec = sections().filter(function (s) {
    return s.tipo === tipo && (tipo === 'perfil' || s.id === id);
  })[0];
  if (!sec) return false;
  var page = Math.max(0, Math.min(sec.count - 1, Math.floor(Number(n)) || 0));
  if (sec.tipo === 'perfil') currentPage = page;
  shown = {
    tipo: sec.tipo,
    id: sec.id,
    n: page
  };
  applyTrack();
  renderDots();
  settle();
  return true;
}
function sections() {
  var mode = deckConfig.paginas;
  var faces = mode === 'so-perfis' ? [] : FACE_IDS.filter(function (id) {
    return faceDocs[id] && faceLayouts[id] || faceReserve && !faceDocs[id];
  });
  var out = [];
  var first = 0;
  var _iterator0 = _createForOfIteratorHelper(faces),
    _step0;
  try {
    for (_iterator0.s(); !(_step0 = _iterator0.n()).done;) {
      var id = _step0.value;
      var res = faceDocs[id] && faceLayouts[id] ? faceLayouts[id] : null;
      var count = res ? Math.max(1, res.paginas.length) : 1;
      out.push({
        tipo: 'face',
        id: id,
        first: first,
        count: count,
        res: res || (lastLayout ? lastLayout.res : null)
      });
      first += count;
    }
  } catch (err) {
    _iterator0.e(err);
  } finally {
    _iterator0.f();
  }
  if (mode !== 'so-faces' || !faces.length) {
    out.push({
      tipo: 'perfil',
      id: currentProfile,
      first: first,
      count: lastLayout ? Math.max(1, lastLayout.res.paginas.length) : 1,
      res: lastLayout ? lastLayout.res : null
    });
  }
  return out;
}
function railOf(sec) {
  return sec.tipo === 'perfil' ? gridEl : document.getElementById('face-' + sec.id);
}
function locate(secs) {
  var cur = null;
  var _iterator1 = _createForOfIteratorHelper(secs),
    _step1;
  try {
    for (_iterator1.s(); !(_step1 = _iterator1.n()).done;) {
      var s = _step1.value;
      if (s.tipo === shown.tipo && (s.tipo === 'perfil' || s.id === shown.id)) cur = s;
    }
  } catch (err) {
    _iterator1.e(err);
  } finally {
    _iterator1.f();
  }
  if (!cur) cur = secs.filter(function (s) {
    return s.tipo === 'perfil';
  })[0] || secs[0];
  var raw = cur.tipo === 'perfil' ? currentPage : shown.n;
  return {
    cur: cur,
    n: Math.max(0, Math.min(cur.count - 1, Math.floor(Number(raw)) || 0))
  };
}
function pageList(secs) {
  var out = [];
  var _iterator10 = _createForOfIteratorHelper(secs),
    _step10;
  try {
    for (_iterator10.s(); !(_step10 = _iterator10.n()).done;) {
      var s = _step10.value;
      for (var n = 0; n < s.count; n++) out.push({
        tipo: s.tipo,
        id: s.id,
        n: n
      });
    }
  } catch (err) {
    _iterator10.e(err);
  } finally {
    _iterator10.f();
  }
  return out;
}
function dotsTappable(secs) {
  return !!lastLayout && secs.some(function (s) {
    return s.tipo === 'face';
  }) && !MatDeckLayout.celular(lastLayout.res.classe);
}
function applyTrack() {
  var secs = sections();
  var perfilCount = lastLayout ? Math.max(1, lastLayout.res.paginas.length) : 1;
  currentPage = Math.max(0, Math.min(perfilCount - 1, Math.floor(Number(currentPage)) || 0));
  var loc = locate(secs);
  var cur = loc.cur;
  var n = loc.n;
  if (shown.tipo !== cur.tipo || shown.id !== cur.id || shown.n !== n) shown = {
    tipo: cur.tipo,
    id: cur.id,
    n: n
  };
  var w = lastLayout ? lastLayout.vp.w : 0;
  var at = cur.first + n;
  var hasPerfil = false;
  var _iterator11 = _createForOfIteratorHelper(secs),
    _step11;
  try {
    for (_iterator11.s(); !(_step11 = _iterator11.n()).done;) {
      var s = _step11.value;
      var el = railOf(s);
      if (!el) continue;
      var left = (s.first - at) * w + 'px';
      if (el.style.left !== left) el.style.left = left;
      if (el.hasAttribute('hidden')) setHidden(el, false);
      if (s.tipo === 'perfil') hasPerfil = true;
    }
  } catch (err) {
    _iterator11.e(err);
  } finally {
    _iterator11.f();
  }
  if (!hasPerfil && !gridEl.hasAttribute('hidden')) setHidden(gridEl, true);
  var _iterator12 = _createForOfIteratorHelper(FACE_IDS),
    _step12;
  try {
    var _loop = function _loop() {
      var id = _step12.value;
      var el = document.getElementById('face-' + id);
      if (el && !secs.some(function (s) {
        return s.tipo === 'face' && s.id === id;
      }) && !el.hasAttribute('hidden')) setHidden(el, true);
    };
    for (_iterator12.s(); !(_step12 = _iterator12.n()).done;) {
      _loop();
    }
  } catch (err) {
    _iterator12.e(err);
  } finally {
    _iterator12.f();
  }
  var away = cur.tipo !== 'perfil';
  if (hardwareHud.classList.contains('is-away') !== away) hardwareHud.classList.toggle('is-away', away);
  if (lastLayout && cur.res) placeFootStrip(cur.res, lastLayout.vp);
  return cur;
}
function renderDots() {
  var secs = sections();
  var list = pageList(secs);
  var faces = secs.some(function (s) {
    return s.tipo === 'face';
  });
  var show = list.length > 1;
  if (dotsEl.hasAttribute('hidden') === show) setHidden(dotsEl, !show);
  var tap = faces && dotsTappable(secs);
  if (dotsEl.classList.contains('is-tap') !== tap) dotsEl.classList.toggle('is-tap', tap);
  if (!show) return;
  var loc = locate(secs);
  var dots = dotsEl.childNodes;
  while (dots.length > list.length) dots[dots.length - 1].remove();
  while (dots.length < list.length) {
    var dot = document.createElement('span');
    dot.className = 'deck-dot';
    dotsEl.appendChild(dot);
  }
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    var _dot = dots[i];
    var on = p.tipo === loc.cur.tipo && p.id === loc.cur.id && p.n === loc.n;
    var cont = faces && p.n > 0;
    var alert = cont && p.tipo === 'face' && faceAlert(p.id, p.n);
    if (_dot.classList.contains('is-current') !== on) _dot.classList.toggle('is-current', on);
    if (_dot.classList.contains('is-cont') !== cont) _dot.classList.toggle('is-cont', cont);
    if (_dot.classList.contains('is-alert') !== alert) _dot.classList.toggle('is-alert', alert);
    _dot._to = p;
  }
}
function faceAlert(faceId, n) {
  var entry = faceDocs[faceId];
  var res = faceLayouts[faceId];
  if (!entry || !res) return false;
  for (var _i6 = 0, _Object$keys3 = Object.keys(res.porId); _i6 < _Object$keys3.length; _i6++) {
    var uid = _Object$keys3[_i6];
    var bloco = entry.blocos.get(uid);
    var key = entry.keys.get(uid);
    if (res.porId[uid].pagina === n && bloco && bloco.tipo === 'contexto' && key && key.ctx && key.ctx.estado === 'alerta') return true;
  }
  return false;
}
dotsEl.addEventListener('click', function (e) {
  if (!dotsEl.classList.contains('is-tap')) return;
  var dot = e.target && e.target.closest && e.target.closest('.deck-dot');
  if (dot && dot._to) goTo(dot._to.tipo, dot._to.id, dot._to.n);
});
function settle(resend) {
  applyWall();
  if (!FACE_IDS.some(function (id) {
    return faceDocs[id];
  })) return;
  var secs = sections();
  var cur = locate(secs).cur;
  if (cur.tipo === 'perfil' && !cur.id) return;
  var live = secs.some(function (s) {
    return s.tipo === 'face';
  });
  if (live) storageSet(PAGE_KEY, JSON.stringify({
    tipo: cur.tipo,
    id: cur.id
  }));else if (resend || lastSentPage.indexOf('face:') !== 0) return;
  var key = pageKey(cur.tipo, cur.id);
  if (!resend && key === lastSentPage) return;
  if (wsSend({
    event: 'pageVisible',
    tipo: cur.tipo,
    id: cur.id
  })) lastSentPage = key;
}
function placeFootStrip(res, vp) {
  var m = res.metricas;
  var top = vp.h - m.base;
  var h = m.base - m.safe.b;
  placeBox(dotsEl, m.esq, top, m.w, h);
  var ringW = MatDeckLayout.celular(res.classe) ? 56 : 88;
  placeBox(connDot, m.safe.l, top, ringW, h, {
    borderLeftWidth: m.esq - m.safe.l + 'px'
  });
  var secs = sections();
  var pages = pageList(secs).length;
  var beside = pages > 1;
  var left = beside ? Math.round(m.esq + m.w / 2 + pages * (dotsTappable(secs) ? DOT_TAP_W : DOT_W) / 2 + 8) : m.safe.l + ringW;
  var right = beside ? m.esq + m.w : vp.w - m.safe.r - ringW;
  var tap = profileNameTappable(secs);
  var grow = tap && MatDeckLayout.celular(res.classe) ? Math.max(0, Math.min(NAME_TAP_H - h, top - lowestKeyBottom(res, locate(secs).n, left, right))) : 0;
  placeBox(profileNameEl, left, top - grow, Math.max(0, right - left), h + grow, {
    lineHeight: h + 'px',
    paddingTop: grow + 'px'
  });
  if (profileNameEl.classList.contains('is-beside') !== beside) profileNameEl.classList.toggle('is-beside', beside);
  if (profileNameEl.classList.contains('is-tap') !== tap) profileNameEl.classList.toggle('is-tap', tap);
  if (profileNameEl.getAttribute('aria-disabled') !== (tap ? 'false' : 'true')) profileNameEl.setAttribute('aria-disabled', tap ? 'false' : 'true');
  if (profileNameEl.getAttribute('tabindex') !== (tap ? '0' : '-1')) profileNameEl.setAttribute('tabindex', tap ? '0' : '-1');
}
function lowestKeyBottom(res, n, left, right) {
  var bottom = 0;
  for (var _i7 = 0, _Object$keys4 = Object.keys(res.porId); _i7 < _Object$keys4.length; _i7++) {
    var id = _Object$keys4[_i7];
    var b = res.porId[id];
    if (b.pagina === n && b.x < right && b.x + b.larg > left) bottom = Math.max(bottom, b.y + b.alt);
  }
  return bottom;
}
function profileNameTappable(secs) {
  return secs.some(function (s) {
    return s.tipo === 'face';
  }) && locate(secs).cur.tipo === 'perfil';
}
function placeBox(el, left, top, width, height, extra) {
  var rect = left + ',' + top + ',' + width + ',' + height + (extra ? ',' + JSON.stringify(extra) : '');
  if (el._rect === rect) return;
  el._rect = rect;
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  el.style.width = width + 'px';
  el.style.height = height + 'px';
  if (extra) for (var _i8 = 0, _Object$keys5 = Object.keys(extra); _i8 < _Object$keys5.length; _i8++) {
    var k = _Object$keys5[_i8];
    el.style[k] = extra[k];
  }
}
function facesKey() {
  return FACE_IDS.map(function (id) {
    return faceDocs[id] ? faceDocs[id].epoch + ':' + faceDocs[id].geo : '-';
  }).join('|') + '|' + deckConfig.paginas + (PREVIEW && previewAdjust ? '|' + JSON.stringify(previewAdjust) : '');
}
function hasBadRect(res) {
  return Object.keys(res.porId).some(function (id) {
    return !(res.porId[id].larg > 0 && res.porId[id].alt > 0);
  });
}
function computeFaces(vp) {
  var out = {};
  var _iterator13 = _createForOfIteratorHelper(FACE_IDS),
    _step13;
  try {
    for (_iterator13.s(); !(_step13 = _iterator13.n()).done;) {
      var id = _step13.value;
      var entry = faceDocs[id];
      if (!entry) continue;
      try {
        out[id] = MatDeckLayout.calcular(Object.assign({}, entry.msg, {
          tipo: 'face'
        }), vp, {
          pele: DECK_SKIN,
          ajustes: PREVIEW && previewAdjust ? previewAdjust : entry.msg.ajuste
        });
      } catch (e) {
        console.error('Face ' + id + ' sem layout:', e);
      }
    }
  } catch (err) {
    _iterator13.e(err);
  } finally {
    _iterator13.f();
  }
  return out;
}
function placeFaces(faceRes, vp) {
  faceLayouts = faceRes;
  var resized = false;
  var _iterator14 = _createForOfIteratorHelper(FACE_IDS),
    _step14;
  try {
    for (_iterator14.s(); !(_step14 = _iterator14.n()).done;) {
      var id = _step14.value;
      var entry = faceDocs[id];
      var res = faceRes[id];
      if (!entry || !res) continue;
      var _iterator15 = _createForOfIteratorHelper(entry.nodes),
        _step15;
      try {
        for (_iterator15.s(); !(_step15 = _iterator15.n()).done;) {
          var _step15$value = _slicedToArray(_step15.value, 2),
            uid = _step15$value[0],
            el = _step15$value[1];
          var b = Object.prototype.hasOwnProperty.call(res.porId, uid) ? res.porId[uid] : null;
          if (!b) {
            if (!el.hasAttribute('hidden')) setHidden(el, true);
            continue;
          }
          if (el.hasAttribute('hidden')) {
            setHidden(el, false);
            resized = true;
          }
          var before = el._rect || '';
          if (placeRect(el, b, vp.w) && before.split(',').slice(2).join() !== el._rect.split(',').slice(2).join()) resized = true;
          var drawn = b.larg + 'x' + b.alt + '|' + res.classe + '|' + (res.grade && res.grade.folga ? 'f' : '');
          if (el._drawn !== drawn) {
            el._drawn = drawn;
            updateFaceBlock(id, uid);
          }
        }
      } catch (err) {
        _iterator15.e(err);
      } finally {
        _iterator15.f();
      }
    }
  } catch (err) {
    _iterator14.e(err);
  } finally {
    _iterator14.f();
  }
  return resized;
}
function applyFace(msg) {
  if (!msg || _typeof(msg) !== 'object' || FACE_IDS.indexOf(msg.id) < 0 || !Array.isArray(msg.keys)) return;
  var id = msg.id;
  var face;
  try {
    face = MatDeckLayout.faceDeDoc(Object.assign({}, msg, {
      tipo: 'face'
    }));
  } catch (e) {
    return;
  }
  if (faceClockTimer === null) scheduleFaceClock();
  var blocos = new Map();
  var _iterator16 = _createForOfIteratorHelper(face.blocos),
    _step16;
  try {
    for (_iterator16.s(); !(_step16 = _iterator16.n()).done;) {
      var _b2 = _step16.value;
      blocos.set(_b2.id, _b2);
    }
  } catch (err) {
    _iterator16.e(err);
  } finally {
    _iterator16.f();
  }
  var keys = new Map();
  var _iterator17 = _createForOfIteratorHelper(msg.keys),
    _step17;
  try {
    for (_iterator17.s(); !(_step17 = _iterator17.n()).done;) {
      var k = _step17.value;
      if (k && _typeof(k) === 'object' && typeof k.uid === 'string' && !keys.has(k.uid)) keys.set(k.uid, k);
    }
  } catch (err) {
    _iterator17.e(err);
  } finally {
    _iterator17.f();
  }
  var shape = [msg.rows, msg.cols].concat(face.blocos.map(function (b) {
    return b.id + ':' + b.tipo;
  })).join('|');
  var geo = JSON.stringify([face, msg.ajuste === undefined ? null : msg.ajuste]);
  var rail = document.getElementById('face-' + id);
  var prev = faceDocs[id];
  if (prev && rail && prev.shape === shape) {
    var moved = prev.geo !== geo;
    prev.msg = msg;
    prev.keys = keys;
    prev.blocos = blocos;
    prev.geo = geo;
    var _iterator18 = _createForOfIteratorHelper(prev.nodes.keys()),
      _step18;
    try {
      for (_iterator18.s(); !(_step18 = _iterator18.n()).done;) {
        var uid = _step18.value;
        updateFaceBlock(id, uid);
      }
    } catch (err) {
      _iterator18.e(err);
    } finally {
      _iterator18.f();
    }
    if (moved) requestRelayout();
    afterFace(id);
    return;
  }
  if (prev) {
    var _iterator19 = _createForOfIteratorHelper(prev.nodes.values()),
      _step19;
    try {
      for (_iterator19.s(); !(_step19 = _iterator19.n()).done;) {
        var old = _step19.value;
        if (old._abort) old._abort();
      }
    } catch (err) {
      _iterator19.e(err);
    } finally {
      _iterator19.f();
    }
  }
  var nodes = new Map();
  facesEpoch++;
  faceDocs[id] = {
    msg: msg,
    nodes: nodes,
    keys: keys,
    blocos: blocos,
    shape: shape,
    geo: geo,
    epoch: facesEpoch
  };
  if (rail) {
    rail.innerHTML = '';
    var _iterator20 = _createForOfIteratorHelper(face.blocos),
      _step20;
    try {
      for (_iterator20.s(); !(_step20 = _iterator20.n()).done;) {
        var b = _step20.value;
        var el = createFaceBlock(id, b);
        rail.appendChild(el);
        nodes.set(b.id, el);
      }
    } catch (err) {
      _iterator20.e(err);
    } finally {
      _iterator20.f();
    }
  }
  var _iterator21 = _createForOfIteratorHelper(nodes.keys()),
    _step21;
  try {
    for (_iterator21.s(); !(_step21 = _iterator21.n()).done;) {
      var _uid = _step21.value;
      updateFaceBlock(id, _uid);
    }
  } catch (err) {
    _iterator21.e(err);
  } finally {
    _iterator21.f();
  }
  relayout(true);
  afterFace(id);
}
function afterFace(id) {
  if (firstJump && id === 'mesa') {
    firstJump = false;
    var secs = sections();
    var loc = locate(secs);
    if (loc.cur.tipo === 'perfil' && loc.n === 0 && secs.some(function (s) {
      return s.tipo === 'face' && s.id === 'mesa';
    }) && goTo('face', 'mesa', 0)) return;
  }
  renderDots();
  settle();
}
function createFaceBlock(faceId, bloco) {
  var el = document.createElement('div');
  el.className = 'deck-key face-block';
  el.id = 'face-' + faceId + '-' + bloco.id;
  el.setAttribute('data-uid', bloco.id);
  el.setAttribute('data-tipo', bloco.tipo);
  attachFaceInteraction(el, faceId, bloco.id);
  return el;
}
function faceCtx(faceId) {
  var res = faceLayouts[faceId];
  return {
    face: faceId,
    classe: res ? res.classe : '',
    cel: res ? MatDeckLayout.celular(res.classe) : false,
    tema: document.documentElement.getAttribute('data-tema') || 'noite',
    agora: Date.now(),
    icones: null,
    grade: res ? res.grade : null,
    layout: MatDeckLayout
  };
}
function updateFaceBlock(faceId, uid) {
  var entry = faceDocs[faceId];
  var el = entry && entry.nodes.get(uid);
  var key = entry && entry.keys.get(uid);
  if (!el || !key) return;
  if (el.classList.contains('is-dragging')) return;
  var res = faceLayouts[faceId];
  var placed = res && Object.prototype.hasOwnProperty.call(res.porId, uid) ? res.porId[uid] : null;
  if (!placed) return;
  var b = placed;
  var r = MatDeckFaces.render(Object.assign({}, b, {
    key: key,
    held: !!el._held
  }), {
    x: b.x,
    y: b.y,
    w: b.larg,
    h: b.alt
  }, faceCtx(faceId));
  var cls = 'deck-key face-block ' + r.cls + (el.classList.contains('is-pressed') ? ' is-pressed' : '') + (el.classList.contains('key-span') ? ' key-span' : '');
  if (el._cls !== cls) {
    el._cls = cls;
    el.className = cls;
  }
  var tap = r.tap || '';
  if (el._tap !== tap) {
    el._tap = tap;
    if (tap) {
      el.setAttribute('data-tap', tap);
      el.setAttribute('role', 'button');
    } else {
      el.removeAttribute('data-tap');
      el.removeAttribute('role');
    }
  }
  var label = typeof key.title === 'string' ? key.title : '';
  if (el._label !== label) {
    el._label = label;
    if (label) el.setAttribute('aria-label', label);else el.removeAttribute('aria-label');
  }
  if (el._raio !== r.raio) {
    el._raio = r.raio;
    if (lastLayout) {
      el._rect = null;
      placeRect(el, placed, lastLayout.vp.w);
    }
  }
  el._volShown = undefined;
  patchHtml(el, r.html);
}
var FACE_KEY_FIXED = ['uid', 'index', 'baseIndex', 'actionId', 'colSpan', 'rowSpan', '__proto__'];
function applyFaceUpdate(msg) {
  var id = msg.profile.slice(5);
  var entry = FACE_IDS.indexOf(id) >= 0 ? faceDocs[id] : null;
  var fields = msg.key;
  if (!entry || !fields || _typeof(fields) !== 'object' || Array.isArray(fields)) return;
  var uid = null;
  if (typeof msg.uid === 'string') uid = msg.uid;else if (typeof msg.keyIndex === 'number') {
    var _iterator22 = _createForOfIteratorHelper(entry.keys),
      _step22;
    try {
      for (_iterator22.s(); !(_step22 = _iterator22.n()).done;) {
        var _step22$value = _slicedToArray(_step22.value, 2),
          u = _step22$value[0],
          k = _step22$value[1];
        if (k.index === msg.keyIndex) {
          uid = u;
          break;
        }
      }
    } catch (err) {
      _iterator22.e(err);
    } finally {
      _iterator22.f();
    }
  }
  var key = uid === null ? null : entry.keys.get(uid);
  if (!key) return;
  for (var _i9 = 0, _Object$keys6 = Object.keys(fields); _i9 < _Object$keys6.length; _i9++) {
    var f = _Object$keys6[_i9];
    if (FACE_KEY_FIXED.indexOf(f) < 0) key[f] = fields[f];
  }
  updateFaceBlock(id, uid);
  var bloco = entry.blocos.get(uid);
  if (bloco && bloco.tipo === 'contexto') renderDots();
}
var faceClockTimer = null;
function redrawFaceClocks() {
  var _iterator23 = _createForOfIteratorHelper(FACE_IDS),
    _step23;
  try {
    for (_iterator23.s(); !(_step23 = _iterator23.n()).done;) {
      var id = _step23.value;
      var entry = faceDocs[id];
      if (!entry) continue;
      var _iterator24 = _createForOfIteratorHelper(entry.nodes),
        _step24;
      try {
        for (_iterator24.s(); !(_step24 = _iterator24.n()).done;) {
          var _step24$value = _slicedToArray(_step24.value, 2),
            uid = _step24$value[0],
            el = _step24$value[1];
          if (el.getAttribute('data-tipo') === 'hora') updateFaceBlock(id, uid);
        }
      } catch (err) {
        _iterator24.e(err);
      } finally {
        _iterator24.f();
      }
    }
  } catch (err) {
    _iterator23.e(err);
  } finally {
    _iterator23.f();
  }
}
function scheduleFaceClock() {
  clearTimeout(faceClockTimer);
  var t = new Date();
  faceClockTimer = setTimeout(tickFaceClock, Math.max(1, 60000 - t.getSeconds() * 1000 - t.getMilliseconds()));
}
function tickFaceClock() {
  redrawFaceClocks();
  scheduleFaceClock();
}
var FACE_TAP_ACTIONS = {
  prev: 'prev',
  pause: 'play_pause',
  next: 'next'
};
function attachFaceInteraction(el, faceId, uid) {
  var tapName = '';
  var pointerDown = false;
  var holdActive = false;
  var heldIndex = null;
  var dragging = false;
  var dragAxis = null;
  var activePointerId = null;
  var startX = 0;
  var startY = 0;
  var lastSentAt = 0;
  var pendingValue = null;
  var throttleTimer = null;
  var lastShown = 0;
  var painted = false;
  var keyOf = function keyOf() {
    var e = faceDocs[faceId];
    return e && e.nodes.get(uid) === el ? e.keys.get(uid) : null;
  };
  var baseIndex = function baseIndex(key) {
    return key.baseIndex !== undefined ? key.baseIndex : key.index;
  };
  var noConnection = function noConnection() {
    return toast('Sem conexão com o servidor.', {
      type: 'error',
      duration: 2500
    });
  };
  var setHeld = function setHeld(on) {
    if (!!el._held === on) return;
    el._held = on;
    updateFaceBlock(faceId, uid);
  };
  var flushVolume = function flushVolume() {
    throttleTimer = null;
    if (pendingValue === null) return;
    var key = keyOf();
    lastSentAt = Date.now();
    if (key) wsSend({
      event: 'setVolume',
      app: sliderAppOf(key),
      value: pendingValue
    });
    pendingValue = null;
  };
  var sendVolume = function sendVolume(percent, force) {
    pendingValue = percent;
    var elapsed = Date.now() - lastSentAt;
    if (force || elapsed >= VOLUME_THROTTLE_MS) {
      if (throttleTimer) {
        clearTimeout(throttleTimer);
        throttleTimer = null;
      }
      flushVolume();
    } else if (!throttleTimer) {
      throttleTimer = setTimeout(flushVolume, VOLUME_THROTTLE_MS - elapsed);
    }
  };
  var paintVolume = function paintVolume(percent) {
    lastShown = percent;
    el._volShown = percent;
    painted = true;
    var fill = el.querySelector('.vfill');
    var num = el.querySelector('.vnum');
    if (fill) fill.style.width = percent + '%';
    if (num) num.textContent = percent + ' %';
  };
  var percentFromX = function percentFromX(clientX) {
    var rect = el.getBoundingClientRect();
    if (!rect.width) return lastShown;
    return clamp(Math.round((clientX - rect.left) / rect.width * 100), 0, 100);
  };
  var releaseHold = function releaseHold() {
    if (!holdActive) return;
    holdActive = false;
    if (heldIndex !== null) sendKeyEvent('keyUp', heldIndex, 'face:' + faceId);
    heldIndex = null;
    setHeld(false);
  };
  var cleanup = function cleanup() {
    pointerDown = false;
    activePointerId = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onCancel);
    el.classList.remove('is-pressed', 'is-dragging');
    activeDragCleanups.delete(abort);
    el._abort = null;
    if (painted) {
      painted = false;
      el._html = null;
    }
  };
  var abort = function abort() {
    releaseHold();
    cleanup();
  };
  var isVolumeDrag = function isVolumeDrag() {
    return tapName === 'vol' && dragAxis === 'x';
  };
  var onMove = function onMove(e) {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    if (holdActive) {
      e.preventDefault();
      return;
    }
    var dx = Math.abs(e.clientX - startX);
    var dy = Math.abs(e.clientY - startY);
    if (!dragging) {
      if (Math.max(dx, dy) <= DRAG_THRESHOLD_PX) return;
      dragging = true;
      dragAxis = dx > dy ? 'x' : 'y';
    }
    if (!isVolumeDrag()) return;
    el.classList.add('is-dragging');
    var percent = percentFromX(e.clientX);
    paintVolume(percent);
    sendVolume(percent, false);
    e.preventDefault();
  };
  var tapVolume = function tapVolume(clientX, key) {
    var rect = el.getBoundingClientRect();
    var current = el._volShown !== undefined ? el._volShown : typeof key.sliderValue === 'number' ? key.sliderValue : 80;
    var next = clamp(Math.round(current) + (clientX < rect.left + rect.width / 2 ? -5 : 5), 0, 100);
    lastShown = next;
    paintVolume(next);
    sendVolume(next, true);
  };
  var dispatchTap = function dispatchTap(e) {
    var key = keyOf();
    if (!key || !tapName) return;
    if (tapName.indexOf('face:') === 0) {
      goTo('face', tapName.slice(5), 0);
      return;
    }
    if (tapName === 'vol') {
      tapVolume(e.clientX, key);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(FACE_TAP_ACTIONS, tapName)) {
      var prefix = String(key.actionId || '').split(':')[0];
      if (/^[a-z]+$/.test(prefix) && !wsSend({
        event: 'action',
        actionId: prefix + ':' + FACE_TAP_ACTIONS[tapName]
      })) noConnection();
      return;
    }
    var part = /^part:[A-Za-z]+$/.test(tapName) ? tapName.slice(5) : undefined;
    if (!sendKeyEvent('keyDown', baseIndex(key), 'face:' + faceId, part)) {
      noConnection();
      return;
    }
    sendKeyEvent('keyUp', baseIndex(key), 'face:' + faceId, part);
  };
  var onUp = function onUp(e) {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    var wasDragging = dragging;
    var wasVolume = isVolumeDrag();
    cleanup();
    if (holdActive) {
      releaseHold();
      return;
    }
    if (wasDragging) {
      if (wasVolume) sendVolume(lastShown, true);
      return;
    }
    dispatchTap(e);
  };
  var onCancel = function onCancel() {
    if (!pointerDown) return;
    var wasVolume = dragging && isVolumeDrag();
    cleanup();
    releaseHold();
    if (wasVolume) sendVolume(lastShown, true);
  };
  el.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (pointerDown) return;
    var hit = null;
    for (var n = e.target; n && n !== el; n = n.parentNode) {
      if (n.nodeType === 1 && n.hasAttribute('data-tap')) {
        hit = n;
        break;
      }
    }
    tapName = hit ? hit.getAttribute('data-tap') : el.getAttribute('data-tap') || '';
    if (!tapName || !keyOf()) return;
    pointerDown = true;
    dragging = false;
    dragAxis = null;
    startX = e.clientX;
    startY = e.clientY;
    activePointerId = e.pointerId;
    var key = keyOf();
    lastShown = el._volShown !== undefined ? el._volShown : typeof key.sliderValue === 'number' ? Math.round(key.sliderValue) : 80;
    el.classList.add('is-pressed');
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) {}
    window.addEventListener('pointermove', onMove, {
      passive: false
    });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    activeDragCleanups.add(abort);
    el._abort = abort;
    e.preventDefault();
    if (tapName === 'falar') {
      if (sendKeyEvent('keyDown', baseIndex(key), 'face:' + faceId)) {
        holdActive = true;
        heldIndex = baseIndex(key);
        setHeld(true);
      } else noConnection();
    }
  });
  el.addEventListener('contextmenu', function (e) {
    return e.preventDefault();
  });
}
function applySafeInsets(s) {
  var st = document.documentElement.style;
  for (var _i0 = 0, _arr2 = [['--safe-t', s.t], ['--safe-r', s.r], ['--safe-b', s.b], ['--safe-l', s.l]]; _i0 < _arr2.length; _i0++) {
    var _arr2$_i = _slicedToArray(_arr2[_i0], 2),
      name = _arr2$_i[0],
      v = _arr2$_i[1];
    if (st.getPropertyValue(name) !== v + 'px') st.setProperty(name, v + 'px');
  }
}
function renderGrid() {
  var rows = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 3;
  var cols = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 5;
  cancelAllDrags();
  gridEl.innerHTML = '';
  gridRows = rows;
  gridCols = cols;
  keyNodes = new Map();
  var _iterator25 = _createForOfIteratorHelper(MatDeckLayout.literalCells(layoutDoc())),
    _step25;
  try {
    for (_iterator25.s(); !(_step25 = _iterator25.n()).done;) {
      var cell = _step25.value;
      var el = createKeyElement(cell.key);
      gridEl.appendChild(el);
      keyNodes.set(cell.id, el);
    }
  } catch (err) {
    _iterator25.e(err);
  } finally {
    _iterator25.f();
  }
  layoutRev++;
  relayout(true);
}
function keyShape(cfg, unavailable) {
  var sp = spanOf(cfg);
  var nd = unavailable === undefined ? cfg.badge === 'n/d' : unavailable;
  var slider = isSliderKey(cfg) ? (isWideKey(cfg) ? 'w' : isTallKey(cfg) ? 't' : 's') + ':' + sliderAppOf(cfg) + (nd ? ':nd' : '') : '';
  return [cfg.index, sp.cols, sp.rows, cfg.actionId || '', slider, isStatKey(cfg) ? cfg.statMode || '-' : ''].join('|');
}
function sameKeyShapes(oldKeys, newKeys, oldShapeOf) {
  var shapes = function shapes(keys, shapeOf) {
    return keys.filter(Boolean).map(function (k) {
      return shapeOf(k);
    }).sort().join('\n');
  };
  return shapes(oldKeys, oldShapeOf || keyShape) === shapes(newKeys, keyShape);
}
function syncKeysInPlace(nextKeys) {
  var byIndex = new Map();
  var _iterator26 = _createForOfIteratorHelper(keysData),
    _step26;
  try {
    for (_iterator26.s(); !(_step26 = _iterator26.n()).done;) {
      var k = _step26.value;
      if (k) byIndex.set(k.index, k);
    }
  } catch (err) {
    _iterator26.e(err);
  } finally {
    _iterator26.f();
  }
  var _iterator27 = _createForOfIteratorHelper(nextKeys),
    _step27;
  try {
    for (_iterator27.s(); !(_step27 = _iterator27.n()).done;) {
      var nk = _step27.value;
      if (!nk) continue;
      var cur = byIndex.get(nk.index);
      if (!cur) continue;
      for (var _i1 = 0, _Object$keys7 = Object.keys(cur); _i1 < _Object$keys7.length; _i1++) {
        var f = _Object$keys7[_i1];
        if (!(f in nk)) delete cur[f];
      }
      Object.assign(cur, nk);
      updateSingleKeyUI(nk.index);
    }
  } catch (err) {
    _iterator27.e(err);
  } finally {
    _iterator27.f();
  }
}
function renderSkeletonGrid() {
  var rows = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 3;
  var cols = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 5;
  gridEl.innerHTML = '';
  gridRows = rows;
  gridCols = cols;
  keyNodes = new Map();
  var _iterator28 = _createForOfIteratorHelper(MatDeckLayout.literalCells({
      tipo: 'perfil',
      cols: cols,
      rows: rows,
      keys: []
    })),
    _step28;
  try {
    for (_iterator28.s(); !(_step28 = _iterator28.n()).done;) {
      var cell = _step28.value;
      var el = document.createElement('div');
      el.className = 'deck-key deck-key-skeleton';
      el.setAttribute('aria-hidden', 'true');
      gridEl.appendChild(el);
      keyNodes.set(cell.id, el);
    }
  } catch (err) {
    _iterator28.e(err);
  } finally {
    _iterator28.f();
  }
  layoutRev++;
  relayout(true);
}
function isKeyMuted(cfg) {
  return cfg.bgColor === '#DC2626' || cfg.badge === 'MUDO' || cfg.badge === 'MUTADO' || cfg.title && cfg.title.toUpperCase().includes('MUTADO');
}
function keyColors(cfg) {
  var free = !isKeyMuted(cfg) && !cfg.active;
  var own = function own(value, neutral) {
    return free && value && String(value).toUpperCase() !== neutral ? String(value) : '';
  };
  var bg = own(cfg.bgColor, '#1C1D25');
  var title = own(cfg.titleColor, '#FFFFFF');
  if (!bg && ['#9CA3AF', '#4B5563'].indexOf(title.toUpperCase()) !== -1) title = 'var(--k-text-2)';
  return {
    bg: bg,
    border: own(cfg.borderColor, '#2D303E'),
    title: title
  };
}
function isHoldKey(cfg) {
  return /^(discord:ptt|ts:ptt|ts:whisper|data:talk)$/.test(String(cfg && cfg.actionId || ''));
}
function isSliderKey(cfg) {
  return !!(cfg.isSlider || cfg.actionId && (cfg.actionId.startsWith('vol_slider:') || cfg.actionId === 'spotify:mixer'));
}
function isWideKey(cfg) {
  return !!cfg && isSliderKey(cfg) && (cfg.sliderDir === 'h' || cfg.actionId === 'spotify:mixer');
}
function isDarkColor(hex) {
  var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return false;
  var n = parseInt(m[1], 16);
  var r = n >> 16 & 255,
    g = n >> 8 & 255,
    b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}
function isStatKey(cfg) {
  return !!(cfg && (cfg.actionId && (cfg.actionId.startsWith('stats:') || cfg.actionId.startsWith('ai:') || cfg.actionId.startsWith('claude:')) || cfg.statValue !== undefined || cfg.statMode === 'media' || cfg.statMode === 'meters' || cfg.actionId === 'spotify:now_playing' || cfg.actionId === 'player:now_playing' || cfg.actionId === 'player:panel' || cfg.actionId === 'discord:voice_room'));
}
function escHtml(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c];
  });
}
function statChartSvg(cfg, prefix) {
  var W = 100,
    H = 40,
    N = 60;
  var h1 = Array.isArray(cfg.statHistory) ? cfg.statHistory : [];
  var h2 = Array.isArray(cfg.statHistory2) ? cfg.statHistory2 : [];
  var max = cfg.statHistoryMax || Math.max.apply(Math, [1].concat(_toConsumableArray(h1), _toConsumableArray(h2)));
  var min = cfg.statHistoryMin || 0;
  var span = Math.max(1, max - min);
  var line = function line(hist) {
    var n = hist.length;
    if (!n) return null;
    var step = W / (N - 1);
    var x0 = W - (n - 1) * step;
    var pts = hist.map(function (v, i) {
      return "".concat((x0 + i * step).toFixed(1), ",").concat((H - Math.min(H, Math.max(0, (v - min) / span) * H)).toFixed(1));
    });
    return {
      pts: pts.join(' '),
      xStart: x0.toFixed(1)
    };
  };
  var c1 = cfg.statColor || '#3B82F6';
  var c2 = cfg.statColor2 || '#EC4899';
  var out = "<svg class=\"".concat(prefix, "-chart-svg\" viewBox=\"0 0 ").concat(W, " ").concat(H, "\" preserveAspectRatio=\"none\" aria-hidden=\"true\">");
  var kind = cfg.statChart === 'line' || cfg.statChart === 'bars' ? cfg.statChart : 'area';
  if (kind === 'bars') {
    var bars = function bars(hist, color, opacity) {
      var n = hist.length;
      if (!n) return '';
      var step = W / N;
      var bw = Math.max(0.6, step * 0.7);
      return hist.map(function (v, i) {
        var bh = Math.min(H, Math.max(0, (v - min) / span) * H);
        return "<rect x=\"".concat((W - (n - i) * step + (step - bw) / 2).toFixed(2), "\" y=\"").concat((H - bh).toFixed(2), "\" width=\"").concat(bw.toFixed(2), "\" height=\"").concat(Math.max(0.5, bh).toFixed(2), "\" fill=\"").concat(color, "\" fill-opacity=\"").concat(opacity, "\"/>");
      }).join('');
    };
    return out + bars(h1, c1, h2.length ? 0.9 : 1) + bars(h2, c2, 0.75) + '</svg>';
  }
  var l1 = line(h1);
  if (l1) out += (kind === 'area' ? "<polygon points=\"".concat(l1.xStart, ",").concat(H, " ").concat(l1.pts, " ").concat(W, ",").concat(H, "\" fill=\"").concat(c1, "\" fill-opacity=\"0.28\"/>") : '') + "<polyline points=\"".concat(l1.pts, "\" fill=\"none\" stroke=\"").concat(c1, "\" stroke-width=\"1.6\" vector-effect=\"non-scaling-stroke\" stroke-linejoin=\"round\"/>");
  var l2 = line(h2);
  if (l2) out += "<polyline points=\"".concat(l2.pts, "\" fill=\"none\" stroke=\"").concat(c2, "\" stroke-width=\"1.6\" vector-effect=\"non-scaling-stroke\" stroke-linejoin=\"round\"/>");
  return out + '</svg>';
}
function statBarsSvg(cfg, prefix) {
  var bars = Array.isArray(cfg.statBars) ? cfg.statBars : [];
  var W = 100,
    H = 40;
  if (!bars.length) return '';
  var two = bars.length > 16;
  var rows = two ? 2 : 1;
  var perRow = Math.ceil(bars.length / rows);
  var rowH = H / rows;
  var slot = W / perRow;
  var bw = Math.max(0.8, slot * 0.68);
  var out = "<svg class=\"".concat(prefix, "-chart-svg\" viewBox=\"0 0 ").concat(W, " ").concat(H, "\" preserveAspectRatio=\"none\" aria-hidden=\"true\">");
  bars.forEach(function (v, i) {
    var r = Math.floor(i / perRow),
      c = i % perRow;
    var bh = Math.max(1, Math.min(100, Math.max(0, v)) / 100 * (rowH - 3));
    var color = v >= 75 ? '#EF4444' : v >= 40 ? '#F59E0B' : cfg.statColor || '#3B82F6';
    out += "<rect x=\"".concat((c * slot + (slot - bw) / 2).toFixed(2), "\" y=\"").concat(((r + 1) * rowH - 1 - bh).toFixed(2), "\" width=\"").concat(bw.toFixed(2), "\" height=\"").concat(bh.toFixed(2), "\" rx=\"0.6\" fill=\"").concat(color, "\"/>");
    out += "<rect x=\"".concat((c * slot + (slot - bw) / 2).toFixed(2), "\" y=\"").concat((r * rowH + 2).toFixed(2), "\" width=\"").concat(bw.toFixed(2), "\" height=\"").concat((rowH - 3 - bh).toFixed(2), "\" fill=\"currentColor\" fill-opacity=\"0.12\"/>");
  });
  return out + '</svg>';
}
function statInnerHtml(cfg, prefix) {
  var mode = cfg.statMode || (Array.isArray(cfg.statHistory) ? 'graph' : 'bar');
  var color = cfg.statColor || cfg.badgeColor || '';
  if (cfg.statSwap && cfg.statBig !== undefined && cfg.statBig !== null && cfg.statHead) cfg = _objectSpread(_objectSpread({}, cfg), {}, {
    statBig: cfg.statHead,
    statHead: cfg.statBig
  });
  var html = "<div class=\"".concat(prefix, "-head\"><span class=\"").concat(prefix, "-label\">").concat(escHtml(cfg.statLabel || cfg.title || ''), "</span><span class=\"").concat(prefix, "-headval\">").concat(escHtml(cfg.statHead !== undefined ? cfg.statHead : cfg.statSub || ''), "</span></div>");
  if (mode === 'meters' && Array.isArray(cfg.statRows)) {
    var meterHtml = function meterHtml(r) {
      return "<div class=\"".concat(prefix, "-meter-row\"><span class=\"").concat(prefix, "-meter-k\">").concat(escHtml(r.k), "</span><span class=\"").concat(prefix, "-meter-sub\">").concat(escHtml(r.sub || ''), "</span><span class=\"").concat(prefix, "-meter-v\">").concat(escHtml(r.v), "</span></div><div class=\"").concat(prefix, "-bar\"><i style=\"width:").concat(Math.max(0, Math.min(100, Number(r.pct) || 0)), "%;background:").concat(escHtml(r.color || color), "\"></i></div>");
    };
    html += "<div class=\"".concat(prefix, "-meters\">") + cfg.statRows.map(function (r) {
      return r.img ? "<div class=\"".concat(prefix, "-meter has-img\"><img class=\"").concat(prefix, "-meter-img\" src=\"").concat(escHtml(r.img), "\" alt=\"\" draggable=\"false\"><div class=\"").concat(prefix, "-meter-body\">").concat(meterHtml(r), "</div></div>") : "<div class=\"".concat(prefix, "-meter\">").concat(meterHtml(r), "</div>");
    }).join('') + '</div>';
    return html;
  }
  if (mode === 'dual' && Array.isArray(cfg.statRows)) {
    html += "<div class=\"".concat(prefix, "-rows\">") + cfg.statRows.map(function (r) {
      return "<div class=\"".concat(prefix, "-row\"><span class=\"").concat(prefix, "-rowk\" style=\"color:").concat(escHtml(r.color || color), "\">").concat(escHtml(r.k), "</span><span class=\"").concat(prefix, "-rowv\">").concat(escHtml(r.v), "</span></div>");
    }).join('') + '</div>';
  } else if (cfg.statBig !== undefined && cfg.statBig !== null) {
    html += "<div class=\"".concat(prefix, "-big\">").concat(escHtml(cfg.statBig), "</div>");
  } else if (cfg.statValue !== undefined && mode !== 'cores') {
    html += "<div class=\"".concat(prefix, "-big\">").concat(escHtml(cfg.statValue), "</div>");
  }
  if (cfg.statSub && mode !== 'dual') html += "<div class=\"".concat(prefix, "-sub\" style=\"color:").concat(escHtml(color), "\">").concat(escHtml(cfg.statSub), "</div>");
  if ((mode === 'graph' || mode === 'dual') && cfg.statChart !== 'none') html += "<div class=\"".concat(prefix, "-chart\">").concat(statChartSvg(cfg, prefix), "</div>");else if (mode === 'cores') html += "<div class=\"".concat(prefix, "-chart ").concat(prefix, "-chart-tall\">").concat(statBarsSvg(cfg, prefix), "</div>");else if (cfg.statPercent !== undefined && cfg.statPercent !== null) html += "<div class=\"".concat(prefix, "-bar\"><i style=\"width:").concat(Math.max(0, Math.min(100, Number(cfg.statPercent) || 0)), "%;background:").concat(escHtml(color), "\"></i></div>");
  return html;
}
var fontEpoch = 0;
function parseInert(html) {
  var tpl = document.createElement('template');
  if ('content' in tpl) {
    tpl.innerHTML = html;
    return tpl.content;
  }
  var div = document.createElement('div');
  div.innerHTML = html;
  return div;
}
function morphChildren(live, next) {
  var liveKids = Array.prototype.slice.call(live.childNodes);
  var nextKids = Array.prototype.slice.call(next.childNodes);
  for (var i = 0; i < nextKids.length; i++) {
    var n = nextKids[i];
    var l = liveKids[i];
    if (!l) {
      live.appendChild(document.importNode(n, true));
      continue;
    }
    if (l.nodeType !== n.nodeType || l.nodeName !== n.nodeName) {
      live.replaceChild(document.importNode(n, true), l);
      continue;
    }
    if (n.nodeType === 1) {
      morphAttributes(l, n);
      morphChildren(l, n);
    } else if (l.nodeValue !== n.nodeValue) l.nodeValue = n.nodeValue;
  }
  for (var _i10 = liveKids.length - 1; _i10 >= nextKids.length; _i10--) live.removeChild(liveKids[_i10]);
}
function morphAttributes(l, n) {
  for (var i = l.attributes.length - 1; i >= 0; i--) {
    var name = l.attributes[i].name;
    if (name !== 'style' && !n.hasAttribute(name)) l.removeAttribute(name);
  }
  for (var _i11 = 0; _i11 < n.attributes.length; _i11++) {
    var a = n.attributes[_i11];
    if (a.name !== 'style' && l.getAttribute(a.name) !== a.value) l.setAttribute(a.name, a.value);
  }
  var want = n.getAttribute('style');
  var had = Object.prototype.hasOwnProperty.call(l, '_styleSrc') ? l._styleSrc : l.getAttribute('style');
  if (want !== had) {
    if (want === null) l.removeAttribute('style');else l.setAttribute('style', want);
    l._styleSrc = want;
    l._fs = null;
  }
}
function patchHtml(box, html) {
  if (box._html === html) return;
  morphChildren(box, parseInert(html));
  box._html = html;
}
function scaleLegacyStatFonts(box, scale) {
  var texts = box.querySelectorAll('.key-stat-label, .key-stat-headval, .key-stat-big, .key-stat-sub, .key-stat-rowk, .key-stat-rowv, .key-stat-meter-k, .key-stat-meter-v, .key-stat-meter-sub');
  var stamp = scale + '|' + fontEpoch + '|' + box.className;
  for (var i = 0; i < texts.length; i++) {
    var t = texts[i];
    if (scale === 1) {
      if (t._fs) {
        t.style.fontSize = '';
        t._fs = null;
      }
      continue;
    }
    if (t._fs === stamp && t.style.fontSize) continue;
    if (!Object.prototype.hasOwnProperty.call(t, '_styleSrc')) t._styleSrc = t.getAttribute('style');
    t.style.fontSize = '';
    var px = parseFloat(window.getComputedStyle(t).fontSize);
    if (px) {
      t.style.fontSize = "".concat(Math.round(px * scale * 10) / 10, "px");
      t._fs = stamp;
    }
  }
}
function renderStatContent(el, cfg) {
  var box = el.querySelector('.key-stat');
  if (!box) {
    box = document.createElement('div');
    box.className = 'key-stat';
    el.appendChild(box);
  }
  var mode = cfg.statMode || 'bar';
  box.className = "key-stat mode-".concat(mode);
  var fontScale = statFontScale(cfg);
  box.style.setProperty('--stat-font', fontScale === 1 ? '' : String(fontScale));
  var customText = keyColors(cfg).title;
  box.style.color = customText;
  if (customText) box.classList.add('has-text-color');
  if (mode === 'media') {
    box._html = null;
    renderMediaContent(box, cfg);
    return;
  }
  patchHtml(box, statInnerHtml(cfg, 'key-stat'));
  var mascot = el.querySelector('.key-stat-mascot');
  if (cfg.statMascot) {
    if (!mascot) {
      mascot = document.createElement('img');
      mascot.className = 'key-stat-mascot';
      mascot.alt = '';
      mascot.draggable = false;
      el.appendChild(mascot);
    }
    if (mascot.getAttribute('src') !== cfg.statMascot) mascot.setAttribute('src', cfg.statMascot);
    box.classList.add('has-mascot');
  } else {
    if (mascot) mascot.remove();
    box.classList.remove('has-mascot');
  }
  if (NO_GRID) scaleLegacyStatFonts(box, fontScale);
}
function statFontScale(cfg) {
  var v = cfg && cfg.statFont;
  if (v === 's') return 0.8;
  if (v === 'l') return 1.25;
  var n = Number(v);
  return n > 0 ? Math.min(2.5, Math.max(0.5, n)) : 1;
}
function renderMediaContent(box, cfg) {
  if (!box.querySelector('.key-stat-media-title')) {
    box.innerHTML = '<div class="key-stat-cover"></div><div class="key-stat-media-shade"></div>' + '<div class="key-stat-head"><span class="key-stat-label"></span><span class="key-stat-headval"></span></div>' + '<div class="key-stat-media-spacer"></div><div class="key-stat-media-title"></div><div class="key-stat-media-artist"></div>' + '<div class="key-stat-media-time"><span class="key-stat-media-pos"></span><span class="key-stat-media-len"></span></div>' + '<div class="key-stat-bar"><i></i></div>';
  }
  var setText = function setText(sel, v) {
    var n = box.querySelector(sel);
    var t = v === null || v === undefined ? '' : String(v);
    if (n && n.textContent !== t) n.textContent = t;
  };
  setText('.key-stat-label', cfg.statLabel || 'Spotify');
  setText('.key-stat-headval', cfg.statHead);
  setText('.key-stat-media-title', cfg.statBig);
  setText('.key-stat-media-artist', cfg.statSub);
  setText('.key-stat-media-pos', cfg.statTime);
  setText('.key-stat-media-len', cfg.statTotal);
  var cover = box.querySelector('.key-stat-cover');
  var img = cover.querySelector('img');
  if (cfg.statImage && NO_OBJECT_FIT) {
    if (cover.dataset.src !== cfg.statImage) {
      cover.style.backgroundImage = "url(\"".concat(cfg.statImage, "\")");
      cover.dataset.src = cfg.statImage;
    }
    box.classList.add('has-cover');
  } else if (cfg.statImage) {
    if (!img) {
      img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      cover.appendChild(img);
    }
    if (img.getAttribute('src') !== cfg.statImage) img.setAttribute('src', cfg.statImage);
    box.classList.add('has-cover');
  } else {
    if (img) img.remove();
    if (cover.dataset.src) {
      cover.style.backgroundImage = '';
      delete cover.dataset.src;
    }
    box.classList.remove('has-cover');
  }
  var bar = box.querySelector('.key-stat-bar i');
  bar.style.width = "".concat(Math.max(0, Math.min(100, Number(cfg.statPercent) || 0)), "%");
  bar.style.background = cfg.statColor || '#1DB954';
  if (cfg.active) box.classList.add('is-playing');else box.classList.remove('is-playing');
  syncMediaPanel(box, cfg);
}
function syncMediaPanel(box, cfg) {
  var bar = box.querySelector('.key-media-panel');
  if (!cfg.panel) {
    if (bar) bar.remove();
    box.classList.remove('has-panel');
    return;
  }
  box.classList.add('has-panel');
  var ic = cfg.panelIcons || box._panelIcons || {};
  if (cfg.panelIcons) box._panelIcons = cfg.panelIcons;
  var prefix = String(cfg.actionId || 'player:').split(':')[0];
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'key-media-panel';
    var labels = {
      seek_back: 'Voltar 10 s',
      play_pause: 'Play / Pause',
      seek_fwd: 'Avançar 10 s',
      mute: 'Mudo'
    };
    var _loop2 = function _loop2() {
      var cmd = _arr3[_i12];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = "key-media-btn key-media-".concat(cmd);
      b.setAttribute('aria-label', labels[cmd]);
      var img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      b.appendChild(img);
      var stop = function stop(e) {
        e.stopPropagation();
      };
      b.addEventListener('pointerdown', stop);
      b.addEventListener('pointerup', stop);
      b.addEventListener('touchstart', stop, {
        passive: true
      });
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        b.classList.add('is-pressed');
        setTimeout(function () {
          return b.classList.remove('is-pressed');
        }, 180);
        wsSend({
          event: 'action',
          actionId: "".concat(prefix, ":").concat(cmd)
        });
      });
      bar.appendChild(b);
    };
    for (var _i12 = 0, _arr3 = ['seek_back', 'play_pause', 'seek_fwd', 'mute']; _i12 < _arr3.length; _i12++) {
      _loop2();
    }
    box.appendChild(bar);
  }
  var setIcon = function setIcon(cmd, src) {
    var img = bar.querySelector(".key-media-".concat(cmd, " img"));
    if (img && src && img.getAttribute('src') !== src) img.setAttribute('src', src);
  };
  setIcon('seek_back', ic.seek_back);
  setIcon('seek_fwd', ic.seek_fwd);
  setIcon('play_pause', cfg.panelPlaying ? ic.pause : ic.play);
  setIcon('mute', cfg.panelMuted ? ic.mute : ic.unmute);
  bar.classList.toggle('is-playing', !!cfg.panelPlaying);
  bar.classList.toggle('is-muted', !!cfg.panelMuted);
}
function applyIconScale(el, cfg) {
  var scale = Number(cfg.iconScale) || 1;
  var img = el.querySelector('.key-icon');
  if (!img || isStatKey(cfg)) return;
  if (cfg.imageFill) {
    if (img.style.width || img.style.height || img.style.maxWidth) {
      img.style.width = '';
      img.style.height = '';
      img.style.maxWidth = '';
    }
    return;
  }
  var sp = spanOf(cfg);
  var tall = isTallKey(cfg);
  var base = 36;
  if (tall) {
    base = Math.min(40, el.clientWidth * 0.4 || 40);
  } else if (sp.cols > 1 || sp.rows > 1) {
    var m = Math.min(el.clientWidth, el.clientHeight);
    base = m ? Math.max(36, Math.min(160, m * 0.22)) : 36;
  }
  if (el.classList.contains('has-auto-btn')) base = tall ? 30 : 26;
  if (isWideKey(cfg)) base = 26;
  var px = Math.round(base * scale);
  img.style.width = "".concat(px, "px");
  img.style.height = "".concat(px, "px");
  if (tall) img.style.maxWidth = "".concat(px, "px");
}
function fitAllIcons() {
  var _iterator29 = _createForOfIteratorHelper(keysData),
    _step29;
  try {
    for (_iterator29.s(); !(_step29 = _iterator29.n()).done;) {
      var k = _step29.value;
      var el = document.getElementById("deck-key-".concat(k.index));
      if (el) applyIconScale(el, k);
    }
  } catch (err) {
    _iterator29.e(err);
  } finally {
    _iterator29.f();
  }
}
window.addEventListener('resize', function () {
  return requestAnimationFrame(fitAllIcons);
});
function sliderAppOf(cfg) {
  if (cfg.sliderApp) return cfg.sliderApp;
  if (cfg.actionId && cfg.actionId.startsWith('spotify:')) return 'spotify';
  return cfg.actionId ? cfg.actionId.replace('vol_slider:', '') : 'master';
}
function hasKeyAction(cfg) {
  return !!(cfg.actionId || cfg.title || isSliderKey(cfg) || cfg.imageFill && cfg.icon);
}
function createKeyElement(cfg) {
  var el = document.createElement('div');
  var muted = isKeyMuted(cfg);
  var colors = keyColors(cfg);
  var isSlider = isSliderKey(cfg);
  var hasAction = hasKeyAction(cfg);
  el.className = 'deck-key' + (cfg.active ? ' active-toggle' : '') + (cfg.pulse ? ' key-pulse' : '') + (muted ? ' key-muted' : '') + (isSlider ? ' key-slider' : '') + (hasAction ? '' : ' key-empty') + (isTallKey(cfg) ? ' key-tall' : '') + (isWideKey(cfg) ? ' key-wide' : '') + (cfg.actionId === 'spotify:mixer' ? ' key-mixer' : '') + (cfg.imageFill && cfg.icon ? ' key-image-fill' : '') + (isStatKey(cfg) ? ' key-stat-tile' : '') + (colors.bg && isDarkColor(colors.bg) ? ' has-dark-bg' : '');
  el.id = "deck-key-".concat(cfg.index);
  el.setAttribute('role', isSlider ? 'slider' : 'button');
  el.tabIndex = 0;
  el.dataset.index = String(cfg.index);
  applyKeyAccessibleName(el, cfg);
  if (colors.border) el.style.borderColor = colors.border;
  if (colors.bg) el.style.backgroundColor = colors.bg;
  if (isSlider) {
    var fill = document.createElement('div');
    fill.className = 'key-slider-fill';
    var val = cfg.sliderValue !== undefined ? cfg.sliderValue : 80;
    if (isWideKey(cfg)) {
      fill.style.height = '100%';
      fill.style.width = "".concat(val, "%");
      var track = document.createElement('div');
      track.className = 'key-slider-track key-slider-track-h';
      track.appendChild(fill);
      el.appendChild(track);
    } else if (isTallKey(cfg)) {
      fill.style.height = "".concat(val, "%");
      var _track = document.createElement('div');
      _track.className = 'key-slider-track';
      _track.appendChild(fill);
      el.appendChild(_track);
    } else {
      fill.style.height = "".concat(val, "%");
      el.appendChild(fill);
    }
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    el.setAttribute('aria-valuenow', String(val));
    el.setAttribute('aria-orientation', isWideKey(cfg) ? 'horizontal' : 'vertical');
  }
  if (isStatKey(cfg)) {
    renderStatContent(el, cfg);
    attachKeyInteraction(el, cfg);
    return el;
  }
  if (cfg.badge) {
    var badge = document.createElement('span');
    badge.className = 'key-badge';
    badge.textContent = cfg.badge;
    if (cfg.badgeColor && !muted) badge.style.backgroundColor = cfg.badgeColor;
    el.appendChild(badge);
  }
  if (cfg.icon) {
    var img = document.createElement('img');
    img.className = 'key-icon';
    img.src = cfg.icon;
    img.alt = '';
    img.draggable = false;
    el.appendChild(img);
  }
  var title = document.createElement('span');
  title.className = 'key-title';
  title.textContent = cfg.title || '';
  if (colors.title) title.style.color = colors.title;
  el.appendChild(title);
  syncAutoButton(el, cfg);
  syncTransport(el, cfg);
  applyIconScale(el, cfg);
  attachKeyInteraction(el, cfg);
  return el;
}
function syncTransport(el, cfg) {
  var wants = !!cfg.transport || cfg.actionId === 'spotify:transport' || cfg.actionId === 'player:transport' || cfg.actionId === 'spotify:mixer';
  var bar = el.querySelector('.key-transport-bar');
  if (cfg.actionId) el.dataset.transportPrefix = String(cfg.actionId).split(':')[0];
  el.classList.toggle('key-transport', wants);
  if (!wants) {
    if (bar) bar.remove();
    return;
  }
  var ic = cfg.transportIcons || el._transportIcons || {};
  if (cfg.transportIcons) el._transportIcons = cfg.transportIcons;
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'key-transport-bar';
    var _loop3 = function _loop3() {
      var cmd = _arr4[_i13];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = "key-transport-btn key-transport-".concat(cmd);
      b.dataset.cmd = cmd;
      b.setAttribute('aria-label', {
        prev: 'Faixa anterior',
        play_pause: 'Play / Pause',
        next: 'Próxima faixa'
      }[cmd]);
      var img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      b.appendChild(img);
      var stop = function stop(e) {
        e.stopPropagation();
      };
      b.addEventListener('pointerdown', stop);
      b.addEventListener('pointerup', stop);
      b.addEventListener('touchstart', stop, {
        passive: true
      });
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        b.classList.add('is-pressed');
        setTimeout(function () {
          return b.classList.remove('is-pressed');
        }, 180);
        wsSend({
          event: 'action',
          actionId: "".concat(el.dataset.transportPrefix || 'spotify', ":").concat(cmd)
        });
      });
      bar.appendChild(b);
    };
    for (var _i13 = 0, _arr4 = ['prev', 'play_pause', 'next']; _i13 < _arr4.length; _i13++) {
      _loop3();
    }
    var title = el.querySelector('.key-title');
    el.insertBefore(bar, title || null);
  }
  var setIcon = function setIcon(cmd, src) {
    var img = bar.querySelector(".key-transport-".concat(cmd, " img"));
    if (img && src && img.getAttribute('src') !== src) img.setAttribute('src', src);
  };
  setIcon('prev', ic.prev);
  setIcon('next', ic.next);
  setIcon('play_pause', cfg.transportPlaying ? ic.pause : ic.play);
  el.classList.toggle('is-playing', !!cfg.transportPlaying);
}
function syncAutoButton(el, cfg) {
  var wants = isSliderKey(cfg) && sliderAppOf(cfg) === 'fans';
  var btn = el.querySelector('.key-auto-btn');
  el.classList.toggle('has-auto-btn', wants);
  if (!wants) {
    if (btn) btn.remove();
    return;
  }
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'key-auto-btn';
    btn.innerHTML = '<span class="key-auto-label"><i></i>AUTO</span>';
    var stop = function stop(e) {
      e.stopPropagation();
    };
    btn.addEventListener('pointerdown', stop);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('touchstart', stop, {
      passive: true
    });
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (btn.classList.contains('is-unavailable')) return;
      btn.classList.add('is-busy');
      setTimeout(function () {
        return btn.classList.remove('is-busy');
      }, 600);
      wsSend({
        event: 'toggleMute',
        app: 'fans'
      });
    });
    el.appendChild(btn);
  }
  var icon = el.querySelector('.key-icon');
  if (icon && icon.parentNode !== btn) btn.insertBefore(icon, btn.firstChild);
  var available = cfg.autoAvailable !== false;
  btn.classList.toggle('is-on', !!cfg.autoMode && available);
  btn.classList.toggle('is-unavailable', !available);
  btn.setAttribute('aria-pressed', cfg.autoMode ? 'true' : 'false');
  btn.setAttribute('aria-label', cfg.autoMode ? 'Controle automático ligado (toque para manual)' : 'Controle automático desligado (toque para ligar)');
  btn.title = available ? cfg.autoMode ? 'Automático: curvas do CoolerControl' : 'Manual: velocidade fixa do fader' : 'CoolerControl indisponível';
}
function applyKeyAccessibleName(el, cfg) {
  var base = cfg.title || "Tecla ".concat(cfg.index + 1);
  el.setAttribute('aria-label', isSliderKey(cfg) ? "".concat(base, " (volume)") : base);
}
function attachKeyInteraction(el, cfg) {
  var isSlider = isSliderKey(cfg);
  if (isSlider && cfg.badge === 'n/d') {
    el.classList.add('key-unavailable');
    el.setAttribute('aria-disabled', 'true');
    return;
  }
  var wide = isWideKey(cfg);
  var hold = isHoldKey(cfg);
  var appId = sliderAppOf(cfg);
  var pointerDown = false;
  var holdActive = false;
  var dragging = false;
  var dragAxis = null;
  var startX = 0;
  var startY = 0;
  var activePointerId = null;
  var lastSentAt = 0;
  var pendingValue = null;
  var throttleTimer = null;
  var lastShownValue = cfg.sliderValue !== undefined ? cfg.sliderValue : 80;
  var paintPercent = function paintPercent(percent) {
    lastShownValue = percent;
    var fill = el.querySelector('.key-slider-fill');
    if (fill) {
      if (wide) fill.style.width = "".concat(percent, "%");else fill.style.height = "".concat(percent, "%");
    }
    var badge = el.querySelector('.key-badge');
    if (badge) badge.textContent = "".concat(percent, "%");
    el.setAttribute('aria-valuenow', String(percent));
  };
  var flushVolume = function flushVolume() {
    throttleTimer = null;
    if (pendingValue === null) return;
    lastSentAt = Date.now();
    wsSend({
      event: 'setVolume',
      app: appId,
      value: pendingValue
    });
    pendingValue = null;
  };
  var sendVolume = function sendVolume(percent, force) {
    pendingValue = percent;
    var elapsed = Date.now() - lastSentAt;
    if (force || elapsed >= VOLUME_THROTTLE_MS) {
      if (throttleTimer) {
        clearTimeout(throttleTimer);
        throttleTimer = null;
      }
      flushVolume();
    } else if (!throttleTimer) {
      throttleTimer = setTimeout(flushVolume, VOLUME_THROTTLE_MS - elapsed);
    }
  };
  var percentFromY = function percentFromY(clientY) {
    var rect = (el.querySelector('.key-slider-track') || el).getBoundingClientRect();
    if (!rect.height) return lastShownValue;
    return clamp(Math.round((1 - (clientY - rect.top) / rect.height) * 100), 0, 100);
  };
  var percentFromX = function percentFromX(clientX) {
    var rect = (el.querySelector('.key-slider-track') || el).getBoundingClientRect();
    if (!rect.width) return lastShownValue;
    return clamp(Math.round((clientX - rect.left) / rect.width * 100), 0, 100);
  };
  var releaseHold = function releaseHold() {
    if (!holdActive) return;
    holdActive = false;
    sendKeyEvent('keyUp', cfg.index);
  };
  var _cleanup = function cleanup() {
    pointerDown = false;
    activePointerId = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onCancel);
    el.classList.remove('is-pressed', 'is-dragging');
    activeDragCleanups.delete(_cleanup);
  };
  var isVolumeDrag = function isVolumeDrag() {
    return isSlider && dragAxis === (wide ? 'x' : 'y');
  };
  var onMove = function onMove(e) {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    if (hold) {
      e.preventDefault();
      return;
    }
    var dx = Math.abs(e.clientX - startX);
    var dy = Math.abs(e.clientY - startY);
    if (!dragging) {
      if (Math.max(dx, dy) <= DRAG_THRESHOLD_PX) return;
      dragging = true;
      dragAxis = dx > dy ? 'x' : 'y';
    }
    if (!isVolumeDrag()) return;
    el.classList.add('is-dragging');
    var percent = wide ? percentFromX(e.clientX) : percentFromY(e.clientY);
    paintPercent(percent);
    sendVolume(percent, false);
    e.preventDefault();
  };
  var onUp = function onUp(e) {
    if (!pointerDown || e.pointerId !== activePointerId) return;
    var wasDragging = dragging;
    var wasVolume = isVolumeDrag();
    _cleanup();
    if (hold) {
      releaseHold();
      return;
    }
    if (wasDragging) {
      if (wasVolume) sendVolume(lastShownValue, true);
      return;
    }
    if (!sendKeyEvent('keyDown', cfg.index)) {
      toast('Sem conexão com o servidor.', {
        type: 'error',
        duration: 2500
      });
      return;
    }
    sendKeyEvent('keyUp', cfg.index);
  };
  var onCancel = function onCancel() {
    if (!pointerDown) return;
    var wasVolume = dragging && isVolumeDrag();
    _cleanup();
    releaseHold();
    if (wasVolume) sendVolume(lastShownValue, true);
  };
  el.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (pointerDown) return;
    pointerDown = true;
    dragging = false;
    dragAxis = null;
    startX = e.clientX;
    startY = e.clientY;
    activePointerId = e.pointerId;
    el.classList.add('is-pressed');
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) {}
    window.addEventListener('pointermove', onMove, {
      passive: false
    });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    activeDragCleanups.add(_cleanup);
    e.preventDefault();
    if (hold) {
      if (sendKeyEvent('keyDown', cfg.index)) holdActive = true;else toast('Sem conexão com o servidor.', {
        type: 'error',
        duration: 2500
      });
    }
  });
  el.addEventListener('contextmenu', function (e) {
    return e.preventDefault();
  });
  el.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (hold) {
        if (e.repeat || holdActive) return;
        if (sendKeyEvent('keyDown', cfg.index)) holdActive = true;else toast('Sem conexão com o servidor.', {
          type: 'error',
          duration: 2500
        });
        return;
      }
      if (sendKeyEvent('keyDown', cfg.index)) sendKeyEvent('keyUp', cfg.index);else toast('Sem conexão com o servidor.', {
        type: 'error',
        duration: 2500
      });
      return;
    }
    if (!isSlider) return;
    var delta = 0;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = 5;else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -5;else if (e.key === 'PageUp') delta = 20;else if (e.key === 'PageDown') delta = -20;else if (e.key === 'Home') delta = -100;else if (e.key === 'End') delta = 100;
    if (!delta) return;
    e.preventDefault();
    var next = clamp(lastShownValue + delta, 0, 100);
    paintPercent(next);
    sendVolume(next, true);
  });
  el.addEventListener('keyup', function (e) {
    if (hold && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      releaseHold();
    }
  });
}
function updateSingleKeyUI(index) {
  var el = document.getElementById("deck-key-".concat(index));
  var cfg = keysData.find(function (k) {
    return k.index === index;
  });
  if (!el || !cfg) return;
  var muted = isKeyMuted(cfg);
  var colors = keyColors(cfg);
  var isSlider = isSliderKey(cfg);
  var pressed = el.classList.contains('is-pressed');
  var draggingNow = el.classList.contains('is-dragging');
  el.className = 'deck-key' + (cfg.active ? ' active-toggle' : '') + (cfg.pulse ? ' key-pulse' : '') + (muted ? ' key-muted' : '') + (isSlider ? ' key-slider' : '') + (pressed ? ' is-pressed' : '') + (draggingNow ? ' is-dragging' : '') + (el.querySelector('.key-slider-track:not(.key-slider-track-h)') ? ' key-tall' : '') + (el.querySelector('.key-slider-track-h') ? ' key-wide' : '') + (cfg.actionId === 'spotify:mixer' ? ' key-mixer' : '') + (cfg.imageFill && cfg.icon ? ' key-image-fill' : '') + (isStatKey(cfg) ? ' key-stat-tile' : '') + (colors.bg && isDarkColor(colors.bg) ? ' has-dark-bg' : '') + (el.classList.contains('key-span') ? ' key-span' : '') + (hasKeyAction(cfg) ? '' : ' key-empty') + (el.classList.contains('key-unavailable') ? ' key-unavailable' : '');
  applyKeyAccessibleName(el, cfg);
  el.style.borderColor = colors.border;
  el.style.backgroundColor = colors.bg;
  if (isStatKey(cfg)) {
    renderStatContent(el, cfg);
    return;
  }
  var fill = el.querySelector('.key-slider-fill');
  if (isSlider) {
    if (!fill) {
      fill = document.createElement('div');
      fill.className = 'key-slider-fill';
      el.insertBefore(fill, el.firstChild);
    }
    if (!draggingNow) {
      var val = cfg.sliderValue !== undefined ? cfg.sliderValue : 80;
      if (isWideKey(cfg)) fill.style.width = "".concat(val, "%");else fill.style.height = "".concat(val, "%");
      el.setAttribute('aria-valuenow', String(val));
    }
  } else if (fill) {
    fill.remove();
  }
  var badge = el.querySelector('.key-badge');
  if (cfg.badge) {
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'key-badge';
      el.appendChild(badge);
    }
    badge.textContent = cfg.badge;
    badge.style.backgroundColor = cfg.badgeColor && !muted ? cfg.badgeColor : '';
  } else if (badge) {
    badge.remove();
  }
  var img = el.querySelector('.key-icon');
  if (cfg.icon) {
    if (!img) {
      img = document.createElement('img');
      img.className = 'key-icon';
      img.alt = '';
      img.draggable = false;
      var titleEl = el.querySelector('.key-title');
      el.insertBefore(img, titleEl || null);
    }
    if (img.getAttribute('src') !== cfg.icon) img.setAttribute('src', cfg.icon);
  } else if (img) {
    img.remove();
  }
  var title = el.querySelector('.key-title');
  if (title) {
    title.textContent = cfg.title || '';
    title.style.color = colors.title;
  }
  syncAutoButton(el, cfg);
  syncTransport(el, cfg);
  applyIconScale(el, cfg);
}
function sendKeyEvent(type, index, profile, part) {
  var msg = {
    event: type,
    keyIndex: index,
    profile: profile === undefined ? currentProfile : profile
  };
  if (part !== undefined) msg.part = part;
  return wsSend(msg);
}
var swipe = null;
var activePointers = 0;
var stagePointers = new Map();
var swipeLabelTimer = null;
function showSwipeLabel(text) {
  swipeLabel.textContent = text;
  setHidden(swipeLabel, false);
  swipeLabel.classList.add('is-visible');
  if (swipeLabelTimer) clearTimeout(swipeLabelTimer);
  swipeLabelTimer = setTimeout(function () {
    swipeLabel.classList.remove('is-visible');
    setTimeout(function () {
      return setHidden(swipeLabel, true);
    }, 200);
  }, SWIPE_LABEL_MS);
}
function requestSwitchProfile(id) {
  if (wsSend({
    event: 'switchProfile',
    profile: id
  })) return true;
  toast('Sem conexão com o servidor para trocar o perfil.', {
    type: 'error',
    duration: 2500
  });
  return false;
}
function switchProfileBy(step) {
  var list = (profileList || []).filter(function (p) {
    return p && p.id;
  });
  if (list.length < 2) return false;
  var idx = list.findIndex(function (p) {
    return p.id === currentProfile;
  });
  if (idx < 0) idx = 0;
  var next = list[(idx + step + list.length) % list.length];
  if (!requestSwitchProfile(next.id)) return false;
  showSwipeLabel(next.name || next.id);
  return true;
}
function swipeBy(step) {
  var secs = sections();
  if (secs.some(function (s) {
    return s.tipo === 'face';
  })) {
    var list = pageList(secs);
    var loc = locate(secs);
    var at = -1;
    for (var i = 0; i < list.length; i++) if (list[i].tipo === loc.cur.tipo && list[i].id === loc.cur.id && list[i].n === loc.n) at = i;
    var next = list[at + step];
    if (at < 0 || !next) return false;
    return goTo(next.tipo, next.id, next.n) ? 'page' : false;
  }
  var pages = lastLayout ? lastLayout.res.paginas.length : 1;
  var target = currentPage + step;
  if (target >= 0 && target < pages) {
    showPage(target);
    return 'page';
  }
  return switchProfileBy(step) ? 'profile' : false;
}
gridWrap.addEventListener('pointerdown', function (e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.isPrimary) stagePointers.clear();
  stagePointers.set(e.pointerId, e.target && e.target.closest && e.target.closest('.deck-key') || gridWrap);
  activePointers = stagePointers.size;
  if (activePointers > 1) {
    swipe = null;
    return;
  }
  swipe = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    axis: null
  };
});
gridWrap.addEventListener('pointermove', function (e) {
  if (!swipe || e.pointerId !== swipe.id) return;
  if (swipe.axis) return;
  var dx = Math.abs(e.clientX - swipe.x);
  var dy = Math.abs(e.clientY - swipe.y);
  if (Math.max(dx, dy) > DRAG_THRESHOLD_PX) swipe.axis = dx > dy ? 'x' : 'y';
});
function endSwipe(e, allowSwitch) {
  if (stagePointers.delete(e.pointerId)) activePointers = stagePointers.size;
  if (relayoutPending && activePointers === 0) setTimeout(flushRelayout, 0);
  if (!swipe || e.pointerId !== swipe.id) return;
  var s = swipe;
  swipe = null;
  if (!allowSwitch || s.axis !== 'x') return;
  if (activePointers > 0) return;
  if (gridWrap.querySelector('.deck-key.is-dragging')) return;
  if (faceHeld()) return;
  var dx = e.clientX - s.x;
  var dy = Math.abs(e.clientY - s.y);
  if (Math.abs(dx) < SWIPE_MIN_X || dy >= SWIPE_MAX_Y) return;
  swipeBy(dx < 0 ? 1 : -1);
}
window.addEventListener('pointerup', function (e) {
  return endSwipe(e, true);
}, true);
window.addEventListener('pointercancel', function (e) {
  return endSwipe(e, false);
}, true);
window.addEventListener('blur', function () {
  swipe = null;
  stagePointers.clear();
  activePointers = 0;
  setTimeout(flushRelayout, 0);
});
function renderConnectionUI() {
  var shown = connectionState === 'connected' ? 'connected' : everConnected ? 'offline' : 'connecting';
  var label = shown === 'connected' ? 'Conectado' : shown === 'connecting' ? 'Conectando...' : 'Desconectado';
  var addr = serverAddress ? " \xB7 ".concat(serverAddress) : '';
  connDot.dataset.state = shown;
  connDot.setAttribute('aria-label', "".concat(label).concat(addr, ". Toque para op\xE7\xF5es"));
  connDot.title = "".concat(label).concat(addr);
  sheetStatusDot.dataset.state = shown;
  sheetTitle.textContent = label;
  sheetProfile.textContent = currentProfileName || currentProfile || '—';
  sheetIp.textContent = serverAddress || '—';
  var name = hasLoadedProfile ? currentProfileName || currentProfile || '' : '';
  if (profileNameEl.textContent !== name) profileNameEl.textContent = name;
  if (profileNameEl.hasAttribute('hidden') === !!name) setHidden(profileNameEl, !name);
  if (!profileSheet.hasAttribute('hidden')) renderProfileList();
}
var sheetFocusReturn = null;
function openSheet() {
  renderConnectionUI();
  sheetFocusReturn = document.activeElement;
  setHidden(sheetBackdrop, false);
  connDot.setAttribute('aria-expanded', 'true');
  document.body.classList.add('sheet-open');
  setTimeout(function () {
    return sheetClose.focus();
  }, 20);
}
function closeSheet() {
  if (sheetBackdrop.hasAttribute('hidden')) return;
  setHidden(sheetBackdrop, true);
  connDot.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('sheet-open');
  if (sheetFocusReturn && typeof sheetFocusReturn.focus === 'function') sheetFocusReturn.focus();
  sheetFocusReturn = null;
}
connDot.addEventListener('click', function () {
  if (sheetBackdrop.hasAttribute('hidden')) openSheet();else closeSheet();
});
sheetClose.addEventListener('click', closeSheet);
sheetBackdrop.addEventListener('pointerdown', function (e) {
  if (e.target === sheetBackdrop) closeSheet();
});
document.addEventListener('keydown', function (e) {
  var open = !sheetBackdrop.hasAttribute('hidden') ? sheetBackdrop : !profileSheet.hasAttribute('hidden') ? profileSheet : null;
  if (!open) return;
  if (e.key === 'Escape') {
    if (open === sheetBackdrop) closeSheet();else closeProfileSheet();
  }
  if (e.key === 'Tab') {
    var focusables = _toConsumableArray(open.querySelectorAll('button:not([disabled]), a[href]')).filter(function (el) {
      return el.offsetParent !== null;
    });
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});
function renderProfileList() {
  var list = (profileList || []).filter(function (p) {
    return p && p.id;
  });
  if (!list.length && currentProfile) list = [{
    id: currentProfile,
    name: currentProfileName
  }];
  var focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.profile-item') : null;
  var focusedId = focused && profileListEl.contains(focused) ? focused.getAttribute('data-profile') : null;
  profileListEl.textContent = '';
  var _iterator30 = _createForOfIteratorHelper(list),
    _step30;
  try {
    for (_iterator30.s(); !(_step30 = _iterator30.n()).done;) {
      var p = _step30.value;
      var item = document.createElement('button');
      item.setAttribute('type', 'button');
      item.className = 'profile-item';
      item.setAttribute('data-profile', p.id);
      item.textContent = p.name || p.id;
      if (p.id === currentProfile) item.setAttribute('aria-current', 'true');
      profileListEl.appendChild(item);
      if (p.id === focusedId) item.focus();
    }
  } catch (err) {
    _iterator30.e(err);
  } finally {
    _iterator30.f();
  }
}
function openProfileSheet() {
  if (!profileSheet.hasAttribute('hidden')) return;
  renderProfileList();
  setHidden(profileSheet, false);
  profileNameEl.setAttribute('aria-expanded', 'true');
  document.body.classList.add('sheet-open');
  setTimeout(function () {
    return (profileListEl.querySelector('[aria-current="true"]') || profileSheetClose).focus();
  }, 20);
}
function closeProfileSheet() {
  if (profileSheet.hasAttribute('hidden')) return;
  setHidden(profileSheet, true);
  profileNameEl.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('sheet-open');
  profileNameEl.focus();
}
profileNameEl.addEventListener('click', function () {
  if (profileNameEl.classList.contains('is-tap')) openProfileSheet();
});
profileSheetClose.addEventListener('click', closeProfileSheet);
profileSheet.addEventListener('pointerdown', function (e) {
  if (e.target === profileSheet) closeProfileSheet();
});
profileListEl.addEventListener('click', function (e) {
  var item = e.target && e.target.closest ? e.target.closest('.profile-item') : null;
  if (!item) return;
  var id = item.getAttribute('data-profile');
  closeProfileSheet();
  if (id && id !== currentProfile) requestSwitchProfile(id);
});
function pickTheme(minutesOfDay, cfg) {
  var c = cfg && _typeof(cfg) === 'object' ? cfg : {};
  if (THEMES.indexOf(c.tema) >= 0) return c.tema;
  var hours = c.temaHorarios && _typeof(c.temaHorarios) === 'object' ? c.temaHorarios : {};
  var best = THEMES[0];
  var bestAgo = Infinity;
  var _iterator31 = _createForOfIteratorHelper(THEMES),
    _step31;
  try {
    for (_iterator31.s(); !(_step31 = _iterator31.n()).done;) {
      var t = _step31.value;
      var v = typeof hours[t] === 'string' && THEME_HOUR_RE.test(hours[t]) ? hours[t] : THEME_HOURS_DEFAULT[t];
      var ago = ((minutesOfDay - (Number(v.slice(0, 2)) * 60 + Number(v.slice(3)))) % 1440 + 1440) % 1440;
      if (ago < bestAgo) {
        best = t;
        bestAgo = ago;
      }
    }
  } catch (err) {
    _iterator31.e(err);
  } finally {
    _iterator31.f();
  }
  return best;
}
function sanitizeThemeChoice(value) {
  return THEMES.indexOf(value) >= 0 ? value : null;
}
var themeChoice = sanitizeThemeChoice(storageGet(THEME_CHOICE_KEY));
function applyTema() {
  var now = new Date();
  var t = pickTheme(now.getHours() * 60 + now.getMinutes(), themeChoice ? {
    tema: themeChoice
  } : deckConfig);
  var root = document.documentElement;
  if (root.getAttribute('data-tema') !== t) {
    root.setAttribute('data-tema', t);
    redrawFaceContexts();
  }
  applyWall();
}
var WALL_THEME_COLOR = {
  perfil: {
    noite: '#161c52',
    dia: '#9fb6e6',
    madrugada: '#0a0000'
  },
  indigo: {
    noite: '#161c52',
    dia: '#9fb6e6',
    madrugada: '#0a0000'
  },
  petroleo: {
    noite: '#0b3340',
    dia: '#98cfc6',
    madrugada: '#0a0000'
  },
  capa: {
    noite: '#22355f',
    dia: '#ecc3ad',
    madrugada: '#0a0000'
  },
  liso: {
    noite: '#1a1f5a',
    dia: '#b7b4e4',
    madrugada: '#0a0000'
  }
};
var WALL_FACE_FUNDOS = ['indigo', 'petroleo', 'capa', 'liso'];
var WALL_FACE_DEFAULT = {
  mesa: 'indigo',
  tocando: 'capa',
  sistema: 'petroleo'
};
var themeColorMeta = document.querySelector('meta[name="theme-color"]');
function wallOf(cur) {
  if (cur.tipo !== 'face') return 'perfil';
  var entry = faceDocs[cur.id];
  var papel = entry && entry.msg && entry.msg.papel;
  var fundo = papel && _typeof(papel) === 'object' ? papel.fundo : null;
  return WALL_FACE_FUNDOS.indexOf(fundo) >= 0 ? fundo : WALL_FACE_DEFAULT[cur.id];
}
function applyWall() {
  var root = document.documentElement;
  var papel = wallOf(locate(sections()).cur);
  if (root.getAttribute('data-papel') !== papel) root.setAttribute('data-papel', papel);
  if (!themeColorMeta) return;
  var tema = root.getAttribute('data-tema');
  var cores = WALL_THEME_COLOR[papel];
  var cor = cores[THEMES.indexOf(tema) >= 0 ? tema : 'noite'];
  if (themeColorMeta.getAttribute('content') !== cor) themeColorMeta.setAttribute('content', cor);
}
function redrawFaceContexts() {
  var _iterator32 = _createForOfIteratorHelper(FACE_IDS),
    _step32;
  try {
    for (_iterator32.s(); !(_step32 = _iterator32.n()).done;) {
      var id = _step32.value;
      var entry = faceDocs[id];
      if (!entry) continue;
      var _iterator33 = _createForOfIteratorHelper(entry.nodes),
        _step33;
      try {
        for (_iterator33.s(); !(_step33 = _iterator33.n()).done;) {
          var _step33$value = _slicedToArray(_step33.value, 2),
            uid = _step33$value[0],
            el = _step33$value[1];
          if (el.getAttribute('data-tipo') === 'contexto') updateFaceBlock(id, uid);
        }
      } catch (err) {
        _iterator33.e(err);
      } finally {
        _iterator33.f();
      }
    }
  } catch (err) {
    _iterator32.e(err);
  } finally {
    _iterator32.f();
  }
}
function renderThemeChoice() {
  var choice = themeChoice || 'pc';
  var _iterator34 = _createForOfIteratorHelper(themeSeg.querySelectorAll('button')),
    _step34;
  try {
    for (_iterator34.s(); !(_step34 = _iterator34.n()).done;) {
      var b = _step34.value;
      b.setAttribute('aria-pressed', b.dataset.temaValue === choice ? 'true' : 'false');
    }
  } catch (err) {
    _iterator34.e(err);
  } finally {
    _iterator34.f();
  }
}
function applyFontSize(size) {
  fontEpoch++;
  var s = size === 's' || size === 'l' ? size : 'm';
  if (s === 'm') document.documentElement.removeAttribute('data-font');else document.documentElement.setAttribute('data-font', s);
  var _iterator35 = _createForOfIteratorHelper(fontSeg.querySelectorAll('button')),
    _step35;
  try {
    for (_iterator35.s(); !(_step35 = _iterator35.n()).done;) {
      var b = _step35.value;
      b.setAttribute('aria-pressed', b.dataset.fontValue === s ? 'true' : 'false');
    }
  } catch (err) {
    _iterator35.e(err);
  } finally {
    _iterator35.f();
  }
}
themeSeg.addEventListener('click', function (e) {
  var btn = e.target.closest('[data-tema-value]');
  if (!btn) return;
  themeChoice = sanitizeThemeChoice(btn.dataset.temaValue);
  if (themeChoice) storageSet(THEME_CHOICE_KEY, themeChoice);else storageRemove(THEME_CHOICE_KEY);
  renderThemeChoice();
  applyTema();
});
fontSeg.addEventListener('click', function (e) {
  var btn = e.target.closest('[data-font-value]');
  if (!btn) return;
  applyFontSize(btn.dataset.fontValue);
  storageSet(FONT_KEY, btn.dataset.fontValue);
});
var AWAKE_KEY = 'matdeck-awake';
var AWAKE_WATCHDOG_MS = 20000;
var AWAKE_BY_SYSTEM = isOldIOS(navigator.userAgent);
var awakeWanted = !(typeof PREVIEW !== 'undefined' && PREVIEW) && storageGet(AWAKE_KEY) !== 'off';
var wakeLock = null;
var noSleep = null;
var awakeActive = false;
function isOldIOS(ua) {
  var m = /CPU.*OS ([0-9_]{3,4})[0-9_]{0,1}|(CPU like).*AppleWebKit.*Mobile/i.exec(ua || '') || [0, ''];
  return parseFloat(String(m[1]).replace('undefined', '3_2').replace('_', '.').replace('_', '')) < 10;
}
function noSleepVideoPlaying() {
  var v = noSleep && noSleep.noSleepVideo;
  return !!v && !v.paused && !v.ended && v.readyState > 0;
}
function awakeHeld() {
  return !!wakeLock || noSleepVideoPlaying();
}
function setAwakeActive(on) {
  awakeActive = !!on;
  if (!awakeStatus) return;
  if (AWAKE_BY_SYSTEM) awakeStatus.textContent = 'Neste iPad a tela fica acesa pelo sistema: Ajustes › Tela e Brilho › Bloqueio Automático › Nunca.';else if (!awakeWanted) awakeStatus.textContent = '';else awakeStatus.textContent = awakeActive ? 'Ativo: a tela não escurece.' : 'Aguardando um toque na tela para ativar…';
}
function enableAwake() {
  return _enableAwake.apply(this, arguments);
}
function _enableAwake() {
  _enableAwake = _asyncToGenerator(_regenerator().m(function _callee3() {
    var v, _t2, _t3;
    return _regenerator().w(function (_context3) {
      while (1) switch (_context3.p = _context3.n) {
        case 0:
          if (!(AWAKE_BY_SYSTEM || !awakeWanted || document.visibilityState !== 'visible')) {
            _context3.n = 1;
            break;
          }
          return _context3.a(2, false);
        case 1:
          if (!('wakeLock' in navigator && navigator.wakeLock && typeof navigator.wakeLock.request === 'function')) {
            _context3.n = 6;
            break;
          }
          _context3.p = 2;
          if (wakeLock) {
            _context3.n = 4;
            break;
          }
          _context3.n = 3;
          return navigator.wakeLock.request('screen');
        case 3:
          wakeLock = _context3.v;
          wakeLock.addEventListener('release', function () {
            wakeLock = null;
            setAwakeActive(awakeHeld());
          });
        case 4:
          setAwakeActive(true);
          return _context3.a(2, true);
        case 5:
          _context3.p = 5;
          _t2 = _context3.v;
        case 6:
          if (!(typeof NoSleep !== 'function')) {
            _context3.n = 7;
            break;
          }
          setAwakeActive(false);
          return _context3.a(2, false);
        case 7:
          _context3.p = 7;
          if (!noSleep) {
            noSleep = new NoSleep();
            v = noSleep.noSleepVideo;
            if (v) {
              v.muted = true;
              v.setAttribute('muted', '');
              v.setAttribute('loop', '');
              v.addEventListener('pause', function () {
                return setAwakeActive(awakeHeld());
              });
              v.addEventListener('playing', function () {
                return setAwakeActive(true);
              });
            }
          }
          if (noSleepVideoPlaying()) {
            _context3.n = 8;
            break;
          }
          _context3.n = 8;
          return noSleep.enable();
        case 8:
          setAwakeActive(noSleep.noSleepVideo ? noSleepVideoPlaying() : !!noSleep.isEnabled);
          _context3.n = 10;
          break;
        case 9:
          _context3.p = 9;
          _t3 = _context3.v;
          setAwakeActive(false);
        case 10:
          return _context3.a(2, awakeActive);
      }
    }, _callee3, null, [[7, 9], [2, 5]]);
  }));
  return _enableAwake.apply(this, arguments);
}
function disableAwake() {
  if (wakeLock) {
    try {
      wakeLock.release();
    } catch (e) {}
    wakeLock = null;
  }
  if (noSleep) {
    try {
      noSleep.disable();
    } catch (e) {}
  }
  setAwakeActive(false);
}
function applyAwakeUI() {
  setHidden(awakeSeg, AWAKE_BY_SYSTEM);
  var _iterator36 = _createForOfIteratorHelper(awakeSeg.querySelectorAll('[data-awake-value]')),
    _step36;
  try {
    for (_iterator36.s(); !(_step36 = _iterator36.n()).done;) {
      var b = _step36.value;
      b.setAttribute('aria-pressed', b.dataset.awakeValue === 'on' === awakeWanted ? 'true' : 'false');
    }
  } catch (err) {
    _iterator36.e(err);
  } finally {
    _iterator36.f();
  }
  setAwakeActive(awakeActive);
}
function armAwakeOnGesture() {
  var retry = function retry() {
    if (awakeWanted && !awakeHeld()) enableAwake();
  };
  for (var _i14 = 0, _arr5 = ['pointerup', 'touchend', 'click', 'keydown']; _i14 < _arr5.length; _i14++) {
    var ev = _arr5[_i14];
    document.addEventListener(ev, retry, {
      passive: true
    });
  }
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && awakeWanted) enableAwake();
});
setInterval(function () {
  if (awakeWanted && document.visibilityState === 'visible' && !awakeHeld()) enableAwake();
}, AWAKE_WATCHDOG_MS);
var awakeSeg = $('awake-seg');
var awakeStatus = $('awake-status');
awakeSeg.addEventListener('click', function (e) {
  var btn = e.target.closest('[data-awake-value]');
  if (!btn) return;
  awakeWanted = btn.dataset.awakeValue === 'on';
  storageSet(AWAKE_KEY, awakeWanted ? 'on' : 'off');
  applyAwakeUI();
  if (awakeWanted) enableAwake();else disableAwake();
  toast(awakeWanted ? 'A tela vai ficar acesa enquanto o deck estiver aberto.' : 'O tablet volta a apagar a tela normalmente.', {
    type: 'info',
    duration: 2500
  });
});
applyAwakeUI();
armAwakeOnGesture();
if (awakeWanted) enableAwake();
function fsElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}
function fsSupported() {
  var el = document.documentElement;
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}
function requestFs() {
  var el = document.documentElement;
  if (typeof el.requestFullscreen === 'function') return el.requestFullscreen();
  try {
    el.webkitRequestFullscreen();
    return Promise.resolve();
  } catch (e) {
    return Promise.reject(e);
  }
}
function exitFs() {
  if (typeof document.exitFullscreen === 'function') return document.exitFullscreen().catch(function () {});
  try {
    if (typeof document.webkitExitFullscreen === 'function') document.webkitExitFullscreen();
  } catch (e) {}
  return Promise.resolve();
}
function refreshFullscreenLabel() {
  var supported = fsSupported();
  btnFullscreen.hidden = !supported;
  var on = !!fsElement();
  btnFullscreenLabel.textContent = on ? 'Sair da tela cheia' : 'Tela cheia';
  document.body.classList.toggle('is-fullscreen', on);
}
function readSafeInsets() {
  var px = function px(v) {
    var n = parseFloat(v);
    return isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  var out = {
    t: 0,
    r: 0,
    b: 0,
    l: 0
  };
  try {
    var probe = $('safe-probe');
    var cs = probe && typeof window.getComputedStyle === 'function' ? window.getComputedStyle(probe) : null;
    if (cs) {
      out.t = px(cs.paddingTop);
      out.r = px(cs.paddingRight);
      out.b = px(cs.paddingBottom);
      out.l = px(cs.paddingLeft);
    }
  } catch (e) {}
  if (navigator.standalone === true && !out.t && !safeAreaEnvSupported()) out.t = 20;
  return out;
}
function safeAreaEnvSupported() {
  try {
    return !!(window.CSS && typeof CSS.supports === 'function' && (CSS.supports('padding-top', 'env(safe-area-inset-top)') || CSS.supports('padding-top', 'constant(safe-area-inset-top)')));
  } catch (e) {
    return false;
  }
}
function unlockOrientation() {
  var so = screen.orientation;
  if (so && typeof so.unlock === 'function') {
    try {
      so.unlock();
    } catch (e) {}
  }
}
function toggleFullscreen() {
  if (!fsSupported()) {
    toast('Tela cheia não disponível neste navegador.', {
      type: 'warning'
    });
    return;
  }
  if (!fsElement()) {
    requestFs().catch(function () {
      return toast('Tela cheia não disponível neste navegador.', {
        type: 'warning'
      });
    });
  } else {
    unlockOrientation();
    exitFs();
  }
}
btnFullscreen.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', refreshFullscreenLabel);
document.addEventListener('webkitfullscreenchange', refreshFullscreenLabel);
function pollStatus() {
  return _pollStatus.apply(this, arguments);
}
function _pollStatus() {
  _pollStatus = _asyncToGenerator(_regenerator().m(function _callee4() {
    var sentAt, res, data, socketAlive, verdict;
    return _regenerator().w(function (_context4) {
      while (1) switch (_context4.n) {
        case 0:
          sentAt = Date.now();
          _context4.n = 1;
          return apiFetch('/api/status');
        case 1:
          res = _context4.v;
          data = res.ok ? res.data : null;
          socketAlive = lastWsMessageAt > sentAt;
          statusFailures = data || socketAlive ? 0 : statusFailures + 1;
          verdict = connectionVerdict({
            state: connectionState,
            statusOk: !!data,
            failures: statusFailures,
            wsStamp: lastWsStatsStamp,
            httpStamp: data && data.hardware ? data.hardware.timestamp : 0,
            silentMs: Date.now() - lastWsMessageAt,
            connectingMs: wsAttemptAt ? Date.now() - wsAttemptAt : 0,
            busy: sessionBusy || pairingShown || !!wsReconnectTimer
          });
          if (!(verdict === 'reconnect')) {
            _context4.n = 2;
            break;
          }
          dropDeadSocket();
          return _context4.a(2);
        case 2:
          if (verdict === 'resume') startSession();
          if (data) {
            _context4.n = 3;
            break;
          }
          return _context4.a(2);
        case 3:
          if (data.ip) {
            serverAddress = "".concat(data.ip, ":").concat(data.port);
            renderConnectionUI();
          }
          if (data.profile && data.profile !== currentProfile) {
            currentProfile = data.profile;
            renderConnectionUI();
          }
          if (data.hardware && !hardwareHud.hasAttribute('hidden')) updateHardwareHud(data.hardware);
        case 4:
          return _context4.a(2);
      }
    }, _callee4);
  }));
  return _pollStatus.apply(this, arguments);
}
var statusTimer = null;
var pairSession = null;
var pairTimer = null;
var sessionBusy = false;
var pairingShown = false;
function startSession() {
  return _startSession.apply(this, arguments);
}
function _startSession() {
  _startSession = _asyncToGenerator(_regenerator().m(function _callee5() {
    var res;
    return _regenerator().w(function (_context5) {
      while (1) switch (_context5.p = _context5.n) {
        case 0:
          if (wsReconnectTimer) {
            clearTimeout(wsReconnectTimer);
            wsReconnectTimer = null;
          }
          if (!sessionBusy) {
            _context5.n = 1;
            break;
          }
          return _context5.a(2);
        case 1:
          sessionBusy = true;
          _context5.p = 2;
          _context5.n = 3;
          return apiFetch('/api/session');
        case 3:
          res = _context5.v;
          if (!(res.ok && res.data && res.data.role === 'guest')) {
            _context5.n = 4;
            break;
          }
          showPairing();
          return _context5.a(2);
        case 4:
          hidePairing();
          initWebSocket();
          pollStatus();
          if (!statusTimer) statusTimer = setInterval(pollStatus, 5000);
        case 5:
          _context5.p = 5;
          sessionBusy = false;
          return _context5.f(5);
        case 6:
          return _context5.a(2);
      }
    }, _callee5, null, [[2,, 5, 6]]);
  }));
  return _startSession.apply(this, arguments);
}
function checkConnectionNow() {
  if (PREVIEW) return;
  if (document.visibilityState === 'hidden' || pairingShown) return;
  if (connectionState === 'connected') {
    pollStatus();
    return;
  }
  if (!sessionBusy && !(ws && ws.readyState === 0)) startSession();
}
function setPairStatus(text, kind) {
  pairStatus.textContent = text || '';
  pairStatus.className = 'pair-status' + (kind ? ' is-' + kind : '');
}
function showPairing() {
  if (statusTimer) {
    clearInterval(statusTimer);
    statusTimer = null;
  }
  if (typeof offlineUiTimer !== 'undefined' && offlineUiTimer) {
    clearTimeout(offlineUiTimer);
    offlineUiTimer = null;
  }
  pairingShown = true;
  document.body.classList.add('is-offline');
  setHidden(deckOverlayMain, true);
  setHidden(pairCard, false);
  setHidden(deckOverlay, false);
  gridEl.setAttribute('aria-busy', 'true');
  pairPin.value = '';
  pairStart();
}
function hidePairing() {
  if (pairTimer) {
    clearTimeout(pairTimer);
    pairTimer = null;
  }
  pairingShown = false;
  pairSession = null;
  setHidden(pairCard, true);
  setHidden(deckOverlayMain, false);
}
function pairRetryIn(ms) {
  if (pairTimer) clearTimeout(pairTimer);
  pairTimer = setTimeout(pairStart, Math.max(1000, ms));
}
function pairStart() {
  return _pairStart.apply(this, arguments);
}
function _pairStart() {
  _pairStart = _asyncToGenerator(_regenerator().m(function _callee6() {
    var res, d, wait;
    return _regenerator().w(function (_context6) {
      while (1) switch (_context6.n) {
        case 0:
          if (pairTimer) {
            clearTimeout(pairTimer);
            pairTimer = null;
          }
          pairSession = null;
          pairSubmit.disabled = true;
          setPairStatus('Pedindo um PIN ao computador…');
          _context6.n = 1;
          return apiFetch('/api/pair/start', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: '{}'
          });
        case 1:
          res = _context6.v;
          d = res.data || {};
          if (!(res.ok && d.id)) {
            _context6.n = 2;
            break;
          }
          pairSession = d.id;
          pairSubmit.disabled = false;
          setPairStatus('O PIN está no gerenciador do computador. Vale por ' + Math.round((d.ttlMs || 120000) / 60000) + ' min.');
          pairRetryIn((d.ttlMs || 120000) + 500);
          try {
            pairPin.focus();
          } catch (e) {}
          return _context6.a(2);
        case 2:
          if (!(res.status === 429)) {
            _context6.n = 3;
            break;
          }
          wait = d.retryAfterMs || 30000;
          setPairStatus('Muitas tentativas. Um PIN novo em ' + Math.ceil(wait / 1000) + ' s.', 'error');
          pairRetryIn(wait + 300);
          return _context6.a(2);
        case 3:
          if (!(res.status === 400)) {
            _context6.n = 4;
            break;
          }
          hidePairing();
          startSession();
          return _context6.a(2);
        case 4:
          setPairStatus(res.status ? d.error || 'O computador recusou o pedido. Tentando de novo…' : 'Sem resposta do computador. Tentando de novo…', 'error');
          pairRetryIn(3000);
        case 5:
          return _context6.a(2);
      }
    }, _callee6);
  }));
  return _pairStart.apply(this, arguments);
}
function pairVerify(_x4) {
  return _pairVerify.apply(this, arguments);
}
function _pairVerify() {
  _pairVerify = _asyncToGenerator(_regenerator().m(function _callee7(e) {
    var pin, res, d, wait;
    return _regenerator().w(function (_context7) {
      while (1) switch (_context7.n) {
        case 0:
          if (e && e.preventDefault) e.preventDefault();
          pin = String(pairPin.value || '').replace(/\D/g, '');
          if (!(pin.length !== 4)) {
            _context7.n = 1;
            break;
          }
          setPairStatus('Digite os 4 dígitos do PIN.', 'error');
          return _context7.a(2);
        case 1:
          if (pairSession) {
            _context7.n = 2;
            break;
          }
          pairStart();
          return _context7.a(2);
        case 2:
          pairSubmit.disabled = true;
          setPairStatus('Conferindo…');
          _context7.n = 3;
          return apiFetch('/api/pair/verify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              id: pairSession,
              pin: pin
            })
          });
        case 3:
          res = _context7.v;
          d = res.data || {};
          if (!(res.ok && d.success)) {
            _context7.n = 4;
            break;
          }
          if (pairTimer) {
            clearTimeout(pairTimer);
            pairTimer = null;
          }
          setPairStatus('Conectado! Carregando o deck…', 'ok');
          setTimeout(function () {
            return location.reload();
          }, 400);
          return _context7.a(2);
        case 4:
          pairPin.value = '';
          if (res.status === 401) {
            setPairStatus('PIN incorreto. ' + (d.attemptsLeft || 0) + ' tentativa(s) restante(s).', 'error');
            pairSubmit.disabled = false;
            try {
              pairPin.focus();
            } catch (e2) {}
          } else if (res.status === 410) {
            setPairStatus('Esse PIN venceu. Pedindo um novo…', 'error');
            pairRetryIn(600);
          } else if (res.status === 429) {
            wait = d.retryAfterMs || 30000;
            setPairStatus('Muitas tentativas. Um PIN novo em ' + Math.ceil(wait / 1000) + ' s.', 'error');
            pairRetryIn(wait + 300);
          } else if (res.status === 400) {
            hidePairing();
            startSession();
          } else {
            setPairStatus(d.error || 'Não foi possível conferir o PIN. Tente de novo.', 'error');
            pairSubmit.disabled = false;
          }
        case 5:
          return _context7.a(2);
      }
    }, _callee7);
  }));
  return _pairVerify.apply(this, arguments);
}
pairForm.addEventListener('submit', pairVerify);
pairPin.addEventListener('input', function () {
  if (!pairSubmit.disabled && String(pairPin.value || '').replace(/\D/g, '').length === 4) pairVerify();
});
renderSkeletonGrid();
renderThemeChoice();
applyTema();
setInterval(applyTema, THEME_TICK_MS);
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') applyTema();
});
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && faceClockTimer !== null) tickFaceClock();
});
applyFontSize(storageGet(FONT_KEY) || 'm');
refreshFullscreenLabel();
var VIEWPORT_RETRY_MS = 500;
var viewportRetryTimer = null;
var viewportApplied = 0;
function pickViewportHeight(win, scr) {
  var vals = [win && win.innerHeight, win && win.document && win.document.documentElement && win.document.documentElement.clientHeight];
  var h = 0;
  for (var i = 0; i < vals.length; i++) {
    var v = Number(vals[i]);
    if (isFinite(v) && v > h) h = v;
  }
  if (typeof PREVIEW !== 'undefined' && PREVIEW) scr = null;
  var side = scr && isFinite(Number(scr.width)) && isFinite(Number(scr.height)) ? Math.min(Number(scr.width), Number(scr.height)) : 0;
  var floor = side > 0 ? side * 0.4 : 200;
  return h >= floor ? Math.round(h) : null;
}
function syncViewportHeight() {
  try {
    var h = pickViewportHeight(window, typeof screen !== 'undefined' ? screen : null);
    if (h === null) {
      if (!viewportRetryTimer) viewportRetryTimer = setTimeout(function () {
        viewportRetryTimer = null;
        syncViewportHeight();
      }, VIEWPORT_RETRY_MS);
      return;
    }
    if (h === viewportApplied) return;
    viewportApplied = h;
    document.documentElement.style.setProperty('--app-h', h + 'px');
  } catch (e) {}
}
syncViewportHeight();
window.addEventListener('resize', syncViewportHeight);
window.addEventListener('resize', function () {
  fontEpoch++;
});
window.addEventListener('orientationchange', function () {
  setTimeout(syncViewportHeight, 300);
});
window.addEventListener('pageshow', function () {
  syncViewportHeight();
  setTimeout(syncViewportHeight, 300);
});
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') {
    syncViewportHeight();
    setTimeout(syncViewportHeight, 300);
  }
});
setInterval(syncViewportHeight, 2000);
window.addEventListener('resize', requestRelayout);
window.addEventListener('orientationchange', function () {
  setTimeout(requestRelayout, 300);
});
window.addEventListener('pageshow', requestRelayout);
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') requestRelayout();
});
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') settle(true);
});
setInterval(requestRelayout, 2000);
var LAYOUT_STRIKES = 2;
var LAYOUT_RELOAD_COOLDOWN_MS = 60000;
var layoutStrikes = 0;
function layoutLooksBroken(key, win) {
  if (!key || !win) return false;
  var h = Number(key.offsetHeight);
  var wh = Number(win.innerHeight);
  return isFinite(h) && isFinite(wh) && wh >= 300 && h > 0 && h < 24;
}
function checkLayoutHealth() {
  if (typeof PREVIEW !== 'undefined' && PREVIEW) return;
  try {
    if (document.visibilityState === 'hidden') return;
    if (connectionState !== 'connected') {
      layoutStrikes = 0;
      return;
    }
    var key = gridEl.querySelector('.deck-key:not([hidden])');
    if (!layoutLooksBroken(key, window)) {
      layoutStrikes = 0;
      return;
    }
    layoutStrikes += 1;
    if (layoutStrikes < LAYOUT_STRIKES) return;
    layoutStrikes = 0;
    var last = Number(sessionStorage.getItem('matdeck-layout-reload-at')) || 0;
    if (Date.now() - last < LAYOUT_RELOAD_COOLDOWN_MS) return;
    reloadWhenServerUp(function () {
      var at = String(Date.now());
      try {
        sessionStorage.setItem('matdeck-layout-reload-at', at);
      } catch (e) {
        return false;
      }
      return sessionStorage.getItem('matdeck-layout-reload-at') === at;
    });
  } catch (e) {}
}
setInterval(checkLayoutHealth, 3000);
var RELOAD_CHECK_MS = 3000;
function reloadWhenServerUp(_x5) {
  return _reloadWhenServerUp.apply(this, arguments);
}
function _reloadWhenServerUp() {
  _reloadWhenServerUp = _asyncToGenerator(_regenerator().m(function _callee8(beforeReload) {
    var res;
    return _regenerator().w(function (_context8) {
      while (1) switch (_context8.n) {
        case 0:
          if (!(typeof PREVIEW !== 'undefined' && PREVIEW)) {
            _context8.n = 1;
            break;
          }
          return _context8.a(2, false);
        case 1:
          _context8.n = 2;
          return apiFetch('/api/status', undefined, RELOAD_CHECK_MS);
        case 2:
          res = _context8.v;
          if (res.ok) {
            _context8.n = 3;
            break;
          }
          return _context8.a(2, false);
        case 3:
          if (!(beforeReload && beforeReload() === false)) {
            _context8.n = 4;
            break;
          }
          return _context8.a(2, false);
        case 4:
          location.reload();
          return _context8.a(2, true);
      }
    }, _callee8);
  }));
  return _reloadWhenServerUp.apply(this, arguments);
}
window.addEventListener('pageshow', checkConnectionNow);
document.addEventListener('visibilitychange', checkConnectionNow);
var PREVIEW_EVENTS = ['loadProfile', 'loadFace', 'updateKey', 'hardwareStats', 'profileList', 'deckConfig'];
function previewLayout() {
  if (!lastLayout) return null;
  var cur = locate(sections()).cur;
  var face = cur.tipo === 'face' && faceLayouts[cur.id] ? faceLayouts[cur.id] : null;
  var res = face || lastLayout.res;
  var g = res.grade;
  var safe = lastLayout.vp.safe;
  var porId = {};
  for (var _i15 = 0, _Object$keys8 = Object.keys(res.porId); _i15 < _Object$keys8.length; _i15++) {
    var id = _Object$keys8[_i15];
    var b = res.porId[id];
    porId[id] = {
      c: b.c,
      r: b.r,
      w: b.w,
      h: b.h,
      x: b.x,
      y: b.y,
      larg: b.larg,
      alt: b.alt,
      pagina: b.pagina
    };
  }
  return {
    tipo: face ? 'face' : 'perfil',
    id: face ? cur.id : currentProfile,
    classe: res.classe,
    vp: {
      w: lastLayout.vp.w,
      h: lastLayout.vp.h,
      safe: {
        t: safe.t,
        r: safe.r,
        b: safe.b,
        l: safe.l
      }
    },
    grade: {
      cols: g.cols,
      rows: g.rows,
      cw: g.cw,
      ch: g.ch,
      gap: g.gap,
      ox: g.ox,
      oy: g.oy
    },
    paginas: res.paginas.map(function (p) {
      return {
        alvos: p.alvos,
        blocos: p.blocos.map(function (b) {
          return b.id;
        })
      };
    }),
    porId: porId,
    avisos: res.avisos.map(String)
  };
}
function postPreview(type, extra) {
  try {
    window.parent.postMessage(Object.assign({
      matdeckPreview: 1,
      type: type
    }, extra), location.origin);
  } catch (e) {}
}
function previewSafeInsets(list) {
  if (!Array.isArray(list)) return null;
  var px = function px(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  return {
    t: px(list[0]),
    r: px(list[1]),
    b: px(list[2]),
    l: px(list[3])
  };
}
function onPreviewMessage(ev) {
  if (!ev || ev.origin !== location.origin || ev.source !== window.parent) return;
  var data = ev.data;
  if (!data || _typeof(data) !== 'object' || data.matdeckPreview !== 1) return;
  switch (data.type) {
    case 'server':
      if (data.msg && _typeof(data.msg) === 'object' && PREVIEW_EVENTS.indexOf(data.msg.event) >= 0) handleServerMessage(data.msg);
      break;
    case 'page':
      if (data.tipo === 'face') {
        if (typeof data.id !== 'string' || !goTo('face', data.id, data.n)) break;
      } else showPage(data.n);
      if (previewReady) postPreview('layout', previewLayout());
      break;
    case 'safe':
      {
        var safe = previewSafeInsets(data.safe);
        if (safe) {
          previewSafe = safe;
          requestRelayout();
        }
        break;
      }
    case 'relayout':
      relayout(true);
      break;
    case 'adjust':
      if (data.ajustes === null || data.ajustes && _typeof(data.ajustes) === 'object' && !Array.isArray(data.ajustes)) {
        previewAdjust = data.ajustes;
        requestRelayout();
      }
      break;
    default:
      break;
  }
}
function startPreview() {
  everConnected = true;
  setConnectionState('connected');
  window.addEventListener('message', onPreviewMessage);
  previewReady = true;
  postPreview('ready', {});
}
if (PREVIEW) startPreview();else startSession();
window.MATDECK_APP_BOOTED = true;

/* dc-lite — petit moteur d'affichage pour les pages du site MRLLS Production.
   Lit le gabarit <template id="dc-root"> et le relie à la classe Component de la page. */
(function () {
  'use strict';

  function DCLogic() {}
  DCLogic.prototype.setState = function (patch, cb) {
    this.state = this.state || {};
    for (var k in patch) { this.state[k] = patch[k]; }
    if (cb) { pending.push(cb); }
    schedule();
  };
  window.DCLogic = DCLogic;

  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var comp = null, root = null, queued = false, pending = [];

  function lookup(path, scope) {
    path = path.trim();
    if (path === 'true') { return true; }
    if (path === 'false') { return false; }
    if (path === 'null') { return null; }
    if (/^-?\d+(\.\d+)?$/.test(path)) { return parseFloat(path); }
    var parts = path.split('.');
    var head = parts[0];
    var v = (scope.locals && Object.prototype.hasOwnProperty.call(scope.locals, head)) ? scope.locals[head] : (scope.vals ? scope.vals[head] : undefined);
    for (var i = 1; i < parts.length && v != null; i++) { v = v[parts[i]]; }
    return v;
  }

  function interp(tpl, scope) {
    return tpl.replace(HOLE, function (m, p) {
      var v = lookup(p, scope);
      return v == null ? '' : String(v);
    });
  }

  function isSingleHole(s) { var m = s.match(/^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/); return m ? m[1] : null; }

  // Compile a list of live nodes (already inserted or in a fragment); returns updater.
  function compile(nodes, locals) {
    var bindings = [];
    var scope = { locals: locals, vals: null };

    function walk(node) {
      if (node.nodeType === 3) {
        if (HOLE.test(node.nodeValue)) {
          HOLE.lastIndex = 0;
          var tpl = node.nodeValue;
          bindings.push(function (s) { var t = interp(tpl, s); if (node.nodeValue !== t) { node.nodeValue = t; } });
        }
        HOLE.lastIndex = 0;
        return;
      }
      if (node.nodeType !== 1) { return; }
      var tag = node.tagName.toLowerCase();
      if (tag === 'sc-for' || tag === 'sc-if') { region(node, tag); return; }
      var attrs = Array.prototype.slice.call(node.attributes);
      attrs.forEach(function (a) {
        var name = a.name, val = a.value;
        if (name.indexOf('hint-') === 0) { node.removeAttribute(name); return; }
        if (name.indexOf('on') === 0 && val.indexOf('{{') !== -1) {
          node.removeAttribute(name);
          var path = isSingleHole(val);
          var evt = name.slice(2).toLowerCase();
          node.addEventListener(evt, function (e) {
            var fn = lookup(path, scope);
            if (typeof fn === 'function') { fn(e); }
          });
          return;
        }
        if (val.indexOf('{{') !== -1) {
          node.removeAttribute(name);
          bindings.push(function (s) {
            var t = interp(val, s);
            if (node.getAttribute(name) !== t) { node.setAttribute(name, t); }
          });
        }
      });
      Array.prototype.slice.call(node.childNodes).forEach(walk);
    }

    function region(el, kind) {
      var anchor = document.createComment(kind);
      var tplEl = document.createElement('template');
      tplEl.innerHTML = el.innerHTML;
      var listPath = isSingleHole(el.getAttribute(kind === 'sc-for' ? 'list' : 'value') || '');
      var asName = el.getAttribute('as') || 'item';
      el.parentNode.replaceChild(anchor, el);
      var items = [], lastKey = null, shown = false, child = null;

      function clear() {
        items.forEach(function (it) { it.nodes.forEach(function (n) { if (n.parentNode) { n.parentNode.removeChild(n); } }); });
        items = [];
      }
      function build(extraLocals) {
        var frag = tplEl.content.cloneNode(true);
        var nodes = Array.prototype.slice.call(frag.childNodes);
        var loc = {};
        for (var k in locals) { loc[k] = locals[k]; }
        for (var k2 in extraLocals) { loc[k2] = extraLocals[k2]; }
        var up = compile(nodes, loc);
        anchor.parentNode.insertBefore(frag, anchor);
        return { nodes: nodes, up: up, loc: loc };
      }

      bindings.push(function (s) {
        var v = lookup(listPath, s);
        if (kind === 'sc-if') {
          if (v && !shown) { child = build({}); shown = true; }
          else if (!v && shown) { child.nodes.forEach(function (n) { if (n.parentNode) { n.parentNode.removeChild(n); } }); child = null; shown = false; }
          if (child) { child.up(s.vals); }
          return;
        }
        var list = Array.isArray(v) ? v : [];
        var key;
        try { key = JSON.stringify(list); } catch (e) { key = String(Math.random()); }
        if (key !== lastKey || items.length !== list.length) {
          clear();
          list.forEach(function (it) { var o = {}; o[asName] = it; items.push(build(o)); });
          lastKey = key;
        }
        list.forEach(function (it, i) { items[i].loc[asName] = it; items[i].up(s.vals); });
      });
    }

    nodes.forEach(walk);
    return function update(vals) {
      scope.vals = vals;
      bindings.forEach(function (b) { b(scope); });
    };
  }

  function render() {
    queued = false;
    var vals = comp.renderVals ? comp.renderVals() : {};
    root(vals);
    var cbs = pending; pending = [];
    cbs.forEach(function (cb) { try { cb(); } catch (e) { console.error(e); } });
  }
  function schedule() {
    if (!root || queued) { return; }
    queued = true;
    Promise.resolve().then(render);
  }

  function mount() {
    var tpl = document.getElementById('dc-root');
    if (!tpl) { return; }
    var Ctor = (typeof Component !== 'undefined') ? Component : DCLogic; // eslint-disable-line no-undef
    comp = new Ctor();
    comp.state = comp.state || {};
    comp.props = comp.props || {};
    var frag = tpl.content.cloneNode(true);
    var nodes = Array.prototype.slice.call(frag.childNodes);
    root = compile(nodes, {}); // compiled while still inert, so no {{ }} URL is ever requested
    tpl.parentNode.insertBefore(frag, tpl);
    render();
    if (comp.componentDidMount) { comp.componentDidMount(); }
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', mount); } else { mount(); }
})();

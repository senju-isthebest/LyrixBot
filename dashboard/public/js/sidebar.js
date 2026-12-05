(function () {
  var sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;

  var links = Array.prototype.slice.call(sidebar.querySelectorAll('.nav-link'));
  var groups = Array.prototype.slice.call(sidebar.querySelectorAll('.nav-group'));
  var navScroll = sidebar.querySelector('.nav-scroll');
  var filterInput = document.getElementById('sidebar-filter');
  var emptyState = document.getElementById('nav-empty-state');

  var path = window.location.pathname;
  var bestMatch = null;
  links.forEach(function (link) {
    var href = link.getAttribute('href');
    if (!href || href.indexOf('http') === 0 || link.hasAttribute('target')) return;
    if (path === href || (href !== '/' && path.indexOf(href + '/') === 0)) {
      if (!bestMatch || href.length > bestMatch.getAttribute('href').length) bestMatch = link;
    }
  });
  if (bestMatch) {
    bestMatch.classList.add('active');
    bestMatch.setAttribute('aria-current', 'page');
    var parentGroup = bestMatch.closest('.nav-group');
    if (parentGroup) parentGroup.classList.add('nav-group-force-open');
  }

  var STORAGE_KEY = 'lyrix-sidebar-collapsed';
  var collapsed = {};
  var hasSaved = false;
  try { var raw = localStorage.getItem(STORAGE_KEY); hasSaved = raw !== null; collapsed = JSON.parse(raw || '{}') || {}; } catch (e) { collapsed = {}; }

  function persist() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(collapsed)); } catch (e) { /* ignore */ } }

  groups.forEach(function (group) {
    var key = group.dataset.group;
    var header = group.querySelector('.nav-group-header');
    var items = group.querySelector('.nav-group-items');
    if (!header || !items) return;

    var force = group.classList.contains('nav-group-force-open');
    var shouldCollapse = hasSaved ? (!!collapsed[key] && !force) : !force;
    if (shouldCollapse) {
      group.classList.add('nav-group-collapsed');
      header.setAttribute('aria-expanded', 'false');
    }

    header.addEventListener('click', function () {
      if (!hasSaved) {
        groups.forEach(function (g) { collapsed[g.dataset.group] = g.classList.contains('nav-group-collapsed'); });
        hasSaved = true;
      }
      var isCollapsed = group.classList.toggle('nav-group-collapsed');
      header.setAttribute('aria-expanded', String(!isCollapsed));
      collapsed[key] = isCollapsed;
      persist();
    });
  });

  var NAV_KEY = 'lyrix-nav-scroll';
  if (navScroll) {
    try { var y = parseInt(sessionStorage.getItem(NAV_KEY) || '0', 10); if (y > 0) navScroll.scrollTop = y; } catch (e) { /* ignore */ }
    if (bestMatch) { // الرابط النشط يجب أن يكون ظاهراً
      var lr = bestMatch.getBoundingClientRect(), nr = navScroll.getBoundingClientRect();
      if (lr.top < nr.top || lr.bottom > nr.bottom) bestMatch.scrollIntoView({ block: 'center' });
    }
    var saveNav = function () { try { sessionStorage.setItem(NAV_KEY, String(navScroll.scrollTop)); } catch (e) { /* ignore */ } };
    links.forEach(function (l) { l.addEventListener('click', saveNav); });
    window.addEventListener('pagehide', saveNav);
  }

  if (filterInput) {
    filterInput.addEventListener('input', function () {
      var q = filterInput.value.trim().toLowerCase();
      var anyVisible = false;

      groups.forEach(function (group) {
        var items = Array.prototype.slice.call(group.querySelectorAll('.nav-link'));
        var groupHasMatch = false;

        items.forEach(function (link) {
          var label = (link.dataset.label || link.textContent || '').toLowerCase();
          var match = !q || label.indexOf(q) !== -1;
          link.classList.toggle('hidden', !match);
          if (match) groupHasMatch = true;
        });

        group.classList.toggle('hidden', !groupHasMatch);
        if (groupHasMatch) {
          anyVisible = true;
          if (q) group.classList.remove('nav-group-collapsed');
          else if (collapsed[group.dataset.group] || (!hasSaved && !group.classList.contains('nav-group-force-open'))) group.classList.add('nav-group-collapsed');
        }
      });

      if (emptyState) emptyState.classList.toggle('hidden', anyVisible || !q);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var toggleBtn = document.getElementById('sidebar-toggle');
    var backdrop = document.getElementById('sidebar-backdrop');
    function closeMobileSidebar() {
      sidebar.classList.remove('sidebar-open');
      if (backdrop) backdrop.classList.remove('sidebar-open');
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    }
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        var isOpen = sidebar.classList.toggle('sidebar-open');
        if (backdrop) backdrop.classList.toggle('sidebar-open', isOpen);
        toggleBtn.setAttribute('aria-expanded', String(isOpen));
      });
    }
    if (backdrop) backdrop.addEventListener('click', closeMobileSidebar);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMobileSidebar(); });
    links.forEach(function (link) { link.addEventListener('click', closeMobileSidebar); });
  });
})();

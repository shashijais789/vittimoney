// tools-filter.js — category chips and search for the public tools catalogue.
// The plan only wants these controls once the catalogue grows past eight tools,
// so the markup ships hidden and this script is the only thing that reveals it.
// With JS off, the plain grid stays fully usable and no controls appear.
(function () {
  'use strict';

  var THRESHOLD = 8;

  var panel = document.querySelector('[data-tools-filter]');
  var cards = Array.prototype.slice.call(document.querySelectorAll('[data-tool-card]'));
  if (!panel || !cards.length) return;

  // Small catalogue: keep the controls hidden (the attribute is already in the
  // HTML) and leave the grid untouched.
  if (cards.length <= THRESHOLD) {
    panel.hidden = true;
    return;
  }

  var searchInput = panel.querySelector('[data-tools-search]');
  var status = panel.querySelector('[data-tools-status]');
  var chips = Array.prototype.slice.call(panel.querySelectorAll('[data-filter]'));

  // Group headings belong to the grid that follows them; they are hidden when
  // every card in their grid is filtered out.
  var groups = [];
  Array.prototype.forEach.call(document.querySelectorAll('.grid'), function (grid) {
    var visibleCards = cards.filter(function (card) { return grid.contains(card); });
    if (!visibleCards.length) return;
    var heading = grid.previousElementSibling;
    groups.push({
      grid: grid,
      heading: heading && heading.classList.contains('group-head') ? heading : null,
      cards: visibleCards
    });
  });

  var activeCategory = 'all';

  function cardMatches(card, term) {
    var category = card.getAttribute('data-cat') || '';
    if (activeCategory !== 'all' && category !== activeCategory) return false;
    if (!term) return true;
    return card.textContent.toLowerCase().indexOf(term) > -1;
  }

  function apply() {
    var term = (searchInput && searchInput.value || '').trim().toLowerCase();
    var shown = 0;

    cards.forEach(function (card) {
      var match = cardMatches(card, term);
      card.hidden = !match;
      if (match) shown += 1;
    });

    groups.forEach(function (group) {
      var anyVisible = group.cards.some(function (card) { return !card.hidden; });
      group.grid.hidden = !anyVisible;
      if (group.heading) group.heading.hidden = !anyVisible;
    });

    if (status) {
      status.textContent = shown === cards.length
        ? 'Showing all ' + cards.length + ' tools.'
        : 'Showing ' + shown + ' of ' + cards.length + ' tools.';
    }
  }

  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      activeCategory = chip.getAttribute('data-filter') || 'all';
      chips.forEach(function (other) {
        other.setAttribute('aria-pressed', other === chip ? 'true' : 'false');
      });
      apply();
    });
  });

  if (searchInput) searchInput.addEventListener('input', apply);

  panel.hidden = false;
  apply();
})();

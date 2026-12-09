(() => {
  const data = window.SchemaExplorer;
  const $ = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const escapeHtml = (value) => String(value).replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]));

  function tableCard(name) {
    const group = data.groups.find((item) => item.tables.includes(name))?.name || 'Schema';
    const columns = data.tables[name].map((column) => {
      const split = column.indexOf(' ');
      return `<div><span>${escapeHtml(column.slice(0, split))}</span><span>${escapeHtml(column.slice(split + 1))}</span></div>`;
    }).join('');
    return `<article class="card"><span class="group">${escapeHtml(group)}</span><h3>${escapeHtml(name)}</h3><p>${data.tables[name].length} inspected columns</p><div class="columns">${columns}</div></article>`;
  }

  function render() {
    $('#domain-grid').innerHTML = data.groups.map((group) => `<article class="card"><span class="group">${escapeHtml(group.name)}</span><h3>${group.tables.length} tables</h3><p>${group.tables.map(escapeHtml).join(' · ')}</p></article>`).join('');
    const tableGrid = $('#table-grid');
    const drawTables = () => {
      const query = ($('#table-search').value || '').toLowerCase();
      tableGrid.innerHTML = Object.keys(data.tables).filter((name) => name.toLowerCase().includes(query)).map(tableCard).join('');
    };
    $('#table-search').addEventListener('input', drawTables);
    drawTables();
    $('#relation-list').innerHTML = data.relations.map(([from, to, label]) => `<div class="relation"><b>${escapeHtml(from)}</b> → <b>${escapeHtml(to)}</b><span> · ${escapeHtml(label)}</span></div>`).join('');
    const core = ['Users', 'Properties', 'RentalRequests', 'Rentals', 'RoommateProfiles', 'PartialOffers'];
    const diagramGrid = $('#diagram-grid');
    const drawDiagram = () => {
      const names = $('#diagram-toggle').dataset.core === '1' ? core : Object.keys(data.tables);
      diagramGrid.innerHTML = names.map((name) => `<div class="node"><strong>${escapeHtml(name)}</strong>${data.tables[name].slice(0, 5).map((column) => `<small>${escapeHtml(column)}</small>`).join('')}</div>`).join('');
    };
    $('#diagram-toggle').addEventListener('click', () => {
      $('#diagram-toggle').dataset.core = $('#diagram-toggle').dataset.core === '1' ? '0' : '1';
      drawDiagram();
    });
    drawDiagram();
    $('#sql-notes').textContent = `-- Inspected SQL Server schema
-- Tables: ${Object.keys(data.tables).length}
-- Documented references: ${data.relations.length}

Key rules:
- Properties.Id is an IDENTITY integer.
- User and relationship identifiers are nvarchar(64).
- Prices use decimal precision and must be positive.
- JSON fields are protected with ISJSON checks.
- Listing fees are stored separately from rent payments.
- Rentals reference an approved RentalRequest.
- Roommate offers are derived from an existing Rental.`;
    all('.tab').forEach((button) => button.addEventListener('click', () => {
      all('.tab').forEach((item) => item.classList.toggle('active', item === button));
      all('[data-panel]').forEach((panel) => { panel.hidden = panel.dataset.panel !== button.dataset.view; });
    }));
  }
  render();
})();

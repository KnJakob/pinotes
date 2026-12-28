/* ═══════════════════════════════════════════════
   STATE
   ═══════════════════════════════════════════════ */
let currentNoteId   = null;
let currentFolderId = null;
let folders         = [];
let saveTimer       = null;
let isDirty         = false;

/* ═══════════════════════════════════════════════
   INIT
   ═══════════════════════════════════════════════ */
async function init() {
  await loadFolders();
  // Auto-open Quick Notes and load/create the first note
  const qn = folders.find(f => f.id === 'quick-notes');
  if (qn) {
    await selectFolder('quick-notes', false); // load notes list silently
    const notes = await fetchNotes('quick-notes');
    if (notes.length > 0) {
      await openNote(notes[0].id);
    } else {
      await createNote(false); // create silently without opening panel
    }
  }
}

/* ═══════════════════════════════════════════════
   API HELPERS
   ═══════════════════════════════════════════════ */
async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch('/api' + path, opts);
  return r.json();
}

async function fetchNotes(folderId) {
  return api(`/folders/${folderId}/notes`);
}

/* ═══════════════════════════════════════════════
   FOLDERS
   ═══════════════════════════════════════════════ */
async function loadFolders() {
  folders = await api('/folders');
  renderFolderList();
}

function renderFolderList() {
  const list = document.getElementById('folder-list');
  list.innerHTML = '';
  folders.forEach(f => {
    const el = document.createElement('div');
    el.className = 'folder-item' + (f.id === currentFolderId ? ' active' : '');
    el.innerHTML = `
      <span class="folder-icon">${f.icon}</span>
      <div class="folder-info">
        <div class="folder-name">${esc(f.name)}</div>
        <div class="folder-count">${f.note_count} Notiz${f.note_count !== 1 ? 'en' : ''}</div>
      </div>
      <span class="folder-chevron">›</span>`;
    el.onclick = () => selectFolder(f.id);
    list.appendChild(el);
  });
}

async function selectFolder(folderId, openPanel = true) {
  currentFolderId = folderId;
  renderFolderList();
  const folder = folders.find(f => f.id === folderId);
  document.getElementById('notes-folder-title').textContent = folder ? folder.name : '';
  // load notes
  const notes = await fetchNotes(folderId);
  renderNoteList(notes);
  showNotesView();
  if (openPanel) openSidePanel();
}

/* ═══════════════════════════════════════════════
   NOTES LIST
   ═══════════════════════════════════════════════ */
function renderNoteList(notes) {
  const list = document.getElementById('note-list');
  list.innerHTML = '';
  if (notes.length === 0) {
    list.innerHTML = '<div style="padding:20px 16px;color:var(--text-placeholder);font-size:13px;text-align:center">Noch keine Notizen</div>';
    return;
  }
  notes.forEach(n => {
    const el = document.createElement('div');
    el.className = 'note-card' + (n.id === currentNoteId ? ' active' : '');
    el.innerHTML = `
      <div class="note-card-title">${esc(n.title) || 'Ohne Titel'}</div>
      <div class="note-card-preview">${esc(n.preview) || '—'}</div>
      <div class="note-card-date">${formatDate(n.updated)}</div>`;
    el.onclick = () => openNote(n.id);
    list.appendChild(el);
  });
}

/* ═══════════════════════════════════════════════
   OPEN / CREATE NOTE
   ═══════════════════════════════════════════════ */
async function openNote(noteId) {
  if (isDirty) await saveCurrentNote();
  const note = await api(`/notes/${noteId}`);
  currentNoteId = noteId;
  hideTodos();

  document.getElementById('note-title-input').value = note.title === 'New Note' ? '' : note.title;
  document.getElementById('editor').innerHTML = note.content || '';
  updateDateLine(note.updated);
  updateToolbarTitle(note.title, note.folder_id);

  // show editor, hide empty state
  setEditorVisible(true);

  closeSidePanel();
  document.getElementById('note-title-input').focus();

  // highlight active card
  document.querySelectorAll('.note-card').forEach(c => {
    c.classList.toggle('active', c.onclick && c.getAttribute('data-id') === noteId);
  });
  // refresh note list highlight
  if (currentFolderId) {
    const notes = await fetchNotes(currentFolderId);
    renderNoteList(notes);
  }
}

async function createNote(openPanel = true) {
  if (!currentFolderId) currentFolderId = 'quick-notes';
  if (isDirty) await saveCurrentNote();
  const note = await api(`/folders/${currentFolderId}/notes`, 'POST');
  currentNoteId = note.id;
  hideTodos();

  document.getElementById('note-title-input').value = '';
  document.getElementById('editor').innerHTML = '';
  updateDateLine(note.updated);
  updateToolbarTitle('Neue Notiz', currentFolderId);
  setEditorVisible(true);

  await loadFolders(); // refresh counts
  if (currentFolderId) {
    const notes = await fetchNotes(currentFolderId);
    renderNoteList(notes);
  }

  closeSidePanel();
  document.getElementById('note-title-input').focus();
}

/* ═══════════════════════════════════════════════
   SAVE
   ═══════════════════════════════════════════════ */
function scheduleSave() {
  isDirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCurrentNote, parseInt(getComputedStyle(document.documentElement)
    .getPropertyValue('--save-delay')) || 800);
}

async function saveCurrentNote() {
  if (!currentNoteId || !isDirty) return;
  isDirty = false;
  clearTimeout(saveTimer);
  document.querySelectorAll('#editor input[type="checkbox"]').forEach(cb => {
    cb.checked ? cb.setAttribute('checked', '') : cb.removeAttribute('checked');
  });
  const title = document.getElementById('note-title-input').value.trim() || 'Ohne Titel';
  const content = document.getElementById('editor').innerHTML;
  let note;
  try {
    note = await api(`/notes/${currentNoteId}`, 'PUT', { title, content });
    if (note.error) throw new Error(note.error);
  } catch (e) {
    // keep the text marked as unsaved and try again later
    isDirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveCurrentNote, 5000);
    showSaveIndicator(false);
    return;
  }
  updateToolbarTitle(note.title, note.folder_id);
  updateDateLine(note.updated);
  showSaveIndicator();
  // refresh sidebar if visible
  if (currentFolderId) {
    const notes = await fetchNotes(currentFolderId);
    renderNoteList(notes);
    await loadFolders();
  }
}

function showSaveIndicator(ok = true) {
  const el = document.getElementById('save-indicator');
  el.textContent = ok ? '✓ Gespeichert' : '⚠ Nicht gespeichert';
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 2000);
}

/* ═══════════════════════════════════════════════
   FORMAT COMMANDS
   (hier neue Formatierungen ergänzen)
   ═══════════════════════════════════════════════ */
function fmt(cmd, value = null) {
  if(cmd == 'insertHTML' && value == 'input') {
    value = '<input type="checkbox" class="checkbox">';
  }
  if (cmd === 'formatBlock' && value) {
    const isActive = isHeadingActive(value.toUpperCase());
    value = isActive ? 'p' : value;
  }

  document.getElementById('editor').focus();
  document.execCommand(cmd, false, value);
  updateFmtButtons();
  scheduleSave();
}

function updateFmtButtons() {
  document.getElementById('fmt-bold').classList.toggle('active',   document.queryCommandState('bold'));
  document.getElementById('fmt-italic').classList.toggle('active', document.queryCommandState('italic'));
  document.getElementById('fmt-ul').classList.toggle('active',     document.queryCommandState('insertUnorderedList'));
  document.getElementById('fmt-ol').classList.toggle('active',     document.queryCommandState('insertOrderedList'));
  updateHeadingButtons();
}

function updateHeadingButtons() {
  const selection = window.getSelection();
  if (!selection.rangeCount) {
    ['fmt-h1', 'fmt-h2', 'fmt-h3'].forEach(id => {
      document.getElementById(id).classList.remove('active');
    });
    return;
  }

  const container = selection.getRangeAt(0).startContainer;
  let element = container.nodeType === Node.TEXT_NODE ? container.parentElement : container;

  // Traverse up to find heading or paragraph
  while (element && element !== document.getElementById('editor')) {
    if (element.tagName === 'H1' || element.tagName === 'H2' || element.tagName === 'H3') {
      ['fmt-h1', 'fmt-h2', 'fmt-h3'].forEach((id, index) => {
        document.getElementById(id).classList.toggle('active', element.tagName === `H${index + 1}`);
      });
      return;
    }
    element = element.parentElement;
  }

  // Default to paragraph (no heading active)
  ['fmt-h1', 'fmt-h2', 'fmt-h3'].forEach(id => {
    document.getElementById(id).classList.remove('active');
  });
}

function isHeadingActive(tag) {
  const editor = document.getElementById('editor');
  const selection = window.getSelection();
  if (!selection.rangeCount) return false;

  let node = selection.getRangeAt(0).startContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;

  while (node && node !== editor) {
    if (node.tagName === tag) return true;
    node = node.parentElement;
  }
  return false;
}

/* ═══════════════════════════════════════════════
   SIDE PANEL
   ═══════════════════════════════════════════════ */
function openSidePanel() {
  document.getElementById('side-panel').classList.add('open');
  document.getElementById('overlay').style.display = 'block';
  requestAnimationFrame(() => document.getElementById('overlay').classList.add('visible'));
}

function closeSidePanel() {
  document.getElementById('side-panel').classList.remove('open');
  const ov = document.getElementById('overlay');
  ov.classList.remove('visible');
  setTimeout(() => { ov.style.display = 'none'; }, 250);
}

function showFolderView() {
  document.getElementById('folders-view').classList.remove('hidden');
  document.getElementById('notes-view').classList.remove('visible');
}

function showNotesView() {
  document.getElementById('folders-view').classList.add('hidden');
  document.getElementById('notes-view').classList.add('visible');
}

/* ═══════════════════════════════════════════════
   MODAL
   ═══════════════════════════════════════════════ */
function openNewFolderModal() {
  const sheet = document.getElementById('modal-sheet');
  sheet.innerHTML = `
    <div class="modal-title">Neuer Ordner</div>
    <input class="modal-input" id="new-folder-name" placeholder="Ordnername" type="text" autocomplete="off">
    <div class="modal-btn-row">
      <button class="modal-btn secondary" onclick="closeModal()">Abbrechen</button>
      <button class="modal-btn primary"   onclick="submitNewFolder()">Erstellen</button>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('visible');
  setTimeout(() => document.getElementById('new-folder-name').focus(), 100);
}

async function submitNewFolder() {
  const name = document.getElementById('new-folder-name').value.trim();
  if (!name) return;
  await api('/folders', 'POST', { name, icon: '📁' });
  await loadFolders();
  closeModal();
}

function closeModal(event) {
  if (event && event.target !== document.getElementById('modal-backdrop')) return;
  document.getElementById('modal-backdrop').classList.remove('visible');
}

/* ═══════════════════════════════════════════════
   TODOS
   ═══════════════════════════════════════════════ */
let todos = [];
const PRIORITY_LABEL = { high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };

async function showTodos() {
  await saveCurrentNote();
  document.getElementById('app').classList.add('todos-open');
  document.getElementById('note-title-display').textContent = 'Todos';
  document.getElementById('folder-badge').textContent = '';
  closeSidePanel();
  await loadTodos();
}

function hideTodos() {
  document.getElementById('app').classList.remove('todos-open');
}

async function loadTodos() {
  todos = await api('/todos'); // server sorts
  renderTodos();
}

function renderTodos() {
  const list = document.getElementById('todo-list');
  list.innerHTML = '';
  if (todos.length === 0) {
    list.innerHTML = '<div style="padding:20px 16px;color:var(--text-placeholder);font-size:13px;text-align:center">Noch keine Todos</div>';
    return;
  }
  const today = new Date().toLocaleDateString('sv'); // YYYY-MM-DD, local
  todos.forEach(t => {
    const overdue = t.due && !t.done && t.due < today;
    const el = document.createElement('div');
    el.className = 'todo-item' + (t.done ? ' done' : '');
    el.innerHTML = `
      <input type="checkbox" class="checkbox" ${t.done ? 'checked' : ''}>
      <span class="todo-prio ${t.priority}" title="${PRIORITY_LABEL[t.priority]}"></span>
      <span class="todo-text">${esc(t.text)}</span>
      ${t.due ? `<span class="todo-due${overdue ? ' overdue' : ''}">${formatDue(t.due)}</span>` : ''}`;
    const cb = el.querySelector('input');
    cb.onclick = e => e.stopPropagation();
    cb.onchange = () => toggleTodo(t.id, cb.checked);
    el.onclick = () => openTodoModal(t.id);
    list.appendChild(el);
  });
}

async function toggleTodo(id, done) {
  await api(`/todos/${id}`, 'PUT', { done });
  await loadTodos();
}

function openTodoModal(id = null) {
  const t = todos.find(x => x.id === id);
  const opt = p => `<option value="${p}"${(t ? t.priority : 'medium') === p ? ' selected' : ''}>${PRIORITY_LABEL[p]}</option>`;
  document.getElementById('modal-sheet').innerHTML = `
    <div class="modal-title">${t ? 'Todo bearbeiten' : 'Neues Todo'}</div>
    <input class="modal-input" id="todo-text" placeholder="Was ist zu tun?" type="text" autocomplete="off" value="${t ? esc(t.text).replace(/"/g, '&quot;') : ''}">
    <select class="modal-input todo-field" id="todo-priority">${opt('high')}${opt('medium')}${opt('low')}</select>
    <input class="modal-input todo-field" id="todo-due" type="date" value="${t && t.due ? t.due : ''}">
    <div class="modal-btn-row">
      ${t ? `<button class="modal-btn secondary" onclick="deleteTodo('${t.id}')">Löschen</button>` : ''}
      <button class="modal-btn secondary" onclick="closeModal()">Abbrechen</button>
      <button class="modal-btn primary" onclick="submitTodo(${t ? `'${t.id}'` : 'null'})">Speichern</button>
    </div>`;
  document.getElementById('modal-backdrop').classList.add('visible');
  if (!t) setTimeout(() => document.getElementById('todo-text').focus(), 100);
}

async function submitTodo(id) {
  const text = document.getElementById('todo-text').value.trim();
  if (!text) return;
  const body = {
    text,
    priority: document.getElementById('todo-priority').value,
    due: document.getElementById('todo-due').value || null
  };
  await (id ? api(`/todos/${id}`, 'PUT', body) : api('/todos', 'POST', body));
  closeModal();
  await loadTodos();
}

async function deleteTodo(id) {
  await api(`/todos/${id}`, 'DELETE');
  closeModal();
  await loadTodos();
}

function formatDue(due) {
  return new Date(due + 'T00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}

/* ═══════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════ */
function setEditorVisible(visible) {
  document.getElementById('note-title-input').style.display = visible ? '' : 'none';
  document.getElementById('note-date-line').style.display  = visible ? '' : 'none';
  document.getElementById('editor').style.display          = visible ? '' : 'none';
  document.getElementById('empty-state').classList.toggle('visible', !visible);
}

function updateToolbarTitle(title, folderId) {
  document.getElementById('note-title-display').textContent = title || 'Neue Notiz';
  const folder = folders.find(f => f.id === folderId);
  document.getElementById('folder-badge').textContent = folder ? folder.name : '';
}

function updateDateLine(iso) {
  const d = new Date(iso + 'Z');
  document.getElementById('note-date-line').textContent = d.toLocaleString('de-DE', {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit'
  });
}

function formatDate(iso) {
  const d = new Date(iso + 'Z');
  const now = new Date();
  const diff = (now - d) / 1000;
  if (diff < 60)   return 'Gerade eben';
  if (diff < 3600) return `Vor ${Math.floor(diff/60)} Min.`;
  if (diff < 86400 && d.getDate() === now.getDate()) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}

function esc(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* ═══════════════════════════════════════════════
   EVENT LISTENERS
   ═══════════════════════════════════════════════ */
document.getElementById('menu-btn').addEventListener('click', () => {
  saveCurrentNote();
  showFolderView();
  openSidePanel();
});

document.getElementById('panel-close').addEventListener('click', closeSidePanel);
document.getElementById('overlay').addEventListener('click', closeSidePanel);

document.getElementById('note-title-input').addEventListener('input', function () {
  // auto-resize
  this.style.height = 'auto';
  this.style.height = this.scrollHeight + 'px';
  scheduleSave();
});

document.getElementById('editor').addEventListener('input', () => {
  scheduleSave();
  updateFmtButtons();
});

document.getElementById('editor').addEventListener('keyup', updateFmtButtons);
document.getElementById('editor').addEventListener('mouseup', updateFmtButtons);
document.getElementById('editor').addEventListener('selectionchange', updateFmtButtons);

// save on visibility change (phone locks / switches app)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveCurrentNote();
});

// prevent accidental navigation
window.addEventListener('beforeunload', () => {
  if (isDirty) saveCurrentNote();
});

/* ═══════════════════════════════════════════════
   START
   ═══════════════════════════════════════════════ */
setEditorVisible(false);
init();

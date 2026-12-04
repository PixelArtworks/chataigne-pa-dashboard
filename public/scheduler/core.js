/* ════════════════════════════════════════════════════════════════════════════
   Scheduler — core
   ────────────────
   Application logic: calendar rendering, routine library + editor, one-off
   event editor, assignment modal, scheduler tick, enable toggle, settings.

   Knows NOTHING about Chataigne / Medialon / TCP / WebSocket protocols.
   Sends actions and mirror-state via the Backend abstraction; loads/saves
   state via the Store abstraction.

   Both abstractions are wired in at the very top so adding a future backend
   (Medialon, Alcorn McBride) or swapping the store (SQLite via bridge) is a
   one-line change.
════════════════════════════════════════════════════════════════════════════ */
'use strict';

import { createLocalStorageStore } from './store.js';
import { createBackend } from './backend.js';

/* ── Constants ─────────────────────────────────────────────────────────── */
const CHECK_INTERVAL          = 10_000;       // ms — scheduler tick cadence
const NEXT_BADGE_INTERVAL     = 15_000;       // ms — next-event refresh cadence
const LOG_MAX                 = 50;
const CLASH_LOOKAHEAD_DAYS    = 60;
const NEXT_LOOKAHEAD_DAYS     = 14;
const DEFAULT_ROUTINE_COLOURS = [
  '#3aaa7a', '#4a8adf', '#7a5adf', '#e8a040',
  '#e85050', '#e84a9a', '#40c8e8', '#888888',
];

/* ── Wiring (the only place that knows what backend/store we use) ─────── */
const store   = createLocalStorageStore();
const backend = createBackend();   // auto-picks Bridge vs. DirectChataigne

/* ── State ─────────────────────────────────────────────────────────────── */
const initial    = store.load();
let events       = initial.events;
let routines     = initial.routines;
let assignments  = initial.assignments;
let settings     = initial.settings;

let firedLog            = [];
let calendar            = null;
let lastBroadcastNext   = '';
let editingId           = null;
let selectedColor       = '#3aaa7a';
let selectedDays        = new Set();
let logOpen             = false;

let routineLibraryOpen  = true;
let editingRoutineId    = null;
let editingRoutineEventId = null;
let editingAssignId     = null;
let routineEditorColor  = DEFAULT_ROUTINE_COLOURS[0];
let routineEventColor   = DEFAULT_ROUTINE_COLOURS[0];
let assignSelectedDays  = new Set();

let presetGroups        = [];

/** Draft of the routine currently being edited.  Deep-cloned on open so
 *  Cancel cleanly discards changes; committed onto `routines` on Save. */
let _draftRoutine = null;
function routineDraft() { return _draftRoutine; }

/* ════════════════════════════════════════════════════════════════════════
   Utilities
════════════════════════════════════════════════════════════════════════ */
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function pad(n) { return String(n).padStart(2, '0'); }
function todayYMD() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
function nowKey() {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth()+1)}-${pad(n.getDate())}T${pad(n.getHours())}:${pad(n.getMinutes())}`;
}
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/** Translucent rgba() string from a #rrggbb hex (passthrough otherwise). */
function dimmedRgba(hex, alpha = 0.45) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function persist() {
  store.save({ events, routines, assignments, settings });
}

function getRoutine(id) { return routines.find(r => r.id === id) || null; }

/* ════════════════════════════════════════════════════════════════════════
   Recurrence helpers (shared by events and assignments)
════════════════════════════════════════════════════════════════════════ */
function recurrenceMatchesDate(item, date) {
  if (!item.enabled) return false;
  const ymd = `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
  if (item.type === 'once') return item.date === ymd;
  if (item.startDate && ymd < item.startDate) return false;
  const dow = date.getDay();
  if (item.type === 'daily')    return true;
  if (item.type === 'weekdays') return dow >= 1 && dow <= 5;
  if (item.type === 'weekly')   return (item.daysOfWeek || []).includes(dow);
  return false;
}

function* enumerateDates(item, from, days) {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < days; i++) {
    if (recurrenceMatchesDate(item, d)) yield new Date(d);
    d.setDate(d.getDate() + 1);
  }
}

/**
 * Find time clashes between a candidate (routine, recurrence) and existing
 * routine-assignments. Returns:
 *   [{ date: 'YYYY-MM-DD', time: 'HH:MM', withRoutineName: '...' }, …]
 * Only routine↔routine clashes are detected. Routine↔one-off is intentionally
 * additive (per design — user's responsibility).
 */
function findRoutineClashes(candidateRoutine, candidateAssignment, excludeAssignId = null) {
  if (!candidateRoutine || !candidateRoutine.events?.length) return [];
  const candidateTimes = new Set(candidateRoutine.events.map(e => e.time));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const clashes = [];

  for (const date of enumerateDates(candidateAssignment, today, CLASH_LOOKAHEAD_DAYS)) {
    const ymd = `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
    for (const a of assignments) {
      if (a.id === excludeAssignId) continue;
      if (!recurrenceMatchesDate(a, date)) continue;
      const other = getRoutine(a.routineId);
      if (!other) continue;
      for (const oe of other.events) {
        if (candidateTimes.has(oe.time)) {
          clashes.push({ date: ymd, time: oe.time, withRoutineName: other.name });
        }
      }
    }
  }
  const seen = new Set();
  return clashes.filter(c => {
    const k = `${c.withRoutineName}::${c.time}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ════════════════════════════════════════════════════════════════════════
   Scheduler tick — fires events at their times via the backend
════════════════════════════════════════════════════════════════════════ */
function startScheduler() {
  checkEvents();
  setInterval(checkEvents, CHECK_INTERVAL);
  setInterval(updateNextBadge, NEXT_BADGE_INTERVAL);
  updateNextBadge();
}

function eventShouldFireNow(ev) {
  if (!ev.enabled) return false;
  const now = new Date();
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (ev.time !== hhmm) return false;
  if (ev.type === 'once') return ev.date === todayYMD();
  const dow = now.getDay();
  if (ev.type === 'daily')    return true;
  if (ev.type === 'weekdays') return dow >= 1 && dow <= 5;
  if (ev.type === 'weekly')   return (ev.daysOfWeek || []).includes(dow);
  return false;
}

function checkEvents() {
  if (!settings.enabled) return;
  const key = nowKey();

  // One-off events
  events.forEach(ev => {
    if (!eventShouldFireNow(ev)) return;
    if (ev.lastFiredKey === key)  return;
    ev.lastFiredKey = key;
    persist();
    fireEvent(ev);
  });

  // Routine-derived events
  const now  = new Date();
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  for (const a of assignments) {
    if (!recurrenceMatchesDate(a, now)) continue;
    const routine = getRoutine(a.routineId);
    if (!routine) continue;
    for (const rev of routine.events) {
      if (rev.time !== hhmm) continue;
      const fireKey = `${key}:${a.id}:${rev.id}`;
      if (a._lastFired && a._lastFired[fireKey]) continue;
      a._lastFired = a._lastFired || {};
      a._lastFired[fireKey] = true;
      for (const k of Object.keys(a._lastFired)) {
        if (!k.startsWith(key)) delete a._lastFired[k];
      }
      fireEvent({
        title:     `${routine.name} — ${rev.title}`,
        address:   rev.address,
        valueType: rev.valueType,
        customVal: rev.customVal,
      });
    }
  }
}

function resolveValue(ev) {
  if (ev.valueType === 'trigger' || ev.valueType === 'true') return true;
  if (ev.valueType === 'false')  return false;
  if (ev.valueType === 'number') return Number(ev.customVal);
  return ev.customVal ?? '';
}

function fireEvent(ev) {
  const value = resolveValue(ev);
  const ok    = backend.sendAction(ev.address, value);
  logFire(ev, ok);
  showToast(`${ev.title} — fired`);
}

/* ════════════════════════════════════════════════════════════════════════
   Next-event badge + broadcast
════════════════════════════════════════════════════════════════════════ */
function formatNextWhen(when) {
  const now = new Date();
  const today    = new Date(now); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const target   = new Date(when); target.setHours(0, 0, 0, 0);
  const hhmm = `${pad(when.getHours())}:${pad(when.getMinutes())}`;
  if (target.getTime() === today.getTime())    return hhmm;
  if (target.getTime() === tomorrow.getTime()) return `Tomorrow ${hhmm}`;
  const dayName = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][when.getDay()];
  return `${dayName} ${hhmm}`;
}

function getNextEvent(days = NEXT_LOOKAHEAD_DAYS) {
  const now = new Date();
  let best = null;
  function consider(when, title) {
    if (when <= now) return;
    if (!best || when < best.when) best = { when, title };
  }
  for (const ev of events) {
    if (!ev.enabled || !ev.address) continue;
    if (ev.type === 'once') {
      consider(new Date(`${ev.date}T${ev.time}`), ev.title);
    } else {
      for (const d of enumerateDates(ev, now, days)) {
        const [hh, mm] = ev.time.split(':').map(Number);
        const when = new Date(d); when.setHours(hh, mm, 0, 0);
        consider(when, ev.title);
      }
    }
  }
  for (const a of assignments) {
    if (!a.enabled) continue;
    const routine = getRoutine(a.routineId);
    if (!routine) continue;
    for (const d of enumerateDates(a, now, days)) {
      for (const rev of routine.events) {
        if (!rev.address) continue;
        const [hh, mm] = rev.time.split(':').map(Number);
        const when = new Date(d); when.setHours(hh, mm, 0, 0);
        consider(when, `${routine.name} — ${rev.title}`);
      }
    }
  }
  return best;
}

function updateNextBadge() {
  const badge = document.getElementById('next-badge');
  const label = document.getElementById('next-label');
  let displayString;
  if (!settings.enabled) {
    displayString = 'Scheduler disabled';
  } else {
    const upcoming = getNextEvent();
    displayString = upcoming
      ? `${upcoming.title} @ ${formatNextWhen(upcoming.when)}`
      : 'No upcoming events';
  }
  badge.classList.remove('hidden');
  label.textContent = displayString;
  if (settings.nextEventAddress && displayString !== lastBroadcastNext) {
    lastBroadcastNext = displayString;
    backend.setVariable(settings.nextEventAddress, displayString);
  }
}

/* ════════════════════════════════════════════════════════════════════════
   Event log + toast
════════════════════════════════════════════════════════════════════════ */
function logFire(ev, ok) {
  firedLog.unshift({ title: ev.title, address: ev.address, time: new Date().toLocaleTimeString(), ok });
  if (firedLog.length > LOG_MAX) firedLog.pop();
  renderLog();
}
function renderLog() {
  const ul = document.getElementById('log-list');
  ul.innerHTML = firedLog.map(e => `
    <li class="log-entry">
      <div class="log-entry-title">${esc(e.title)}</div>
      <div class="log-entry-meta">
        <span style="font-size:9px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:140px">${esc(e.address)}</span>
        <span>${esc(e.time)}&nbsp;<span class="log-entry-status ${e.ok?'':'err'}">${e.ok?'✓ sent':'✗ offline'}</span></span>
      </div>
    </li>
  `).join('');
}

let toastTimer;
function showToast(msg) {
  const t = document.getElementById('fire-toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

/* ════════════════════════════════════════════════════════════════════════
   FullCalendar conversion
════════════════════════════════════════════════════════════════════════ */
function toFcEvent(ev) {
  const base = {
    id:        ev.id,
    title:     ev.title,
    color:     ev.color || '#3aaa7a',
    textColor: '#fff',
    classNames: ev.enabled ? [] : ['fc-event-disabled'],
    extendedProps: { pa: ev },
  };
  if (ev.type === 'once') {
    const start = `${ev.date}T${ev.time}:00`;
    const [h, m] = ev.time.split(':').map(Number);
    const end = `${ev.date}T${pad(h + (m >= 30 ? 1 : 0))}:${pad((m + 30) % 60)}:00`;
    return { ...base, start, end };
  }
  const daysOfWeek =
    ev.type === 'daily'    ? [0,1,2,3,4,5,6] :
    ev.type === 'weekdays' ? [1,2,3,4,5]      :
    (ev.daysOfWeek || []);
  return {
    ...base,
    daysOfWeek,
    startTime: `${ev.time}:00`,
    endTime: (() => {
      const [h, m] = ev.time.split(':').map(Number);
      return `${pad(h + (m >= 30 ? 1 : 0))}:${pad((m + 30) % 60)}:00`;
    })(),
    ...(ev.startDate && { startRecur: ev.startDate }),
  };
}

function toFcRoutineEvent(routine, routineEvent, assignment) {
  const idx          = `${assignment.id}__${routineEvent.id}`;
  const [h, m]       = routineEvent.time.split(':').map(Number);
  const endTime      = `${pad(h + (m >= 30 ? 1 : 0))}:${pad((m + 30) % 60)}:00`;
  const routineColor = routine.color || '#3aaa7a';
  const eventColor   = routineEvent.color || routineColor;
  const base = {
    id:              idx,
    title:           `▣ ${routineEvent.title}`,
    backgroundColor: dimmedRgba(eventColor, 0.45),
    borderColor:     routineColor,
    textColor:       '#fff',
    classNames:      assignment.enabled ? ['fc-routine-event'] : ['fc-event-disabled', 'fc-routine-event'],
    extendedProps:   {
      pa: { kind: 'routine', routineId: routine.id, assignmentId: assignment.id, eventId: routineEvent.id },
    },
  };
  if (assignment.type === 'once') {
    return { ...base, start: `${assignment.date}T${routineEvent.time}:00`, end: `${assignment.date}T${endTime}` };
  }
  const daysOfWeek =
    assignment.type === 'daily'    ? [0,1,2,3,4,5,6] :
    assignment.type === 'weekdays' ? [1,2,3,4,5]      :
    (assignment.daysOfWeek || []);
  return {
    ...base,
    daysOfWeek,
    startTime: `${routineEvent.time}:00`,
    endTime,
    ...(assignment.startDate && { startRecur: assignment.startDate }),
  };
}

function refreshCalendar() {
  if (!calendar) return;
  calendar.removeAllEvents();
  events.forEach(ev => calendar.addEvent(toFcEvent(ev)));
  for (const a of assignments) {
    const routine = getRoutine(a.routineId);
    if (!routine) continue;
    for (const rev of routine.events) {
      calendar.addEvent(toFcRoutineEvent(routine, rev, a));
    }
  }
  renderRoutineLibrary();
  updateNextBadge();
}

/* ════════════════════════════════════════════════════════════════════════
   Event modal (one-off)
════════════════════════════════════════════════════════════════════════ */
function openModal(ev = null, prefillDate = null) {
  editingId = ev ? ev.id : null;
  const modal = document.getElementById('modal');
  const deleteBtn = document.getElementById('delete-btn');
  document.getElementById('modal-title').textContent = ev ? 'Edit Event' : 'Add Event';
  deleteBtn.classList.toggle('hidden', !ev);

  document.getElementById('f-title').value      = ev?.title      || '';
  document.getElementById('f-type').value       = ev?.type       || 'once';
  document.getElementById('f-time').value       = ev?.time       || '09:00';
  document.getElementById('f-address').value    = ev?.address    || '';
  document.getElementById('f-value-type').value = ev?.valueType  || 'trigger';
  document.getElementById('f-custom-val').value = ev?.customVal  || '';
  document.getElementById('f-enabled').checked  = ev ? ev.enabled : true;

  const matchedPreset = findPresetForAddress(ev?.address);
  document.getElementById('f-preset').value = matchedPreset;
  document.getElementById('advanced-block').open = !!(ev?.address && !matchedPreset);

  if (ev?.date)         document.getElementById('f-date').value = ev.date;
  else if (prefillDate) document.getElementById('f-date').value = prefillDate;
  else                  document.getElementById('f-date').value = todayYMD();

  selectedDays = new Set(ev?.daysOfWeek || []);
  document.querySelectorAll('#days-field .day-btn').forEach(btn => {
    btn.classList.toggle('active', selectedDays.has(Number(btn.dataset.day)));
  });

  selectedColor = ev?.color || '#3aaa7a';
  document.querySelectorAll('#color-grid .color-swatch').forEach(sw => {
    sw.classList.toggle('active', sw.dataset.color === selectedColor);
  });

  syncTypeFields();
  syncValueFields();
  modal.classList.remove('hidden');
  document.getElementById('f-title').focus();
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  editingId = null;
}

function syncTypeFields() {
  const type = document.getElementById('f-type').value;
  document.getElementById('date-field').style.display  = type === 'once' ? '' : 'none';
  document.getElementById('days-field').classList.toggle('hidden', type !== 'weekly');
}
function syncValueFields() {
  const vt = document.getElementById('f-value-type').value;
  document.getElementById('custom-val-field').style.display =
    (vt === 'string' || vt === 'number') ? '' : 'none';
  document.getElementById('f-custom-val').placeholder = vt === 'number' ? '0' : 'value…';
}

function saveEvent() {
  const title = document.getElementById('f-title').value.trim();
  if (!title) { document.getElementById('f-title').focus(); return; }

  const type    = document.getElementById('f-type').value;
  const time    = document.getElementById('f-time').value || '09:00';
  const address = document.getElementById('f-address').value.trim();
  const vt      = document.getElementById('f-value-type').value;

  const ev = {
    id:           editingId || uid(),
    title, type, time,
    date:         document.getElementById('f-date').value,
    daysOfWeek:   [...selectedDays],
    address,
    valueType:    vt,
    customVal:    document.getElementById('f-custom-val').value,
    color:        selectedColor,
    enabled:      document.getElementById('f-enabled').checked,
    lastFiredKey: null,
    startDate:    type === 'once' ? null : todayYMD(),
  };

  if (editingId) {
    const idx = events.findIndex(e => e.id === editingId);
    const original = idx !== -1 ? events[idx] : null;
    if (original?.startDate && type !== 'once') ev.startDate = original.startDate;
    if (idx !== -1) events[idx] = ev;
  } else {
    events.push(ev);
  }

  persist();
  refreshCalendar();
  closeModal();
  updateNextBadge();
}

function deleteEvent() {
  if (!editingId) return;
  if (!confirm('Delete this event?')) return;
  events = events.filter(e => e.id !== editingId);
  persist();
  refreshCalendar();
  closeModal();
}

/* ════════════════════════════════════════════════════════════════════════
   Action preset dropdown
════════════════════════════════════════════════════════════════════════ */
function renderPresetDropdown() {
  const sel  = document.getElementById('f-preset');
  const hint = document.getElementById('preset-hint');
  if (!sel) return;
  const previousValue = sel.value;
  sel.innerHTML = '<option value="">— Custom (enter address below) —</option>';
  if (presetGroups.length === 0) {
    hint.classList.remove('hidden');
    return;
  }
  hint.classList.add('hidden');
  for (const grp of presetGroups) {
    const og = document.createElement('optgroup');
    og.label = grp.groupName;
    for (const opt of grp.options) {
      const o = document.createElement('option');
      o.value       = opt.value;
      o.textContent = opt.label;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
  if (previousValue) sel.value = previousValue;
}
function findPresetForAddress(addr) {
  if (!addr) return '';
  for (const grp of presetGroups) {
    if (grp.options.some(o => o.value === addr)) return addr;
  }
  return '';
}

/* ════════════════════════════════════════════════════════════════════════
   Routine library (left rail)
════════════════════════════════════════════════════════════════════════ */
function toggleRoutineRail(force) {
  routineLibraryOpen = (typeof force === 'boolean') ? force : !routineLibraryOpen;
  document.getElementById('routine-rail').classList.toggle('collapsed', !routineLibraryOpen);
}

function renderRoutineLibrary() {
  const ul = document.getElementById('routine-list');
  if (routines.length === 0) {
    ul.innerHTML = '<div class="routine-empty-hint">No routines yet.<br>Create one with <em>+ NEW ROUTINE</em>.</div>';
    return;
  }
  ul.innerHTML = routines.map(r => `
    <div class="routine-card" data-id="${r.id}" style="--routine-tint:${r.color}">
      <button class="routine-card-edit" data-id="${r.id}" title="Edit routine">✎</button>
      <div class="routine-card-name">${esc(r.name)}</div>
      <div class="routine-card-meta">${r.events.length} event${r.events.length === 1 ? '' : 's'}</div>
    </div>
  `).join('');
  ul.querySelectorAll('.routine-card').forEach(el => {
    el.addEventListener('click', e => {
      if (e.target.closest('.routine-card-edit')) return;
      openAssignModal(null, el.dataset.id);
    });
  });
  ul.querySelectorAll('.routine-card-edit').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      openRoutineEditor(el.dataset.id);
    });
  });
}

/* ════════════════════════════════════════════════════════════════════════
   Routine editor modal
════════════════════════════════════════════════════════════════════════ */
function openRoutineEditor(routineId = null) {
  const original = routineId ? getRoutine(routineId) : null;
  editingRoutineId = original ? original.id : null;
  _draftRoutine = original
    ? JSON.parse(JSON.stringify(original))
    : { id: uid(), name: '', color: DEFAULT_ROUTINE_COLOURS[0], events: [] };
  routineEditorColor = _draftRoutine.color;

  document.getElementById('routine-modal-title').textContent = original ? 'Edit Routine' : 'New Routine';
  document.getElementById('routine-delete-btn').classList.toggle('hidden', !original);
  document.getElementById('rk-name').value = _draftRoutine.name;

  renderRoutineEditorColours();
  renderRoutineEventsList(_draftRoutine.events);
  document.getElementById('routine-modal').classList.remove('hidden');
  document.getElementById('rk-name').focus();
}

function closeRoutineEditor() {
  document.getElementById('routine-modal').classList.add('hidden');
  editingRoutineId = null;
  _draftRoutine = null;
}

function renderRoutineEditorColours() {
  const grid = document.getElementById('rk-color-grid');
  grid.innerHTML = DEFAULT_ROUTINE_COLOURS.map(c =>
    `<button type="button" class="color-swatch ${c === routineEditorColor ? 'active' : ''}"
             data-color="${c}" style="background:${c}"></button>`
  ).join('');
  grid.querySelectorAll('.color-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      routineEditorColor = sw.dataset.color;
      grid.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
      sw.classList.add('active');
    });
  });
}

function renderRoutineEventsList(routineEvents) {
  const list = document.getElementById('rk-events-list');
  if (routineEvents.length === 0) {
    list.innerHTML = '<div class="routine-events-empty">No events yet — add one below.</div>';
    return;
  }
  const sorted = [...routineEvents].sort((a, b) => a.time.localeCompare(b.time));
  const routineColor = routineDraft()?.color || DEFAULT_ROUTINE_COLOURS[0];
  list.innerHTML = sorted.map(e => {
    const c = e.color || routineColor;
    return `
      <div class="re-row" data-id="${esc(e.id)}" style="border-left:3px solid ${esc(c)}; padding-left:9px;">
        <span class="re-time">${esc(e.time)}</span>
        <span class="re-title">${esc(e.title)}</span>
        <span class="re-actions">
          <button class="re-btn re-edit"   data-id="${esc(e.id)}" title="Edit">✎</button>
          <button class="re-btn re-delete" data-id="${esc(e.id)}" title="Delete">✕</button>
        </span>
      </div>`;
  }).join('');

  list.querySelectorAll('.re-edit').forEach(el => {
    el.addEventListener('click', () => openRoutineEventEditor(el.dataset.id));
  });
  list.querySelectorAll('.re-delete').forEach(el => {
    el.addEventListener('click', () => {
      if (!confirm('Delete this event from the routine?')) return;
      const routine = routineDraft();
      routine.events = routine.events.filter(e => e.id !== el.dataset.id);
      renderRoutineEventsList(routine.events);
    });
  });
}

function saveRoutine() {
  if (!_draftRoutine) return;
  const name = document.getElementById('rk-name').value.trim();
  if (!name) { document.getElementById('rk-name').focus(); return; }
  _draftRoutine.name  = name;
  _draftRoutine.color = routineEditorColor;
  if (editingRoutineId) {
    const idx = routines.findIndex(r => r.id === editingRoutineId);
    if (idx !== -1) routines[idx] = _draftRoutine;
  } else {
    routines.push(_draftRoutine);
  }
  persist();
  closeRoutineEditor();
  refreshCalendar();
}

function deleteRoutine() {
  if (!editingRoutineId) return;
  const r = getRoutine(editingRoutineId);
  if (!r) return;
  const dependents = assignments.filter(a => a.routineId === editingRoutineId).length;
  const msg = dependents > 0
    ? `Delete routine "${r.name}"?\n\nThis will also remove ${dependents} assignment${dependents === 1 ? '' : 's'}.`
    : `Delete routine "${r.name}"?`;
  if (!confirm(msg)) return;
  routines    = routines.filter(x => x.id !== editingRoutineId);
  assignments = assignments.filter(a => a.routineId !== editingRoutineId);
  persist();
  closeRoutineEditor();
  refreshCalendar();
}

/* ════════════════════════════════════════════════════════════════════════
   Routine-event sub-modal
════════════════════════════════════════════════════════════════════════ */
function openRoutineEventEditor(eventId = null) {
  const routine = routineDraft();
  const ev = eventId ? routine.events.find(e => e.id === eventId) : null;
  editingRoutineEventId = ev ? ev.id : null;

  document.getElementById('re-modal-title').textContent = ev ? 'Edit Routine Event' : 'Add Routine Event';
  document.getElementById('re-delete-btn').classList.toggle('hidden', !ev);
  document.getElementById('re-title').value      = ev?.title      || '';
  document.getElementById('re-time').value       = ev?.time       || '09:00';
  document.getElementById('re-address').value    = ev?.address    || '';
  document.getElementById('re-value-type').value = ev?.valueType  || 'trigger';
  document.getElementById('re-custom-val').value = ev?.customVal  || '';

  routineEventColor = ev?.color || routine.color || DEFAULT_ROUTINE_COLOURS[0];
  renderRoutineEventColourSwatches();

  const reSel = document.getElementById('re-preset');
  reSel.innerHTML = document.getElementById('f-preset').innerHTML;
  reSel.value = findPresetForAddress(ev?.address);
  document.getElementById('re-advanced').open = !!(ev?.address && !reSel.value);

  syncReValueFields();
  document.getElementById('re-modal').classList.remove('hidden');
  document.getElementById('re-title').focus();
}

function renderRoutineEventColourSwatches() {
  const grid = document.getElementById('re-color-grid');
  grid.innerHTML = DEFAULT_ROUTINE_COLOURS.map(c =>
    `<button type="button" class="color-swatch ${c === routineEventColor ? 'active' : ''}"
             data-color="${c}" style="background:${c}"></button>`
  ).join('');
  grid.querySelectorAll('.color-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      routineEventColor = sw.dataset.color;
      grid.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
      sw.classList.add('active');
    });
  });
}

function closeRoutineEventEditor() {
  document.getElementById('re-modal').classList.add('hidden');
  editingRoutineEventId = null;
}
function syncReValueFields() {
  const vt = document.getElementById('re-value-type').value;
  document.getElementById('re-custom-val-field').style.display =
    (vt === 'string' || vt === 'number') ? '' : 'none';
}

function saveRoutineEvent() {
  const title = document.getElementById('re-title').value.trim();
  if (!title) { document.getElementById('re-title').focus(); return; }
  const routine = routineDraft();
  const newEv = {
    id:        editingRoutineEventId || uid(),
    title,
    time:      document.getElementById('re-time').value || '09:00',
    address:   document.getElementById('re-address').value.trim(),
    valueType: document.getElementById('re-value-type').value,
    customVal: document.getElementById('re-custom-val').value,
    color:     routineEventColor,
  };
  if (editingRoutineEventId) {
    const idx = routine.events.findIndex(e => e.id === editingRoutineEventId);
    if (idx !== -1) routine.events[idx] = newEv;
  } else {
    routine.events.push(newEv);
  }
  closeRoutineEventEditor();
  renderRoutineEventsList(routine.events);
}

function deleteRoutineEvent() {
  if (!editingRoutineEventId) return;
  if (!confirm('Delete this event from the routine?')) return;
  const routine = routineDraft();
  routine.events = routine.events.filter(e => e.id !== editingRoutineEventId);
  closeRoutineEventEditor();
  renderRoutineEventsList(routine.events);
}

/* ════════════════════════════════════════════════════════════════════════
   Assignment modal (apply routine to date(s))
════════════════════════════════════════════════════════════════════════ */
function openAssignModal(assignment = null, prefillRoutineId = null, prefillDate = null) {
  if (routines.length === 0) {
    alert('Create a routine first via the "+ NEW ROUTINE" button in the routine library.');
    return;
  }
  editingAssignId = assignment ? assignment.id : null;
  document.getElementById('assign-modal-title').textContent = assignment ? 'Edit Routine Assignment' : 'Apply Routine';
  document.getElementById('assign-delete-btn').classList.toggle('hidden', !assignment);

  const sel = document.getElementById('as-routine');
  sel.innerHTML = routines.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  sel.value = assignment?.routineId || prefillRoutineId || routines[0].id;

  document.getElementById('as-type').value      = assignment?.type    || 'once';
  document.getElementById('as-date').value      = assignment?.date    || prefillDate || todayYMD();
  document.getElementById('as-enabled').checked = assignment ? assignment.enabled : true;

  assignSelectedDays = new Set(assignment?.daysOfWeek || []);
  document.querySelectorAll('.assign-day-btn').forEach(btn => {
    btn.classList.toggle('active', assignSelectedDays.has(Number(btn.dataset.day)));
  });

  syncAssignTypeFields();
  document.getElementById('clash-banner').classList.add('hidden');
  document.getElementById('assign-modal').classList.remove('hidden');
}

function closeAssignModal() {
  document.getElementById('assign-modal').classList.add('hidden');
  editingAssignId = null;
}
function syncAssignTypeFields() {
  const t = document.getElementById('as-type').value;
  document.getElementById('as-date-field').style.display = t === 'once' ? '' : 'none';
  document.getElementById('as-days-field').classList.toggle('hidden', t !== 'weekly');
}

function saveAssignment() {
  const type = document.getElementById('as-type').value;
  const candidate = {
    id:         editingAssignId || uid(),
    routineId:  document.getElementById('as-routine').value,
    type,
    date:       document.getElementById('as-date').value,
    daysOfWeek: [...assignSelectedDays],
    enabled:    document.getElementById('as-enabled').checked,
    startDate:  type === 'once' ? null : todayYMD(),
  };
  if (editingAssignId) {
    const orig = assignments.find(a => a.id === editingAssignId);
    if (orig?.startDate && type !== 'once') candidate.startDate = orig.startDate;
  }
  const routine = getRoutine(candidate.routineId);
  const clashes = findRoutineClashes(routine, candidate, editingAssignId);
  if (clashes.length > 0) {
    renderClashBanner(clashes);
    return;
  }
  if (editingAssignId) {
    const idx = assignments.findIndex(a => a.id === editingAssignId);
    if (idx !== -1) assignments[idx] = candidate;
  } else {
    assignments.push(candidate);
  }
  persist();
  closeAssignModal();
  refreshCalendar();
}

function deleteAssignment() {
  if (!editingAssignId) return;
  if (!confirm('Detach this routine from the calendar?')) return;
  assignments = assignments.filter(a => a.id !== editingAssignId);
  persist();
  closeAssignModal();
  refreshCalendar();
}

function renderClashBanner(clashes) {
  const banner = document.getElementById('clash-banner');
  const ul     = document.getElementById('clash-list');
  ul.innerHTML = clashes.map(c =>
    `<li>${esc(c.time)} — clashes with <strong>${esc(c.withRoutineName)}</strong></li>`
  ).join('');
  banner.classList.remove('hidden');
}

/* ════════════════════════════════════════════════════════════════════════
   Enable toggle + settings + backend mirror
════════════════════════════════════════════════════════════════════════ */
function renderEnableToggle() {
  const btn   = document.getElementById('enable-toggle-btn');
  const label = document.getElementById('enable-label');
  const isOn  = !!settings.enabled;
  btn.classList.toggle('is-on',  isOn);
  btn.classList.toggle('is-off', !isOn);
  label.textContent = isOn ? 'SCHEDULER ON' : 'SCHEDULER OFF';
  btn.title = isOn ? 'Click to disable scheduling' : 'Click to enable scheduling';
}

function broadcastEnableState() {
  if (!settings.enableAddress) return;
  backend.setVariable(settings.enableAddress, settings.enabled ? 1 : 0);
}

function setEnabled(value, opts = {}) {
  const broadcast = opts.broadcast !== false;
  if (settings.enabled === value) return;
  settings.enabled = value;
  persist();
  renderEnableToggle();
  if (broadcast) broadcastEnableState();
  lastBroadcastNext = '';
  updateNextBadge();
}

function openSettingsModal() {
  document.getElementById('set-enable-addr').value = settings.enableAddress    || '';
  document.getElementById('set-next-addr').value   = settings.nextEventAddress || '';
  document.getElementById('settings-modal').classList.remove('hidden');
}
function closeSettingsModal() {
  document.getElementById('settings-modal').classList.add('hidden');
}
function saveSettings() {
  settings.enableAddress    = document.getElementById('set-enable-addr').value.trim();
  settings.nextEventAddress = document.getElementById('set-next-addr').value.trim();
  persist();
  closeSettingsModal();
  broadcastEnableState();
  lastBroadcastNext = '';
  updateNextBadge();
}

/* ════════════════════════════════════════════════════════════════════════
   WebSocket / backend state UI
════════════════════════════════════════════════════════════════════════ */
function setWsStateUI(state) {
  const dot   = document.getElementById('ws-dot');
  const label = document.getElementById('ws-label');
  dot.className = `ws-dot ${state}`;
  label.textContent = { connecting: 'Connecting…', connected: 'Connected', disconnected: 'Disconnected' }[state] || state;
}

/* ════════════════════════════════════════════════════════════════════════
   Log + log panel
════════════════════════════════════════════════════════════════════════ */
function toggleLog() {
  logOpen = !logOpen;
  document.getElementById('log-panel').classList.toggle('collapsed', !logOpen);
}

/* ════════════════════════════════════════════════════════════════════════
   Init
════════════════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  /* Backend wiring — purely event-driven, core never touches WS directly */
  backend.on('state', setWsStateUI);
  backend.on('presets', list => {
    presetGroups = list;
    renderPresetDropdown();
  });
  backend.on('feedback', ({ address, value }) => {
    if (!settings.enableAddress) return;
    if (address !== settings.enableAddress) return;
    const next = value === true || value === 1 || value === '1';
    setEnabled(next, { broadcast: false });
  });

  /* FullCalendar */
  calendar = new FullCalendar.Calendar(document.getElementById('calendar'), {
    initialView:  'timeGridWeek',
    firstDay:     1,
    nowIndicator: true,
    slotMinTime:  '06:00:00',
    slotMaxTime:  '24:00:00',
    allDaySlot:   false,
    slotDuration: '00:30:00',
    height:       '100%',
    headerToolbar: { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek' },
    buttonText:   { today: 'Today', month: 'Month', week: 'Week', day: 'Day', list: 'List' },
    eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
    slotLabelFormat: { hour: '2-digit', minute: '2-digit', hour12: false },

    dateClick(info) {
      const dateStr = info.dateStr.slice(0, 10);
      const timeStr = info.dateStr.slice(11, 16) || '09:00';
      openModal(null, dateStr);
      document.getElementById('f-time').value = timeStr;
      document.getElementById('f-type').value = 'once';
      syncTypeFields();
    },
    eventClick(info) {
      const pa = info.event.extendedProps?.pa;
      if (!pa) return;
      if (pa.kind === 'routine') {
        const assignment = assignments.find(a => a.id === pa.assignmentId);
        if (assignment) openAssignModal(assignment);
      } else {
        openModal(pa);
      }
    },
    eventDidMount(info) {
      info.el.title = 'Click to edit · Right-click to test-fire now';
      info.el.addEventListener('contextmenu', e => {
        e.preventDefault();
        const pa = info.event.extendedProps?.pa;
        if (!pa) return;
        if (pa.kind === 'routine') {
          const routine = getRoutine(pa.routineId);
          const rev = routine?.events.find(b => b.id === pa.eventId);
          if (routine && rev) fireEvent({
            title: `${routine.name} — ${rev.title}`,
            address: rev.address, valueType: rev.valueType, customVal: rev.customVal,
          });
        } else {
          fireEvent(pa);
        }
      });
    },
  });
  calendar.render();
  refreshCalendar();

  /* Layout-stability: re-measure after fonts load and on resize */
  const fixSize = () => calendar.updateSize();
  if (document.fonts?.ready) document.fonts.ready.then(fixSize);
  requestAnimationFrame(fixSize);
  setTimeout(fixSize, 100);
  new ResizeObserver(fixSize).observe(document.getElementById('calendar'));

  /* Header buttons */
  document.getElementById('add-btn').onclick          = () => openModal();
  document.getElementById('log-toggle-btn').onclick   = toggleLog;
  document.getElementById('log-close-btn').onclick    = toggleLog;
  document.getElementById('rail-toggle-btn').onclick  = () => toggleRoutineRail();
  document.getElementById('rail-close-btn').onclick   = () => toggleRoutineRail(false);
  document.getElementById('rail-new-routine-btn').onclick = () => openRoutineEditor();

  /* Event modal */
  document.getElementById('modal-close-btn').onclick = closeModal;
  document.getElementById('cancel-btn').onclick      = closeModal;
  document.getElementById('save-btn').onclick        = saveEvent;
  document.getElementById('delete-btn').onclick      = deleteEvent;
  document.getElementById('modal').addEventListener('click', e => {
    if (e.target.id === 'modal') closeModal();
  });
  document.getElementById('f-type').addEventListener('change', syncTypeFields);
  document.getElementById('f-value-type').addEventListener('change', syncValueFields);
  document.getElementById('f-preset').addEventListener('change', e => {
    const v = e.target.value;
    if (!v) {
      document.getElementById('advanced-block').open = true;
      document.getElementById('f-address').focus();
      return;
    }
    document.getElementById('f-address').value    = v;
    document.getElementById('f-value-type').value = 'trigger';
    document.getElementById('advanced-block').open = false;
    syncValueFields();
  });
  document.getElementById('refresh-presets-btn').addEventListener('click', () => {
    backend.fetchPresets().catch(() => {});
  });
  document.querySelectorAll('#days-field .day-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const d = Number(btn.dataset.day);
      if (selectedDays.has(d)) { selectedDays.delete(d); btn.classList.remove('active'); }
      else                     { selectedDays.add(d);    btn.classList.add('active');    }
    });
  });
  document.querySelectorAll('#color-grid .color-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      document.querySelectorAll('#color-grid .color-swatch').forEach(s => s.classList.remove('active'));
      sw.classList.add('active');
      selectedColor = sw.dataset.color;
    });
  });

  /* Routine editor modal */
  document.getElementById('routine-modal-close-btn').onclick = closeRoutineEditor;
  document.getElementById('routine-cancel-btn').onclick      = closeRoutineEditor;
  document.getElementById('routine-save-btn').onclick        = saveRoutine;
  document.getElementById('routine-delete-btn').onclick      = deleteRoutine;
  document.getElementById('rk-add-event-btn').onclick        = () => openRoutineEventEditor();
  document.getElementById('routine-modal').addEventListener('click', e => {
    if (e.target.id === 'routine-modal') closeRoutineEditor();
  });

  /* Routine-event sub-modal */
  document.getElementById('re-modal-close-btn').onclick = closeRoutineEventEditor;
  document.getElementById('re-cancel-btn').onclick      = closeRoutineEventEditor;
  document.getElementById('re-save-btn').onclick        = saveRoutineEvent;
  document.getElementById('re-delete-btn').onclick      = deleteRoutineEvent;
  document.getElementById('re-value-type').addEventListener('change', syncReValueFields);
  document.getElementById('re-preset').addEventListener('change', e => {
    const v = e.target.value;
    if (!v) {
      document.getElementById('re-advanced').open = true;
      document.getElementById('re-address').focus();
      return;
    }
    document.getElementById('re-address').value    = v;
    document.getElementById('re-value-type').value = 'trigger';
    document.getElementById('re-advanced').open = false;
    syncReValueFields();
  });
  document.getElementById('re-modal').addEventListener('click', e => {
    if (e.target.id === 're-modal') closeRoutineEventEditor();
  });

  /* Assignment modal */
  document.getElementById('assign-modal-close-btn').onclick = closeAssignModal;
  document.getElementById('assign-cancel-btn').onclick      = closeAssignModal;
  document.getElementById('assign-save-btn').onclick        = saveAssignment;
  document.getElementById('assign-delete-btn').onclick      = deleteAssignment;
  document.getElementById('as-type').addEventListener('change', syncAssignTypeFields);
  document.getElementById('assign-modal').addEventListener('click', e => {
    if (e.target.id === 'assign-modal') closeAssignModal();
  });
  document.querySelectorAll('.assign-day-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const d = Number(btn.dataset.day);
      if (assignSelectedDays.has(d)) { assignSelectedDays.delete(d); btn.classList.remove('active'); }
      else                            { assignSelectedDays.add(d);    btn.classList.add('active');    }
      document.getElementById('clash-banner').classList.add('hidden');
    });
  });
  ['as-routine','as-type','as-date'].forEach(id => {
    document.getElementById(id).addEventListener('change', () => {
      document.getElementById('clash-banner').classList.add('hidden');
    });
  });

  /* Settings + enable toggle */
  renderEnableToggle();
  document.getElementById('enable-toggle-btn').onclick     = () => setEnabled(!settings.enabled);
  document.getElementById('settings-btn').onclick          = openSettingsModal;
  document.getElementById('settings-close-btn').onclick    = closeSettingsModal;
  document.getElementById('settings-cancel-btn').onclick   = closeSettingsModal;
  document.getElementById('settings-save-btn').onclick     = saveSettings;
  document.getElementById('settings-modal').addEventListener('click', e => {
    if (e.target.id === 'settings-modal') closeSettingsModal();
  });
  document.getElementById('set-test-enable-btn').onclick = () => {
    const addr = document.getElementById('set-enable-addr').value.trim();
    if (addr) backend.setVariable(addr, settings.enabled ? 1 : 0);
  };
  document.getElementById('set-test-next-btn').onclick = () => {
    const addr = document.getElementById('set-next-addr').value.trim();
    if (addr) backend.setVariable(addr, lastBroadcastNext || '—');
  };

  /* Keyboard: Escape closes whichever modal is open */
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('re-modal').classList.contains('hidden'))     return closeRoutineEventEditor();
    if (!document.getElementById('assign-modal').classList.contains('hidden')) return closeAssignModal();
    if (!document.getElementById('routine-modal').classList.contains('hidden')) return closeRoutineEditor();
    if (!document.getElementById('settings-modal').classList.contains('hidden')) return closeSettingsModal();
    if (!document.getElementById('modal').classList.contains('hidden'))        return closeModal();
  });

  /* Collapse log panel by default */
  document.getElementById('log-panel').classList.add('collapsed');

  /* Initial paint */
  renderRoutineLibrary();

  /* Start services — backend connects, scheduler tick begins */
  backend.connect();
  startScheduler();

  /* Mirror current state to backend once connected */
  backend.on('state', s => {
    if (s !== 'connected') return;
    broadcastEnableState();
    lastBroadcastNext = '';
    updateNextBadge();
  });
});

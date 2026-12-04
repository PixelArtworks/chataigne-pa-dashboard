/* ════════════════════════════════════════════════════════════════════════════
   Store — persistence abstraction
   ───────────────────────────────
   A `Store` is an opaque persistence layer for the scheduler's state shape:
     { events, routines, assignments, settings }
   The core never touches localStorage / fetch / SQLite directly — it asks the
   store to load and save.  This lets us swap LocalStorageStore for a
   BridgeStore (talking SQLite via the bridge service) in Phase 2 with zero
   changes to core.js.
════════════════════════════════════════════════════════════════════════════ */

const STORAGE_KEY_V3 = 'scheduler-v3';        // current — flat product, no "PA" prefix
const STORAGE_KEY_V2 = 'pa-scheduler-v2';     // legacy — had "blocks" field
const STORAGE_KEY_V1 = 'pa-scheduler-v1';     // legacy — events only

export const DEFAULT_SETTINGS = Object.freeze({
  enabled:          true,    // is the scheduler firing events?
  enableAddress:    '',      // backend address mirroring the enable state
  nextEventAddress: '',      // backend address mirroring the next-event label
});

function emptyState() {
  return {
    events:      [],
    routines:    [],
    assignments: [],
    settings:    { ...DEFAULT_SETTINGS },
  };
}

/**
 * Rename the legacy "blocks" field to "routines" and rewrite each
 * assignment's `blockId` to `routineId`.  v2 → v3 migration only.
 */
function migrateV2(parsed) {
  return {
    events:      Array.isArray(parsed.events)      ? parsed.events      : [],
    routines:    Array.isArray(parsed.blocks)      ? parsed.blocks      : [],
    assignments: (Array.isArray(parsed.assignments) ? parsed.assignments : [])
      .map(a => ({
        ...a,
        routineId: a.routineId ?? a.blockId,
        blockId:   undefined,
      })),
    settings:    { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
  };
}

/**
 * Factory: a Store backed by browser localStorage.  Phase 2 will introduce a
 * BridgeStore that implements the same shape but talks to a Node service
 * over WebSocket; nothing in core.js will need to change.
 */
export function createLocalStorageStore() {
  function load() {
    // v3 first — current shape
    try {
      const raw = localStorage.getItem(STORAGE_KEY_V3);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          events:      Array.isArray(parsed.events)      ? parsed.events      : [],
          routines:    Array.isArray(parsed.routines)    ? parsed.routines    : [],
          assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
          settings:    { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        };
      }
    } catch { /* fall through */ }

    // v2 → v3 migration (renames blocks → routines)
    try {
      const raw = localStorage.getItem(STORAGE_KEY_V2);
      if (raw) {
        const migrated = migrateV2(JSON.parse(raw));
        console.info('[Scheduler] Migrated v2 store → v3 ('
          + migrated.events.length + ' events, '
          + migrated.routines.length + ' routines, '
          + migrated.assignments.length + ' assignments)');
        return migrated;
      }
    } catch { /* fall through */ }

    // v1 → v3 (events only)
    try {
      const raw = localStorage.getItem(STORAGE_KEY_V1);
      if (raw) {
        const v1events = JSON.parse(raw);
        if (Array.isArray(v1events)) {
          console.info('[Scheduler] Imported', v1events.length, 'events from v1.');
          return { ...emptyState(), events: v1events };
        }
      }
    } catch { /* nothing to import */ }

    return emptyState();
  }

  function save(state) {
    // Persist only the four canonical fields; ignore anything extra so we
    // don't accidentally serialise transient runtime data.
    const { events, routines, assignments, settings } = state;
    localStorage.setItem(STORAGE_KEY_V3, JSON.stringify({
      events, routines, assignments, settings,
    }));
  }

  return { load, save };
}

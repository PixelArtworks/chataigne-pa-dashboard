/* ════════════════════════════════════════════════════════════════════════════
   Backend — the abstraction the scheduler core uses to talk to whatever
   show-control system is on the other end.
   ──────────────────────────────────────────────────────────────────────────
   A `Backend` exposes:
     · connect() / disconnect()       — connection lifecycle
     · sendAction(address, value)     — fire an action (returns bool: sent OK)
     · setVariable(address, value)    — mirror a state variable on the host
     · fetchPresets()                 — discover available actions; returns
                                        a Promise of [{ groupName, options:
                                        [{label, value}] }]
     · isConnected()                  — current state
     · on(event, fn) / off(...)       — events: 'state' (with new state),
                                                 'feedback' ({address, value}),
                                                 'presets' (array)

   Phase 1 ships only DirectChataigneBackend (talks directly to Chataigne's
   WebSocket on the same host as the page).  Phase 2 will add BridgeBackend
   (talks to the Scheduler bridge service over WebSocket; the bridge does
   the protocol-specific work for Medialon / Alcorn McBride / etc.).
════════════════════════════════════════════════════════════════════════════ */

/** Tiny event emitter — avoids dragging in EventTarget API for ergonomics. */
function createEmitter() {
  const listeners = new Map();
  return {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
    },
    off(event, fn) {
      listeners.get(event)?.delete(fn);
    },
    emit(event, payload) {
      listeners.get(event)?.forEach(fn => {
        try { fn(payload); } catch (err) { console.error('[Backend]', event, 'listener threw:', err); }
      });
    },
  };
}

/* ════════════════════════════════════════════════════════════════════════════
   DirectChataigneBackend — talks straight to Chataigne's WebSocket and /data
   ════════════════════════════════════════════════════════════════════════════
   This is the legacy/iframe path: the scheduler page is served by Chataigne's
   own web server, so `location.hostname` is the show machine and port 9999
   is Chataigne's WebSocket.

   The "action address" passed to sendAction() is Chataigne's controlAddress
   (e.g. /states/portal/processors/portalPowerOn/trigger); the value is sent
   verbatim.  Variable mirror uses the same wire format.
*/
const CHATAIGNE_WS_PORT = 9999;
const RECONNECT_MS      = 5000;

export function createDirectChataigneBackend() {
  const emitter = createEmitter();
  let ws        = null;
  let state     = 'disconnected';   // 'disconnected' | 'connecting' | 'connected'
  let presets   = [];
  let reconnectTimer = null;

  function setState(next) {
    if (state === next) return;
    state = next;
    emitter.emit('state', state);
  }

  function connect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    setState('connecting');
    try {
      ws = new WebSocket(`ws://${location.hostname}:${CHATAIGNE_WS_PORT}`);
    } catch {
      setState('disconnected');
      reconnectTimer = setTimeout(connect, RECONNECT_MS);
      return;
    }
    ws.onopen = () => {
      setState('connected');
      // Fire-and-forget preset refresh so the UI populates without an explicit ask
      fetchPresets().catch(() => {});
    };
    ws.onclose = () => {
      setState('disconnected');
      reconnectTimer = setTimeout(connect, RECONNECT_MS);
    };
    ws.onerror = () => ws?.close();
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      // Chataigne value feedback: { dataType: 'feedback', controlAddress, value }
      if (msg?.dataType !== 'feedback')          return;
      if (msg.feedbackType === 'uiFeedback')     return;
      emitter.emit('feedback', { address: msg.controlAddress, value: msg.value });
    };
  }

  function disconnect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    ws?.close();
    ws = null;
    setState('disconnected');
  }

  function isConnected() { return state === 'connected'; }

  function send(address, value) {
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ controlAddress: address, value }));
    return true;
  }

  /**
   * Fire an action.  For Chataigne, an action is just a controlAddress + value
   * pair sent over the WebSocket.  Triggers expect `true`; booleans expect
   * true/false; strings/numbers pass through verbatim.
   */
  function sendAction(address, value) {
    return send(address, value);
  }

  /** Push a value to a state variable Chataigne is mirroring (1/0, string, …) */
  function setVariable(address, value) {
    return send(address, value);
  }

  /**
   * Walk Chataigne's /data endpoint, surface every DashboardTriggerItem as a
   * preset grouped by parent dashboard.  Skips passworded dashboards (admin
   * actions shouldn't appear in the calendar UI).
   * Resolved value: [{ groupName, options: [{label, value}] }, …]
   */
  async function fetchPresets() {
    try {
      const res = await fetch('/data');
      if (!res.ok) throw new Error(`/data returned ${res.status}`);
      const data = await res.json();
      presets = extractPresetsFromData(data);
      emitter.emit('presets', presets);
      return presets;
    } catch (err) {
      console.warn('[ChataigneBackend] could not fetch presets:', err);
      presets = [];
      emitter.emit('presets', presets);
      return presets;
    }
  }

  function extractPresetsFromData(data) {
    const groups    = [];
    const seenAddrs = new Set();
    const dashes    = data?.items || [];

    for (const dash of dashes) {
      if (dash.password) continue;                       // skip admin pages
      const triggerOptions = [];
      for (const item of (dash.items || [])) {
        if (item.type !== 'Trigger') continue;
        const addr = item.controlAddress;
        if (!addr || seenAddrs.has(addr)) continue;
        const label =
          (item.customTextEnabled !== false && item.customText) ||
          item.label || item.name || addr;
        seenAddrs.add(addr);
        triggerOptions.push({ label: String(label), value: String(addr) });
      }
      if (triggerOptions.length > 0) {
        groups.push({ groupName: dash.name || dash.id || 'Dashboard', options: triggerOptions });
      }
    }
    return groups;
  }

  return {
    name: 'Chataigne (direct)',
    on:    emitter.on,
    off:   emitter.off,
    connect,
    disconnect,
    isConnected,
    sendAction,
    setVariable,
    fetchPresets,
    /** Read the most-recent preset snapshot without a network round-trip. */
    getPresets() { return presets; },
    /** State accessor: 'disconnected' | 'connecting' | 'connected' */
    getState() { return state; },
  };
}


/* ════════════════════════════════════════════════════════════════════════════
   BridgeBackend — talks to the Scheduler Bridge service (Node) via a single
   ────────────────────────────────────────────────────────────────────────────
   WebSocket using the generic bridge protocol.  The bridge handles the
   protocol-specific work (Chataigne, Medialon, Alcorn McBride) on the other
   end, so this backend is identical regardless of which show-control system
   sits behind it.
*/

const BRIDGE_RECONNECT_MS = 5000;

export function createBridgeBackend({ wsUrl, backendId = 'chataigne' } = {}) {
  const emitter = createEmitter();
  let ws        = null;
  let state     = 'disconnected';
  let presets   = [];
  let reconnectTimer = null;
  let pendingDiscover = null;   // Promise resolver waiting on next 'actions' frame

  function setState(next) {
    if (state === next) return;
    state = next;
    emitter.emit('state', state);
  }

  function connect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    setState('connecting');
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      setState('disconnected');
      reconnectTimer = setTimeout(connect, BRIDGE_RECONNECT_MS);
      return;
    }

    ws.onopen = () => {
      // Stay 'connecting' until the bridge tells us a backend is ready.
      // The bridge sends 'hello' immediately, with each backend's state.
    };
    ws.onclose = () => {
      setState('disconnected');
      reconnectTimer = setTimeout(connect, BRIDGE_RECONNECT_MS);
    };
    ws.onerror = () => ws?.close();
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      switch (msg.type) {
        case 'hello': {
          const b = msg.backends?.find(x => x.id === backendId) || msg.backends?.[0];
          if (b) setState(b.state);
          // Lazy preset fetch on connect
          fetchPresets().catch(() => {});
          break;
        }
        case 'state':
          if (msg.backendId === backendId) setState(msg.state);
          break;
        case 'feedback':
          emitter.emit('feedback', { address: msg.address, value: msg.value });
          break;
        case 'actions':
          presets = Array.isArray(msg.groups) ? msg.groups : [];
          emitter.emit('presets', presets);
          if (pendingDiscover) { pendingDiscover(presets); pendingDiscover = null; }
          break;
      }
    };
  }

  function disconnect() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    ws?.close();
    ws = null;
    setState('disconnected');
  }

  function isConnected() { return state === 'connected'; }

  function sendOver(type, address, value) {
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ type, backendId, address, value }));
    return true;
  }

  function sendAction(address, value)  { return sendOver('fire', address, value); }
  function setVariable(address, value) { return sendOver('set',  address, value); }

  function fetchPresets() {
    if (ws?.readyState !== WebSocket.OPEN) return Promise.resolve([]);
    ws.send(JSON.stringify({ type: 'discover', backendId }));
    return new Promise((resolve) => { pendingDiscover = resolve; });
  }

  return {
    name: 'Bridge',
    on:   emitter.on,
    off:  emitter.off,
    connect,
    disconnect,
    isConnected,
    sendAction,
    setVariable,
    fetchPresets,
    getPresets: () => presets,
    getState:   () => state,
  };
}


/* ════════════════════════════════════════════════════════════════════════════
   Backend factory
   ───────────────
   Picks BridgeBackend if the page was served by the Scheduler Bridge (the
   bridge injects a `<meta name="scheduler-bridge">` into the HTML); falls
   back to direct Chataigne WS otherwise (legacy mode for in-Chataigne use).
   Synchronous so callers can wire it up at module load.
*/
export function createBackend() {
  const isBridge = !!document.querySelector('meta[name="scheduler-bridge"]');
  if (isBridge) {
    const wsUrl = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;
    return createBridgeBackend({ wsUrl });
  }
  return createDirectChataigneBackend();
}

/* db.js
 * Envoltorio mínimo sobre IndexedDB. Se usa tanto desde app.js (hilo principal)
 * como desde service-worker.js, por eso no depende de localStorage (el SW no
 * tiene acceso a él) ni de ninguna librería externa.
 */
(function (global) {
  "use strict";

  const DB_NAME = "pagosDB";
  const DB_VERSION = 3;
  let dbPromise = null;

  function abrir() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains("cuentas")) {
          db.createObjectStore("cuentas", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("notifLog")) {
          db.createObjectStore("notifLog", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("pagos")) {
          // registro de "marcado como pagado" por cuenta+ciclo
          db.createObjectStore("pagos", { keyPath: "cuentaId" });
        }
        if (!db.objectStoreNames.contains("categorias")) {
          // identificadores de cuenta editables: { id, nombre }
          db.createObjectStore("categorias", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("calendarSync")) {
          // config de la integración con Google Calendar + un registro por
          // cada evento recurrente creado (uno por cuenta+slot de aviso)
          db.createObjectStore("calendarSync", { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function conTienda(nombre, modo, fn) {
    return abrir().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(nombre, modo);
          const store = tx.objectStore(nombre);
          const res = fn(store);
          tx.oncomplete = () => resolve(res && res.__result);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  function getAll(nombre) {
    return abrir().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(nombre, "readonly");
          const store = tx.objectStore(nombre);
          const req = store.getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function get(nombre, key) {
    return abrir().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(nombre, "readonly");
          const req = tx.objectStore(nombre).get(key);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function put(nombre, valor) {
    return abrir().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(nombre, "readwrite");
          tx.objectStore(nombre).put(valor);
          tx.oncomplete = () => resolve(valor);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  function del(nombre, key) {
    return abrir().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(nombre, "readwrite");
          tx.objectStore(nombre).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  // --- API de alto nivel ---

  const Cuentas = {
    listar: () => getAll("cuentas"),
    guardar: (cuenta) => put("cuentas", cuenta),
    eliminar: (id) => del("cuentas", id),
  };

  function settingsPorDefecto() {
    return { key: "global", notif: global.PagosLogic && global.PagosLogic.defaultNotifConfig() };
  }

  const Settings = {
    obtener: () => get("settings", "global").then((r) => r || settingsPorDefecto()),
    guardar: (settings) => put("settings", Object.assign({ key: "global" }, settings)),
    // Actualiza sólo la marca de "última revisión", sin pisar el resto de
    // la configuración (notif, etc.). La usan tanto app.js como el service
    // worker, para que el diagnóstico en Ajustes refleje la verdad sin
    // importar qué camino disparó la última revisión.
    //
    // Importante: si el registro "global" todavía no existe en IndexedDB
    // (primer arranque, antes de que la persona toque "Recordatorios por
    // defecto"), hay que partir de los mismos valores por defecto que usa
    // obtener() — si se partiera de un objeto vacío, este sería el primer
    // "put" que crea el registro real en la base, y lo dejaría sin "notif".
    marcarUltimaRevision: (ts) =>
      get("settings", "global").then((actual) =>
        put("settings", Object.assign({}, settingsPorDefecto(), actual, { ultimaRevisionTs: ts }))
      ),
  };

  const NotifLog = {
    yaMostrada: (key) => get("notifLog", key).then((r) => !!r),
    marcar: (key) => put("notifLog", { key, ts: Date.now() }),
    // conserva el log acotado; se puede llamar de vez en cuando
    limpiarAntiguos: () =>
      getAll("notifLog").then((rows) => {
        const limite = Date.now() - 1000 * 60 * 60 * 24 * 120; // 120 días
        const viejos = rows.filter((r) => r.ts < limite);
        return Promise.all(viejos.map((r) => del("notifLog", r.key)));
      }),
  };

  const Pagos = {
    // guarda qué ciclo (fecha límite, formato ISO) fue marcado como pagado por cuenta
    marcarPagado: (cuentaId, cicloAnchor) => put("pagos", { cuentaId, cicloAnchor }),
    quitarMarca: (cuentaId) => del("pagos", cuentaId),
    obtenerMapa: () =>
      getAll("pagos").then((rows) => {
        const mapa = {};
        rows.forEach((r) => (mapa[r.cuentaId] = r.cicloAnchor));
        return mapa;
      }),
  };

  const Categorias = {
    listar: () => getAll("categorias").then((rows) => rows.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))),

    // Agrega una categoría nueva; si ya existe una con ese nombre (sin importar
    // mayúsculas), regresa esa misma en vez de duplicar.
    agregar: (nombre) => {
      const limpio = String(nombre || "").trim();
      if (!limpio) return Promise.reject(new Error("Nombre vacío"));
      return getAll("categorias").then((rows) => {
        const existente = rows.find((r) => r.nombre.toLowerCase() === limpio.toLowerCase());
        if (existente) return existente;
        const nueva = { id: "cat_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nombre: limpio };
        return put("categorias", nueva);
      });
    },

    // Renombra una categoría y actualiza en cascada las cuentas que la usaban.
    renombrar: (id, nuevoNombre) => {
      const limpio = String(nuevoNombre || "").trim();
      if (!limpio) return Promise.reject(new Error("Nombre vacío"));
      return get("categorias", id).then((cat) => {
        if (!cat) return Promise.reject(new Error("La categoría no existe"));
        const anterior = cat.nombre;
        if (anterior === limpio) return cat;
        return put("categorias", { id, nombre: limpio }).then(() =>
          getAll("cuentas").then((cuentas) => {
            const afectadas = cuentas.filter((c) => c.categoria === anterior);
            return Promise.all(
              afectadas.map((c) => put("cuentas", Object.assign({}, c, { categoria: limpio })))
            ).then(() => ({ id, nombre: limpio }));
          })
        );
      });
    },

    // Sólo permite eliminar si ninguna cuenta la está usando; si no, informa cuántas.
    eliminar: (id) =>
      get("categorias", id).then((cat) => {
        if (!cat) return { ok: true };
        return getAll("cuentas").then((cuentas) => {
          const enUso = cuentas.filter((c) => c.categoria === cat.nombre).length;
          if (enUso > 0) return { ok: false, enUso };
          return del("categorias", id).then(() => ({ ok: true }));
        });
      }),

    contarUso: (nombre) => getAll("cuentas").then((cuentas) => cuentas.filter((c) => c.categoria === nombre).length),
  };

  // Estado de la integración con Google Calendar (calendar-sync.js). Se
  // guarda un registro "config" con el estado general, y un registro
  // "evt:<cuentaId>:<slot>" por cada evento recurrente ya creado en Google
  // Calendar, para poder actualizarlo o borrarlo en vez de duplicarlo.
  function calendarConfigPorDefecto() {
    return { key: "config", activo: false, calendarId: null, ultimaSincTs: null, pendienteSinc: false };
  }

  const CalendarSync = {
    obtenerConfig: () => get("calendarSync", "config").then((r) => r || calendarConfigPorDefecto()),
    guardarConfig: (cfg) => put("calendarSync", Object.assign({ key: "config" }, cfg)),

    obtenerEvento: (key) => get("calendarSync", "evt:" + key),
    guardarEvento: (key, datos) => put("calendarSync", Object.assign({ key: "evt:" + key }, datos)),
    eliminarEvento: (key) => del("calendarSync", "evt:" + key),

    // Borra todos los registros de eventos (no el de "config"); se usa al
    // desactivar la integración por completo junto con el calendario.
    limpiarTodosLosEventos: () =>
      getAll("calendarSync").then((rows) => {
        const eventos = rows.filter((r) => r.key.indexOf("evt:") === 0);
        return Promise.all(eventos.map((r) => del("calendarSync", r.key)));
      }),
  };

  global.PagosDB = { Cuentas, Settings, NotifLog, Pagos, Categorias, CalendarSync };
})(typeof self !== "undefined" ? self : this);

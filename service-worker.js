/* service-worker.js */
importScripts("logic.js");
importScripts("db.js");

const CACHE_NAME = "mis-pagos-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./logic.js",
  "./db.js",
  "./calendar-sync.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => intentarAutoRegistrarPeriodicSync())
  );
});

// El navegador reactiva este service worker de vez en cuando (al actualizar
// la versión, o periódicamente para revisar si hay actualización). Cada vez
// que eso pasa, reintentamos registrar el chequeo en segundo plano: si Chrome
// ya decidió otorgar el permiso (porque la app está instalada y se usa
// seguido) pero el registro se había perdido por algún motivo, esto lo
// recupera sin que la persona tenga que hacer nada. Si el permiso aún no se
// otorga, simplemente falla en silencio y no pasa nada.
async function intentarAutoRegistrarPeriodicSync() {
  try {
    if ("periodicSync" in self.registration) {
      await self.registration.periodicSync.register("check-payments", { minInterval: 12 * 60 * 60 * 1000 });
    }
  } catch (err) {
    // Permiso no otorgado todavía, o navegador sin soporte: no hay nada que hacer aquí.
  }
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

// --- Notificaciones en segundo plano (mejor esfuerzo) ---
// Periodic Background Sync sólo funciona en Chrome/Android, con la PWA
// instalada y suficiente "engagement", y el intervalo real lo decide el
// navegador (no es exacto). Por eso el chequeo al abrir la app (en app.js)
// sigue siendo el mecanismo confiable; esto es un extra.

async function revisarYNotificar() {
  try {
    const [cuentas, settings, pagosMapa] = await Promise.all([
      self.PagosDB.Cuentas.listar(),
      self.PagosDB.Settings.obtener(),
      self.PagosDB.Pagos.obtenerMapa(),
    ]);

    const yaMostradas = new Set();
    // Reconstruir un set de claves ya mostradas consultando notifLog una por una
    // sería costoso; en vez de eso, notificacionesPendientes ya filtra por fecha,
    // y aquí filtramos duplicados contra notifLog antes de mostrar.
    const candidatas = self.PagosLogic.notificacionesPendientes(cuentas, settings, yaMostradas);

    for (const n of candidatas) {
      // saltar si la cuenta ya está marcada como pagada para este ciclo
      if (pagosMapa[n.cuentaId] === n.cicloAnchor && n.slot !== "corte") continue;
      const mostrada = await self.PagosDB.NotifLog.yaMostrada(n.key);
      if (mostrada) continue;
      await self.registration.showNotification(n.titulo, {
        body: n.cuerpo,
        icon: "icons/icon-192.png",
        badge: "icons/icon-192.png",
        tag: n.key,
        data: { cuentaId: n.cuentaId },
      });
      await self.PagosDB.NotifLog.marcar(n.key);
    }
  } catch (err) {
    // silencioso: el chequeo al abrir la app es el respaldo confiable
    console.error("Error revisando notificaciones en segundo plano", err);
  }
  // Se registra siempre, haya habido avisos o no: así el diagnóstico en
  // Ajustes puede mostrar honestamente cuándo fue la última vez que el
  // navegador sí ejecutó una revisión en segundo plano (y no sólo las veces
  // que la persona abrió la app).
  try {
    await self.PagosDB.Settings.marcarUltimaRevision(Date.now());
  } catch (err) {
    // no crítico
  }
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "check-payments") {
    event.waitUntil(revisarYNotificar());
  }
});

// Respaldo: algunos navegadores sólo soportan "sync" (one-off), no periodicsync
self.addEventListener("sync", (event) => {
  if (event.tag === "check-payments-once") {
    event.waitUntil(revisarYNotificar());
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("./index.html");
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "check-now") {
    event.waitUntil(revisarYNotificar());
  }
});

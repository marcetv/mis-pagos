/* calendar-sync.js — Mis Pagos
 * Integración opcional con Google Calendar para recordatorios garantizados,
 * sin servidor propio: usa Google Identity Services (OAuth público, sin
 * ninguna llave secreta) para crear eventos recurrentes en un calendario
 * dedicado ("Mis Pagos") dentro de la cuenta de Google de la persona.
 *
 * Una vez creado cada evento, Google Calendar se encarga de la alarma —
 * ya no depende de que esta app esté abierta ni de que el navegador la
 * despierte en segundo plano. Esta app sólo necesita "hablar" con Google
 * cuando algo cambia (se agrega/edita/borra una cuenta, o cambian los
 * recordatorios por defecto), no para que la alarma suene cada mes.
 *
 * Requiere reemplazar GOOGLE_CLIENT_ID abajo por un Client ID propio — ver
 * la sección "Google Calendar" del README para los pasos exactos.
 *
 * Sólo se usa en la página (no en el service worker): no hay problema en
 * colgarse directamente de `window`.
 */
(function (window) {
  "use strict";

  // ---------- configuración ----------

  const GOOGLE_CLIENT_ID = "421276708217-gs3lhb2d2p6tgfor4g99gl9fgcblqgd8.apps.googleusercontent.com";

  // Scope angosto a propósito: sólo permite crear calendarios secundarios y
  // manejar eventos DENTRO de los que esta app creó — nunca toca el
  // calendario principal de la persona ni ningún otro.
  const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";

  const NOMBRE_CALENDARIO = "Mis Pagos";
  const HORA_AVISO = 9; // 9:00 a.m. hora local del teléfono, para todos los eventos
  const SLOTS = ["corte", "recordatorio1", "recordatorio2"];

  // ---------- estado del token (en memoria; no se persiste entre sesiones) ----------

  let tokenClient = null;
  let accessToken = null;
  let accessTokenExp = 0; // epoch ms

  function gisDisponible() {
    return typeof window.google !== "undefined" && window.google.accounts && window.google.accounts.oauth2;
  }

  function configurado() {
    return !!GOOGLE_CLIENT_ID && GOOGLE_CLIENT_ID.indexOf("TU_CLIENT_ID") !== 0;
  }

  function initTokenClientSiHaceFalta() {
    if (tokenClient || !gisDisponible()) return;
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: () => {}, // se reemplaza en cada llamada a pedirToken()
    });
  }

  /**
   * Pide un access token.
   * - intentarSilencioso=true: no muestra ninguna ventana; si Google no
   *   puede renovarlo solo, la promesa se rechaza sin que la persona vea
   *   nada (se usa para el intento automático al abrir la app).
   * - intentarSilencioso=false: siempre dispara el flujo normal de Google
   *   (ventana de cuenta/consentimiento si hace falta). Debe llamarse desde
   *   un click de la persona la primera vez.
   */
  function pedirToken(intentarSilencioso) {
    return new Promise((resolve, reject) => {
      if (!gisDisponible()) return reject(new Error("Google Identity Services no está disponible (¿sin conexión?)"));
      if (!configurado()) return reject(new Error("Falta configurar el Client ID de Google (ver README)"));
      initTokenClientSiHaceFalta();
      if (accessToken && Date.now() < accessTokenExp - 60000) return resolve(accessToken);
      tokenClient.callback = (resp) => {
        if (resp && resp.error) return reject(new Error(resp.error));
        accessToken = resp.access_token;
        accessTokenExp = Date.now() + (Number(resp.expires_in) || 3000) * 1000;
        resolve(accessToken);
      };
      tokenClient.requestAccessToken(intentarSilencioso ? { prompt: "" } : {});
    });
  }

  async function llamarApi(metodo, ruta, cuerpo) {
    const token = await pedirToken(false);
    const res = await window.fetch(`https://www.googleapis.com/calendar/v3/${ruta}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    if (!res.ok) {
      const texto = await res.text().catch(() => "");
      throw new Error(`Google Calendar API ${res.status}: ${texto}`);
    }
    if (res.status === 204) return null;
    return res.json().catch(() => null);
  }

  // ---------- calendario dedicado ----------

  async function obtenerOCrearCalendario(PagosDB) {
    const cfg = await PagosDB.CalendarSync.obtenerConfig();
    if (cfg.calendarId) return cfg.calendarId;
    const creado = await llamarApi("POST", "calendars", { summary: NOMBRE_CALENDARIO });
    await PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfg, { calendarId: creado.id }));
    return creado.id;
  }

  // ---------- construir el "shape" del evento para un aviso ----------

  function construirEvento(n) {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || "America/Mexico_City";
    const dia = n.fechaDisparo;
    const y = dia.getFullYear();
    const m = String(dia.getMonth() + 1).padStart(2, "0");
    const d = String(dia.getDate()).padStart(2, "0");
    const horaIni = `${String(HORA_AVISO).padStart(2, "0")}:00:00`;
    const horaFin = `${String(HORA_AVISO).padStart(2, "0")}:30:00`;
    return {
      summary: n.titulo,
      description:
        `${n.cuerpo}\n\n` +
        `Generado automáticamente por Mis Pagos. Si ya pagaste, este aviso de todas formas ` +
        `volverá a aparecer el próximo ciclo — bórralo aquí si no lo quieres ver este mes.`,
      start: { dateTime: `${y}-${m}-${d}T${horaIni}`, timeZone: tz },
      end: { dateTime: `${y}-${m}-${d}T${horaFin}`, timeZone: tz },
      recurrence: [`RRULE:FREQ=MONTHLY;BYMONTHDAY=${dia.getDate()}`],
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 0 }] },
    };
  }

  // ---------- sincronizar una cuenta (crea/actualiza/borra sus hasta-3 eventos) ----------

  async function sincronizarCuenta(cuenta, ctx) {
    const { PagosLogic, PagosDB, settingsGlobal } = ctx;
    const calendarId = await obtenerOCrearCalendario(PagosDB);
    const activos = cuenta.pausada ? [] : PagosLogic.notificacionesDeCuenta(cuenta, settingsGlobal, PagosLogic.hoy());
    const slotsActivos = new Set(activos.map((n) => n.slot));

    for (const n of activos) {
      const key = `${cuenta.id}:${n.slot}`;
      const registro = await PagosDB.CalendarSync.obtenerEvento(key);
      const diaMes = n.fechaDisparo.getDate();

      if (registro && registro.eventId) {
        const sinCambios = registro.diaMes === diaMes && registro.titulo === n.titulo && registro.cuerpoTexto === n.cuerpo;
        if (sinCambios) continue; // nada cambió: no gastar una llamada a la API

        try {
          await llamarApi(
            "PATCH",
            `calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(registro.eventId)}`,
            construirEvento(n)
          );
          await PagosDB.CalendarSync.guardarEvento(key, { eventId: registro.eventId, diaMes, titulo: n.titulo, cuerpoTexto: n.cuerpo });
        } catch (err) {
          // El evento pudo haberse borrado a mano desde Calendar; si el PATCH falla, lo recreamos.
          const creado = await llamarApi("POST", `calendars/${encodeURIComponent(calendarId)}/events`, construirEvento(n));
          await PagosDB.CalendarSync.guardarEvento(key, { eventId: creado.id, diaMes, titulo: n.titulo, cuerpoTexto: n.cuerpo });
        }
      } else {
        const creado = await llamarApi("POST", `calendars/${encodeURIComponent(calendarId)}/events`, construirEvento(n));
        await PagosDB.CalendarSync.guardarEvento(key, { eventId: creado.id, diaMes, titulo: n.titulo, cuerpoTexto: n.cuerpo });
      }
    }

    // Borra los que ya no están activos (se desactivó ese recordatorio, o se pausó la cuenta)
    for (const slot of SLOTS) {
      if (slotsActivos.has(slot)) continue;
      const key = `${cuenta.id}:${slot}`;
      const registro = await PagosDB.CalendarSync.obtenerEvento(key);
      if (!registro) continue;
      await borrarEventoSeguro(calendarId, registro.eventId);
      await PagosDB.CalendarSync.eliminarEvento(key);
    }
  }

  async function borrarEventoSeguro(calendarId, eventId) {
    try {
      await llamarApi("DELETE", `calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
    } catch (err) {
      // Si ya no existe (por ejemplo, borrado a mano desde Calendar), no pasa nada.
    }
  }

  async function eliminarCuenta(cuentaId, ctx) {
    const { PagosDB } = ctx;
    const cfg = await PagosDB.CalendarSync.obtenerConfig();
    if (!cfg.calendarId) return;
    for (const slot of SLOTS) {
      const key = `${cuentaId}:${slot}`;
      const registro = await PagosDB.CalendarSync.obtenerEvento(key);
      if (!registro) continue;
      await borrarEventoSeguro(cfg.calendarId, registro.eventId);
      await PagosDB.CalendarSync.eliminarEvento(key);
    }
  }

  async function sincronizarTodo(ctx) {
    const { PagosDB, cuentas } = ctx;
    for (const cuenta of cuentas) {
      await sincronizarCuenta(cuenta, ctx);
    }
    // Si llegamos hasta aquí es que la sincronización completa funcionó, así
    // que cualquier "pendienteSinc" de un intento silencioso fallido anterior
    // ya quedó al día — se limpia aquí mismo, sin depender de qué camino
    // (interactivo o silencioso) haya llamado a esta función.
    const cfg = await PagosDB.CalendarSync.obtenerConfig();
    await PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfg, { ultimaSincTs: Date.now(), pendienteSinc: false }));
  }

  // ---------- activar / desactivar ----------

  async function activar(ctx) {
    await pedirToken(false); // siempre visible: es la primera vez, debe venir de un click
    const cfg = await ctx.PagosDB.CalendarSync.obtenerConfig();
    await ctx.PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfg, { activo: true }));
    await sincronizarTodo(ctx);
  }

  // Envoltura para TODO disparador que no venga directo de un click de la
  // persona (guardar/borrar una cuenta, renombrar una categoría, cambiar los
  // recordatorios por defecto, el intento al abrir la app). Pide el token en
  // modo silencioso nada más: si Google no puede renovarlo solo (sesión
  // vencida, permiso revocado, sin internet), no truena ni muestra ninguna
  // ventana emergente — sólo marca "pendiente de sincronizar" para que
  // "Sincronizar ahora" (un botón, o sea un click real) lo retome después.
  async function conTokenSilencioso(ctx, fn) {
    const cfg = await ctx.PagosDB.CalendarSync.obtenerConfig();
    if (!cfg.activo) return;
    try {
      await pedirToken(true);
    } catch (err) {
      await ctx.PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfg, { pendienteSinc: true }));
      return;
    }
    try {
      await fn();
      const cfgActual = await ctx.PagosDB.CalendarSync.obtenerConfig();
      await ctx.PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfgActual, { pendienteSinc: false }));
    } catch (err) {
      const cfgActual = await ctx.PagosDB.CalendarSync.obtenerConfig();
      await ctx.PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfgActual, { pendienteSinc: true }));
    }
  }

  function intentarSincronizacionSilenciosa(ctx) {
    return conTokenSilencioso(ctx, () => sincronizarTodo(ctx));
  }

  function sincronizarCuentaEnSegundoPlano(cuenta, ctx) {
    return conTokenSilencioso(ctx, () => sincronizarCuenta(cuenta, ctx));
  }

  function eliminarCuentaEnSegundoPlano(cuentaId, ctx) {
    return conTokenSilencioso(ctx, () => eliminarCuenta(cuentaId, ctx));
  }

  async function desactivar(ctx, borrarCalendarioTambien) {
    const { PagosDB } = ctx;
    const cfg = await PagosDB.CalendarSync.obtenerConfig();

    if (borrarCalendarioTambien && cfg.calendarId) {
      try {
        await llamarApi("DELETE", `calendars/${encodeURIComponent(cfg.calendarId)}`);
      } catch (err) {
        // si falla (por ejemplo ya no existe, o sin conexión), igual desactivamos localmente
      }
      await PagosDB.CalendarSync.limpiarTodosLosEventos();
      await PagosDB.CalendarSync.guardarConfig({ key: "config", activo: false, calendarId: null, ultimaSincTs: null });
    } else {
      await PagosDB.CalendarSync.guardarConfig(Object.assign({}, cfg, { activo: false }));
    }

    if (accessToken && gisDisponible()) {
      window.google.accounts.oauth2.revoke(accessToken, () => {});
    }
    accessToken = null;
    accessTokenExp = 0;
  }

  window.CalendarSync = {
    configurado,
    gisDisponible,
    activar,
    desactivar,
    // Variantes "interactivas": asumen que pueden pedir un token visible si
    // hace falta (se llaman directo desde un botón, está bien).
    sincronizarCuenta,
    sincronizarTodo,
    eliminarCuenta,
    // Variantes "silenciosas": para cualquier disparador automático
    // (guardar/borrar cuenta, renombrar categoría, cambios en los
    // recordatorios por defecto, intento al abrir la app). Nunca truenan ni
    // muestran una ventana de Google; si no pueden, marcan "pendiente".
    intentarSincronizacionSilenciosa,
    sincronizarCuentaEnSegundoPlano,
    eliminarCuentaEnSegundoPlano,
  };
})(window);

/* logic.js
 * Lógica pura (sin DOM) compartida entre app.js (página) y service-worker.js.
 * Se carga como script clásico en ambos contextos, por eso se cuelga de `self`.
 */
(function (global) {
  "use strict";

  const MS_DIA = 24 * 60 * 60 * 1000;

  function soloFecha(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function hoy() {
    return soloFecha(new Date());
  }

  // Último día válido de un mes dado (para meses cortos, p.ej. día 31 en febrero)
  function ultimoDiaDelMes(anio, mesIndex) {
    return new Date(anio, mesIndex + 1, 0).getDate();
  }

  function construirFechaEnMes(anio, mesIndex, diaDeseado) {
    const dia = Math.min(diaDeseado, ultimoDiaDelMes(anio, mesIndex));
    return new Date(anio, mesIndex, dia);
  }

  // Próxima ocurrencia (>= desde) de un día-del-mes recurrente.
  function proximaOcurrencia(diaDelMes, desde) {
    const base = soloFecha(desde);
    let candidato = construirFechaEnMes(base.getFullYear(), base.getMonth(), diaDelMes);
    if (candidato < base) {
      const mesSig = base.getMonth() + 1;
      candidato = construirFechaEnMes(base.getFullYear(), mesSig, diaDelMes);
    }
    return candidato;
  }

  function sumarDias(fecha, dias) {
    return new Date(fecha.getTime() + dias * MS_DIA);
  }

  function diffDias(a, b) {
    return Math.round((soloFecha(a).getTime() - soloFecha(b).getTime()) / MS_DIA);
  }

  function formatoISO(fecha) {
    const y = fecha.getFullYear();
    const m = String(fecha.getMonth() + 1).padStart(2, "0");
    const d = String(fecha.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  // Config de notificación por defecto (se usa a nivel global y como base por cuenta)
  function defaultNotifConfig() {
    return {
      corte: { activa: true, dias: 0 },       // aviso el día de corte (o "dias" antes)
      recordatorio1: { activa: true, dias: 5 }, // días antes de la fecha límite
      recordatorio2: { activa: true, dias: 1 }, // días antes de la fecha límite
    };
  }

  function resolverNotifConfig(cuenta, globalSettings) {
    if (cuenta.notifPersonalizada && cuenta.notif) return cuenta.notif;
    return (globalSettings && globalSettings.notif) || defaultNotifConfig();
  }

  /**
   * Calcula el ciclo vigente (próxima fecha de corte y próxima fecha límite)
   * para una cuenta, a partir de "desde" (por defecto hoy).
   *
   * El límite manda: se busca su próxima ocurrencia, y el corte se calcula
   * como el que le corresponde a ESE límite (no de forma independiente),
   * para que ambas fechas queden siempre en el mismo ciclo de facturación.
   * Por ejemplo: corte día 20, límite día 5 -> el límite del 5 de agosto
   * corresponde al corte del 20 de julio (mes anterior), no al del 20 de
   * agosto.
   */
  function calcularCiclo(cuenta, desde) {
    const base = desde || hoy();
    const limite = proximaOcurrencia(cuenta.fechaLimite, base);

    let anioCorte = limite.getFullYear();
    let mesCorte = limite.getMonth();
    if (cuenta.fechaCorte > cuenta.fechaLimite) {
      mesCorte -= 1; // el corte cayó en el mes calendario anterior al límite
    }
    const corte = construirFechaEnMes(anioCorte, mesCorte, cuenta.fechaCorte);
    return { corte, limite };
  }

  /**
   * Devuelve la lista de notificaciones "programadas" para una cuenta en su
   * ciclo vigente: fecha en que deben dispararse, y un id estable para
   * no repetirlas dos veces en el mismo ciclo.
   */
  function notificacionesDeCuenta(cuenta, globalSettings, desde) {
    const base = desde || hoy();
    const cfg = resolverNotifConfig(cuenta, globalSettings);
    const { corte, limite } = calcularCiclo(cuenta, base);
    const out = [];

    if (cfg.corte && cfg.corte.activa) {
      const fecha = sumarDias(corte, -Math.abs(cfg.corte.dias || 0));
      out.push({
        slot: "corte",
        cuentaId: cuenta.id,
        fechaDisparo: fecha,
        cicloAnchor: formatoISO(corte),
        titulo: `Corte: ${cuenta.tipoPago || cuenta.descripcion || "Cuenta"}`,
        cuerpo: `${etiquetaCuenta(cuenta)} — corte el ${formatoLegible(corte)}.`,
      });
    }
    if (cfg.recordatorio1 && cfg.recordatorio1.activa) {
      const fecha = sumarDias(limite, -Math.abs(cfg.recordatorio1.dias || 0));
      out.push({
        slot: "recordatorio1",
        cuentaId: cuenta.id,
        fechaDisparo: fecha,
        cicloAnchor: formatoISO(limite),
        titulo: `Pago próximo: ${cuenta.tipoPago || cuenta.descripcion || "Cuenta"}`,
        cuerpo: `${etiquetaCuenta(cuenta)} — vence el ${formatoLegible(limite)}.`,
      });
    }
    if (cfg.recordatorio2 && cfg.recordatorio2.activa) {
      const fecha = sumarDias(limite, -Math.abs(cfg.recordatorio2.dias || 0));
      out.push({
        slot: "recordatorio2",
        cuentaId: cuenta.id,
        fechaDisparo: fecha,
        cicloAnchor: formatoISO(limite),
        titulo: `¡Último aviso!: ${cuenta.tipoPago || cuenta.descripcion || "Cuenta"}`,
        cuerpo: `${etiquetaCuenta(cuenta)} — vence el ${formatoLegible(limite)}.`,
      });
    }
    return out;
  }

  function etiquetaCuenta(cuenta) {
    return cuenta.nombrePersonalizado
      ? `${cuenta.categoria} · ${cuenta.nombrePersonalizado}`
      : cuenta.categoria;
  }

  function formatoLegible(fecha) {
    return fecha.toLocaleDateString("es-MX", { day: "numeric", month: "long" });
  }

  function formatoMoneda(monto) {
    return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(monto || 0);
  }

  /**
   * Determina el estado de urgencia de una cuenta hoy, para pintar la píldora
   * de estatus en la tarjeta: 'vencido' | 'urgente' | 'proximo' | 'al_dia'
   */
  function estatusCuenta(cuenta, desde, pagosDelCiclo) {
    const base = desde || hoy();
    const { corte, limite } = calcularCiclo(cuenta, base);
    const cicloAnchor = formatoISO(limite);
    const pagado = pagosDelCiclo && pagosDelCiclo[cuenta.id] === cicloAnchor;

    const diasParaLimite = diffDias(limite, base);
    let estado = "al_dia";
    if (!pagado) {
      if (diasParaLimite < 0) estado = "vencido";
      else if (diasParaLimite <= 1) estado = "urgente";
      else if (diasParaLimite <= 5) estado = "proximo";
    }
    return { estado, corte, limite, diasParaLimite, pagado, cicloAnchor };
  }

  /**
   * Recorre todas las cuentas y devuelve las notificaciones que ya deberían
   * haberse disparado (fechaDisparo <= hoy) y aún no están registradas en notifLog.
   */
  function notificacionesPendientes(cuentas, globalSettings, yaMostradas, desde) {
    const base = desde || hoy();
    const pendientes = [];
    (cuentas || []).forEach((cuenta) => {
      if (cuenta.pausada) return;
      const items = notificacionesDeCuenta(cuenta, globalSettings, base);
      items.forEach((n) => {
        if (soloFecha(n.fechaDisparo) > base) return; // aún no toca
        const key = `${n.cuentaId}:${n.slot}:${n.cicloAnchor}`;
        if (yaMostradas && yaMostradas.has(key)) return;
        pendientes.push(Object.assign({ key }, n));
      });
    });
    return pendientes;
  }

  global.PagosLogic = {
    hoy,
    soloFecha,
    proximaOcurrencia,
    calcularCiclo,
    sumarDias,
    defaultNotifConfig,
    resolverNotifConfig,
    notificacionesDeCuenta,
    notificacionesPendientes,
    estatusCuenta,
    formatoMoneda,
    formatoLegible,
    formatoISO,
    etiquetaCuenta,
    diffDias,
  };
})(typeof self !== "undefined" ? self : this);

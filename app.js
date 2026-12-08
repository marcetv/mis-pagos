/* app.js — Mis Pagos
 * Usa PagosLogic (logic.js) y PagosDB (db.js), ya cargados como <script>.
 */
(function () {
  "use strict";

  const L = window.PagosLogic;
  const DB = window.PagosDB;

  const $ = (sel) => document.querySelector(sel);

  const vistaLista = $("#vistaLista");
  const vistaFormulario = $("#vistaFormulario");
  const vistaAjustes = $("#vistaAjustes");
  const listaCuentasEl = $("#listaCuentas");
  const estadoVacioEl = $("#estadoVacio");
  const resumenBarra = $("#resumenBarra");
  const contadorEstados = $("#contadorEstados");
  const toastEl = $("#toast");

  let cuentas = [];
  let pagosMapa = {};
  let settingsGlobal = null;
  let categorias = [];

  // ---------- utilidades de vista / navegación ----------

  function mostrarToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastEl.style.opacity = "1";
    clearTimeout(mostrarToast._t);
    mostrarToast._t = setTimeout(() => {
      toastEl.style.opacity = "0";
      setTimeout(() => (toastEl.hidden = true), 200);
    }, 2200);
  }

  function irAVista(nombre) {
    vistaLista.classList.toggle("oculto", nombre !== "lista");
    vistaFormulario.classList.toggle("oculto", nombre !== "formulario");
    vistaAjustes.classList.toggle("oculto", nombre !== "ajustes");
    window.scrollTo(0, 0);
  }

  function abrirVistaConHistorial(nombre) {
    history.pushState({ vista: nombre }, "", "#" + nombre);
    irAVista(nombre);
  }

  window.addEventListener("popstate", (ev) => {
    const nombre = (ev.state && ev.state.vista) || "lista";
    irAVista(nombre);
  });

  // ---------- render de la lista ----------

  let filtroCategoria = "todos";
  let filtroTipoPago = "todos";

  function tipoPagoEfectivo(cuenta) {
    return cuenta.tipoPago === "Otro" ? cuenta.tipoPagoOtro || "Otro" : cuenta.tipoPago;
  }

  function cuentasFiltradas() {
    return cuentas.filter((c) => {
      if (filtroCategoria !== "todos" && c.categoria !== filtroCategoria) return false;
      if (filtroTipoPago !== "todos" && tipoPagoEfectivo(c) !== filtroTipoPago) return false;
      return true;
    });
  }

  function poblarFiltros() {
    const selCat = $("#filtroCategoria");
    const selTipo = $("#filtroTipoPago");

    const nombresCategorias = categorias.map((c) => c.nombre);
    selCat.innerHTML =
      `<option value="todos">Todos los identificadores</option>` +
      nombresCategorias.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join("");
    if (!nombresCategorias.includes(filtroCategoria)) filtroCategoria = "todos";
    selCat.value = filtroCategoria;

    const tiposEnUso = [...new Set(cuentas.map(tipoPagoEfectivo).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    selTipo.innerHTML =
      `<option value="todos">Todos los tipos de pago</option>` +
      tiposEnUso.map((n) => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join("");
    if (!tiposEnUso.includes(filtroTipoPago)) filtroTipoPago = "todos";
    selTipo.value = filtroTipoPago;
  }

  $("#filtroCategoria").addEventListener("change", (ev) => {
    filtroCategoria = ev.target.value;
    renderLista();
  });
  $("#filtroTipoPago").addEventListener("change", (ev) => {
    filtroTipoPago = ev.target.value;
    renderLista();
  });
  $("#btnLimpiarFiltros").addEventListener("click", () => {
    filtroCategoria = "todos";
    filtroTipoPago = "todos";
    renderLista();
  });

  function renderResumen(lista) {
    const conteo = { vencido: 0, urgente: 0, proximo: 0, al_dia: 0 };
    lista.forEach((c) => {
      const { estado } = L.estatusCuenta(c, L.hoy(), pagosMapa);
      conteo[estado]++;
    });
    $("#cVencido").textContent = conteo.vencido;
    $("#cUrgente").textContent = conteo.urgente;
    $("#cProximo").textContent = conteo.proximo;
    $("#cAlDia").textContent = conteo.al_dia;
    contadorEstados.hidden = lista.length === 0;

    if (cuentas.length === 0) {
      resumenBarra.textContent = "Sin cuentas registradas";
    } else if (lista.length === 0) {
      resumenBarra.textContent = "Sin resultados para este filtro";
    } else if (conteo.vencido > 0) {
      resumenBarra.textContent = `${conteo.vencido} pago${conteo.vencido > 1 ? "s" : ""} vencido${conteo.vencido > 1 ? "s" : ""}`;
    } else if (conteo.urgente > 0) {
      resumenBarra.textContent = `${conteo.urgente} pago${conteo.urgente > 1 ? "s" : ""} urgente${conteo.urgente > 1 ? "s" : ""}`;
    } else {
      resumenBarra.textContent = `${lista.length} cuenta${lista.length > 1 ? "s" : ""} al día`;
    }
  }

  const ETIQUETAS_ESTADO = {
    vencido: "Vencido",
    urgente: "Vence pronto",
    proximo: "Próximo",
    al_dia: "Al día",
  };

  function renderLista() {
    poblarFiltros();
    const filtradas = cuentasFiltradas();
    renderResumen(filtradas);

    const hayFiltros = filtroCategoria !== "todos" || filtroTipoPago !== "todos";
    $("#btnLimpiarFiltros").hidden = !hayFiltros;
    $("#filtrosLista").hidden = cuentas.length === 0;

    if (cuentas.length === 0) {
      listaCuentasEl.innerHTML = "";
      estadoVacioEl.hidden = false;
      return;
    }
    estadoVacioEl.hidden = true;

    if (filtradas.length === 0) {
      listaCuentasEl.innerHTML = `<p class="sin-resultados-filtro">No hay cuentas con este filtro.</p>`;
      return;
    }

    const hoy = L.hoy();
    const conEstado = filtradas.map((c) => ({ cuenta: c, info: L.estatusCuenta(c, hoy, pagosMapa) }));
    const orden = { vencido: 0, urgente: 1, proximo: 2, al_dia: 3 };
    conEstado.sort((a, b) => {
      const d = orden[a.info.estado] - orden[b.info.estado];
      if (d !== 0) return d;
      return a.info.diasParaLimite - b.info.diasParaLimite;
    });

    listaCuentasEl.innerHTML = conEstado
      .map(({ cuenta, info }) => tarjetaHTML(cuenta, info))
      .join("");
  }

  // Encuentra, entre las notificaciones activas de la cuenta, la próxima que
  // se activaría (o la más reciente si ya venció), para mostrar la fecha
  // exacta en la tarjeta.
  function proximoAvisoTexto(cuenta) {
    const hoy = L.hoy();
    const notifs = L.notificacionesDeCuenta(cuenta, settingsGlobal, hoy).filter(
      (n) => !(pagosMapa[cuenta.id] === n.cicloAnchor && n.slot !== "corte")
    );
    if (notifs.length === 0) return "Sin recordatorios activos";
    notifs.sort((a, b) => a.fechaDisparo - b.fechaDisparo);
    const prox = notifs[0];
    const dias = L.diffDias(prox.fechaDisparo, hoy);
    if (dias < 0) return `Aviso pendiente desde hace ${Math.abs(dias)} día(s)`;
    if (dias === 0) return "Próximo aviso: hoy";
    if (dias === 1) return "Próximo aviso: mañana";
    return `Próximo aviso: ${L.formatoLegible(prox.fechaDisparo)}`;
  }

  function tarjetaHTML(cuenta, info) {
    const titulo = L.etiquetaCuenta(cuenta);
    const tipoPago = tipoPagoEfectivo(cuenta);
    return `
      <article class="tarjeta-cuenta" data-estado="${info.estado}" data-id="${cuenta.id}">
        <div>
          <div class="tarjeta-cuenta__categoria">${escapeHTML(cuenta.categoria)}</div>
          <div class="tarjeta-cuenta__titulo">${escapeHTML(titulo)}</div>
          <div class="tarjeta-cuenta__desc">${escapeHTML(cuenta.descripcion)}${tipoPago ? " · " + escapeHTML(tipoPago) : ""}</div>
        </div>
        <div class="tarjeta-cuenta__monto">${L.formatoMoneda(cuenta.montoMensual)}</div>

        <div class="tarjeta-cuenta__fechas">
          <span>Corte: <b>${info.corte.getDate()}</b></span>
          <span>Límite: <b>${info.limite.getDate()}</b></span>
          <span>${diasTexto(info)}</span>
        </div>

        <div class="tarjeta-cuenta__aviso">${escapeHTML(proximoAvisoTexto(cuenta))}</div>

        <div class="tarjeta-cuenta__pie">
          <span class="pildora pildora--${info.estado}">${ETIQUETAS_ESTADO[info.estado]}</span>
          <div class="tarjeta-cuenta__acciones">
            <button class="btn-mini btn-mini--pagado" data-pagado="${info.pagado}" data-accion="pagado" data-id="${cuenta.id}" data-ciclo="${info.cicloAnchor}">
              ${info.pagado ? "Pagado ✓" : "Marcar pagado"}
            </button>
            <button class="btn-mini btn-mini--editar" data-accion="editar" data-id="${cuenta.id}">Editar</button>
          </div>
        </div>
      </article>`;
  }

  function diasTexto(info) {
    if (info.pagado) return "Este ciclo ya está cubierto";
    if (info.diasParaLimite < 0) return `Venció hace ${Math.abs(info.diasParaLimite)} día(s)`;
    if (info.diasParaLimite === 0) return "Vence hoy";
    if (info.diasParaLimite === 1) return "Vence mañana";
    return `Vence en ${info.diasParaLimite} días`;
  }

  function escapeHTML(s) {
    return String(s || "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  listaCuentasEl.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-accion]");
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.accion === "editar") {
      abrirFormulario(cuentas.find((c) => c.id === id));
    } else if (btn.dataset.accion === "pagado") {
      alternarPagado(id, btn.dataset.ciclo, btn.dataset.pagado === "true");
    }
  });

  async function alternarPagado(id, ciclo, estabaPagado) {
    if (estabaPagado) {
      await DB.Pagos.quitarMarca(id);
    } else {
      await DB.Pagos.marcarPagado(id, ciclo);
    }
    pagosMapa = await DB.Pagos.obtenerMapa();
    renderLista();
  }

  // ---------- formulario: config de notificaciones (3 filas reutilizables) ----------

  const DEF_SLOTS = [
    { key: "corte", titulo: "Aviso de corte", detalle: "días antes/en el día de corte" },
    { key: "recordatorio1", titulo: "Recordatorio 1", detalle: "días antes de la fecha límite" },
    { key: "recordatorio2", titulo: "Recordatorio 2", detalle: "días antes de la fecha límite" },
  ];

  function filaNotifHTML(prefijo, slot, cfg) {
    return `
      <div class="fila-notif" data-slot="${slot.key}">
        <input type="checkbox" id="${prefijo}_${slot.key}_activa" ${cfg.activa ? "checked" : ""} />
        <div class="fila-notif__texto">
          <div class="fila-notif__titulo">${slot.titulo}</div>
          <div class="fila-notif__detalle">${slot.detalle}</div>
          ${prefijo === "cuenta" ? `<div class="fila-notif__fecha" data-fecha-slot></div>` : ""}
        </div>
        <input type="number" min="0" max="60" id="${prefijo}_${slot.key}_dias" value="${cfg.dias}" />
      </div>`;
  }

  function pintarBloqueNotif(contenedor, prefijo, cfg) {
    contenedor.innerHTML = DEF_SLOTS.map((slot) => filaNotifHTML(prefijo, slot, cfg[slot.key])).join("");
    if (prefijo === "cuenta") actualizarFechasNotifPersonalizada();
  }

  // Recalcula y muestra, para cada una de las 3 filas del bloque de la cuenta
  // que se está editando, la fecha EXACTA en la que se activaría — en vivo,
  // según los valores actuales del formulario (corte, límite y días antes).
  function actualizarFechasNotifPersonalizada() {
    const filas = bloqueNotifPersonalizada.querySelectorAll(".fila-notif");
    if (filas.length === 0) return;
    const fc = clamp(parseInt($("#fechaCorte").value, 10), 1, 31);
    const fl = clamp(parseInt($("#fechaLimite").value, 10), 1, 31);
    const ciclo = L.calcularCiclo({ fechaCorte: fc, fechaLimite: fl }, L.hoy());

    filas.forEach((fila) => {
      const slotKey = fila.dataset.slot;
      const elFecha = fila.querySelector("[data-fecha-slot]");
      if (!elFecha) return;
      const activaInput = fila.querySelector(`#cuenta_${slotKey}_activa`);
      const diasInput = fila.querySelector(`#cuenta_${slotKey}_dias`);
      if (!activaInput.checked) {
        elFecha.textContent = "Desactivado";
        elFecha.classList.add("fila-notif__fecha--apagado");
        return;
      }
      elFecha.classList.remove("fila-notif__fecha--apagado");
      const dias = parseInt(diasInput.value, 10) || 0;
      const anchor = slotKey === "corte" ? ciclo.corte : ciclo.limite;
      const fecha = L.sumarDias(anchor, -Math.abs(dias));
      elFecha.textContent = `Se activará el ${L.formatoLegible(fecha)}`;
    });
  }

  function leerBloqueNotif(prefijo) {
    const cfg = {};
    DEF_SLOTS.forEach((slot) => {
      cfg[slot.key] = {
        activa: $(`#${prefijo}_${slot.key}_activa`).checked,
        dias: parseInt($(`#${prefijo}_${slot.key}_dias`).value, 10) || 0,
      };
    });
    return cfg;
  }

  // ---------- formulario: alta / edición de cuenta ----------

  const formCuenta = $("#formCuenta");
  const campoCategoria = $("#categoria");
  const campoTipoPago = $("#tipoPago");
  const campoTipoPagoOtro = $("#campoTipoPagoOtro");
  const notifPersonalizadaChk = $("#notifPersonalizada");
  const bloqueNotifPersonalizada = $("#bloqueNotifPersonalizada");
  const filaNuevaCategoria = $("#filaNuevaCategoria");
  const nuevaCategoriaTexto = $("#nuevaCategoriaTexto");

  function actualizarVisibilidadCampos() {
    campoTipoPagoOtro.hidden = campoTipoPago.value !== "Otro";
  }
  campoTipoPago.addEventListener("change", actualizarVisibilidadCampos);

  // ---------- identificadores de cuenta (categorías editables) ----------

  async function cargarCategorias() {
    categorias = await DB.Categorias.listar();
    if (categorias.length === 0) {
      for (const nombre of ["Departamento", "Casa propia", "Gastos personales", "Proyecto especial"]) {
        await DB.Categorias.agregar(nombre);
      }
      categorias = await DB.Categorias.listar();
    }
    // Migración: si alguna cuenta trae un identificador que ya no está en la lista
    // (por ejemplo, de una versión anterior de la app), lo agregamos para no perderlo.
    const nombresConocidos = new Set(categorias.map((c) => c.nombre));
    let faltanNuevas = false;
    for (const cuenta of cuentas) {
      if (cuenta.categoria && !nombresConocidos.has(cuenta.categoria)) {
        await DB.Categorias.agregar(cuenta.categoria);
        nombresConocidos.add(cuenta.categoria);
        faltanNuevas = true;
      }
    }
    if (faltanNuevas) categorias = await DB.Categorias.listar();
  }

  function poblarSelectCategorias(valorActual) {
    const opciones = categorias.map((c) => c.nombre);
    if (valorActual && !opciones.includes(valorActual)) opciones.push(valorActual);
    campoCategoria.innerHTML =
      opciones.map((nombre) => `<option value="${escapeHTML(nombre)}">${escapeHTML(nombre)}</option>`).join("") +
      `<option value="__nueva__">+ Agregar nueva categoría…</option>`;
    campoCategoria.value = valorActual || opciones[0] || "";
  }

  campoCategoria.addEventListener("change", () => {
    if (campoCategoria.value === "__nueva__") {
      filaNuevaCategoria.hidden = false;
      nuevaCategoriaTexto.value = "";
      nuevaCategoriaTexto.focus();
    } else {
      filaNuevaCategoria.hidden = true;
    }
  });

  $("#btnNuevaCategoriaGuardar").addEventListener("click", async () => {
    const nombre = nuevaCategoriaTexto.value.trim();
    if (!nombre) {
      mostrarToast("Escribe un nombre para la categoría");
      return;
    }
    const cat = await DB.Categorias.agregar(nombre);
    await cargarCategorias();
    poblarSelectCategorias(cat.nombre);
    filaNuevaCategoria.hidden = true;
    renderListaCategorias();
  });

  $("#btnNuevaCategoriaCancelar").addEventListener("click", () => {
    filaNuevaCategoria.hidden = true;
    campoCategoria.value = categorias[0] ? categorias[0].nombre : "";
  });

  nuevaCategoriaTexto.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      $("#btnNuevaCategoriaGuardar").click();
    }
  });

  notifPersonalizadaChk.addEventListener("change", () => {
    bloqueNotifPersonalizada.hidden = !notifPersonalizadaChk.checked;
    if (notifPersonalizadaChk.checked && !bloqueNotifPersonalizada.dataset.pintado) {
      pintarBloqueNotif(bloqueNotifPersonalizada, "cuenta", L.defaultNotifConfig());
      bloqueNotifPersonalizada.dataset.pintado = "1";
    }
  });

  $("#fechaCorte").addEventListener("input", actualizarFechasNotifPersonalizada);
  $("#fechaLimite").addEventListener("input", actualizarFechasNotifPersonalizada);
  bloqueNotifPersonalizada.addEventListener("input", actualizarFechasNotifPersonalizada);
  bloqueNotifPersonalizada.addEventListener("change", actualizarFechasNotifPersonalizada);

  function abrirFormulario(cuenta) {
    formCuenta.reset();
    $("#tituloFormulario").textContent = cuenta ? "Editar cuenta" : "Nueva cuenta";
    $("#btnEliminarCuenta").hidden = !cuenta;
    $("#cuentaId").value = cuenta ? cuenta.id : "";

    filaNuevaCategoria.hidden = true;
    poblarSelectCategorias(cuenta ? cuenta.categoria : (categorias[0] && categorias[0].nombre));

    if (cuenta) {
      $("#nombrePersonalizado").value = cuenta.nombrePersonalizado || "";
      $("#descripcion").value = cuenta.descripcion || "";
      campoTipoPago.value = cuenta.tipoPago || "Luz";
      $("#tipoPagoOtro").value = cuenta.tipoPagoOtro || "";
      $("#fechaCorte").value = cuenta.fechaCorte;
      $("#fechaLimite").value = cuenta.fechaLimite;
      $("#montoMensual").value = cuenta.montoMensual;
      notifPersonalizadaChk.checked = !!cuenta.notifPersonalizada;
      bloqueNotifPersonalizada.hidden = !cuenta.notifPersonalizada;
      pintarBloqueNotif(bloqueNotifPersonalizada, "cuenta", cuenta.notif || L.defaultNotifConfig());
      bloqueNotifPersonalizada.dataset.pintado = "1";
    } else {
      notifPersonalizadaChk.checked = false;
      bloqueNotifPersonalizada.hidden = true;
      bloqueNotifPersonalizada.dataset.pintado = "";
    }
    actualizarVisibilidadCampos();
    abrirVistaConHistorial("formulario");
  }

  $("#btnAgregar").addEventListener("click", () => abrirFormulario(null));
  $("#btnCerrarFormulario").addEventListener("click", () => history.back());
  $("#btnCancelarFormulario").addEventListener("click", () => history.back());
  $("#btnCerrarAjustes").addEventListener("click", () => history.back());
  $("#btnAjustes").addEventListener("click", () => {
    abrirVistaConHistorial("ajustes");
    actualizarDiagnostico();
    actualizarEstadoCalendar();
  });

  formCuenta.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const id = $("#cuentaId").value || crearId();
    const fechaCorte = clamp(parseInt($("#fechaCorte").value, 10), 1, 31);
    const fechaLimite = clamp(parseInt($("#fechaLimite").value, 10), 1, 31);

    const cuenta = {
      id,
      categoria: campoCategoria.value,
      nombrePersonalizado: $("#nombrePersonalizado").value.trim(),
      descripcion: $("#descripcion").value.trim(),
      tipoPago: campoTipoPago.value,
      tipoPagoOtro: $("#tipoPagoOtro").value.trim(),
      fechaCorte,
      fechaLimite,
      montoMensual: parseFloat($("#montoMensual").value) || 0,
      notifPersonalizada: notifPersonalizadaChk.checked,
      notif: notifPersonalizadaChk.checked ? leerBloqueNotif("cuenta") : null,
    };

    await DB.Cuentas.guardar(cuenta);
    await recargarDatos();
    sincronizarCuentaConCalendarSiActivo(cuenta);
    mostrarToast("Cuenta guardada");
    history.back();
  });

  $("#btnEliminarCuenta").addEventListener("click", async () => {
    const id = $("#cuentaId").value;
    if (!id) return;
    if (!confirm("¿Eliminar esta cuenta? Esta acción no se puede deshacer.")) return;
    await DB.Cuentas.eliminar(id);
    await DB.Pagos.quitarMarca(id);
    await recargarDatos();
    eliminarCuentaDeCalendarSiActivo(id);
    mostrarToast("Cuenta eliminada");
    history.back();
  });

  function clamp(n, min, max) {
    if (isNaN(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function crearId() {
    return "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // ---------- ajustes: identificadores de cuenta ----------

  const listaCategoriasEl = $("#listaCategorias");

  function renderListaCategorias() {
    if (categorias.length === 0) {
      listaCategoriasEl.innerHTML = `<p class="ayuda">Aún no hay identificadores. Agrega el primero abajo.</p>`;
      return;
    }
    listaCategoriasEl.innerHTML = categorias
      .map(
        (c) => `
      <div class="fila-categoria" data-id="${c.id}">
        <input type="text" class="fila-categoria__nombre" value="${escapeHTML(c.nombre)}" maxlength="40" />
        <button type="button" class="fila-categoria__eliminar" data-id="${c.id}" aria-label="Eliminar identificador">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0 1 12.5A2 2 0 0 0 9 21h6a2 2 0 0 0 2-1.5L18 7"/></svg>
        </button>
      </div>`
      )
      .join("");
  }

  listaCategoriasEl.addEventListener("change", async (ev) => {
    const input = ev.target.closest(".fila-categoria__nombre");
    if (!input) return;
    const id = input.closest(".fila-categoria").dataset.id;
    const nuevo = input.value.trim();
    if (!nuevo) {
      mostrarToast("El nombre no puede quedar vacío");
      renderListaCategorias();
      return;
    }
    await DB.Categorias.renombrar(id, nuevo);
    await cargarCategorias();
    renderListaCategorias();
    await recargarDatos(); // refleja el nuevo nombre en las cuentas que ya lo usaban
    resincronizarTodoConCalendarSiActivo(); // el nombre del identificador aparece en los avisos de Calendar
    mostrarToast("Identificador actualizado");
  });

  listaCategoriasEl.addEventListener("click", async (ev) => {
    const btn = ev.target.closest(".fila-categoria__eliminar");
    if (!btn) return;
    const cat = categorias.find((c) => c.id === btn.dataset.id);
    if (!cat) return;
    if (!confirm(`¿Eliminar "${cat.nombre}"?`)) return;
    const resultado = await DB.Categorias.eliminar(cat.id);
    if (!resultado.ok) {
      mostrarToast(`No se puede eliminar: ${resultado.enUso} cuenta(s) lo usan todavía`);
      return;
    }
    await cargarCategorias();
    renderListaCategorias();
    mostrarToast("Identificador eliminado");
  });

  $("#btnAjustesAgregarCategoria").addEventListener("click", async () => {
    const input = $("#ajustesNuevaCategoriaTexto");
    const nombre = input.value.trim();
    if (!nombre) {
      mostrarToast("Escribe un nombre para la categoría");
      return;
    }
    await DB.Categorias.agregar(nombre);
    input.value = "";
    await cargarCategorias();
    renderListaCategorias();
    mostrarToast("Identificador agregado");
  });

  $("#ajustesNuevaCategoriaTexto").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      $("#btnAjustesAgregarCategoria").click();
    }
  });

  // ---------- ajustes: notificaciones globales ----------

  const bloqueNotifGlobal = $("#bloqueNotifGlobal");

  async function pintarAjustesGlobales() {
    pintarBloqueNotif(bloqueNotifGlobal, "global", settingsGlobal.notif);
  }

  bloqueNotifGlobal.addEventListener("change", async () => {
    settingsGlobal.notif = leerBloqueNotif("global");
    await DB.Settings.guardar(settingsGlobal);
    resincronizarTodoConCalendarSiActivo();
  });

  // ---------- integración opcional con Google Calendar ----------
  // calendar-sync.js (cargado como <script> antes que este archivo) hace el
  // trabajo real contra la API de Google. Aquí sólo se decide CUÁNDO
  // llamarlo: los disparadores automáticos (guardar/borrar una cuenta,
  // renombrar una categoría, cambiar los recordatorios por defecto, o abrir
  // la app) usan siempre las variantes "en segundo plano" de calendar-sync.js
  // — nunca abren una ventana de Google sin que la persona haya tocado un
  // botón ella misma.

  function ctxCalendar() {
    return { PagosLogic: L, PagosDB: DB, settingsGlobal, cuentas };
  }

  function sincronizarCuentaConCalendarSiActivo(cuenta) {
    if (!window.CalendarSync) return;
    window.CalendarSync.sincronizarCuentaEnSegundoPlano(cuenta, ctxCalendar()).catch((err) => {
      console.error("Error sincronizando con Google Calendar", err);
    });
  }

  function eliminarCuentaDeCalendarSiActivo(cuentaId) {
    if (!window.CalendarSync) return;
    window.CalendarSync.eliminarCuentaEnSegundoPlano(cuentaId, ctxCalendar()).catch((err) => {
      console.error("Error quitando el aviso de Google Calendar", err);
    });
  }

  function resincronizarTodoConCalendarSiActivo() {
    if (!window.CalendarSync) return;
    window.CalendarSync.intentarSincronizacionSilenciosa(ctxCalendar()).catch((err) => {
      console.error("Error sincronizando con Google Calendar", err);
    });
  }

  const estadoCalendarEl = $("#estadoCalendar");
  const calendarUltimaSincEl = $("#calendarUltimaSinc");
  const btnConectarCalendar = $("#btnConectarCalendar");
  const accionesCalendarConectado = $("#accionesCalendarConectado");
  const btnSincronizarCalendar = $("#btnSincronizarCalendar");
  const btnDesconectarCalendar = $("#btnDesconectarCalendar");

  async function actualizarEstadoCalendar() {
    if (!estadoCalendarEl) return; // la tarjeta aún no existe en el DOM (no debería pasar)

    if (!window.CalendarSync || !window.CalendarSync.configurado()) {
      estadoCalendarEl.textContent = "No disponible";
      estadoCalendarEl.dataset.activo = "false";
      btnConectarCalendar.hidden = true;
      accionesCalendarConectado.hidden = true;
      calendarUltimaSincEl.hidden = true;
      return;
    }

    const cfg = await DB.CalendarSync.obtenerConfig();
    estadoCalendarEl.dataset.activo = String(cfg.activo);
    estadoCalendarEl.textContent = cfg.activo ? "Conectado" : "No conectado";
    btnConectarCalendar.hidden = cfg.activo;
    accionesCalendarConectado.hidden = !cfg.activo;

    if (cfg.activo && cfg.ultimaSincTs) {
      const fecha = new Date(cfg.ultimaSincTs).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
      calendarUltimaSincEl.hidden = false;
      calendarUltimaSincEl.textContent = cfg.pendienteSinc
        ? `Última sincronización: ${fecha} (hay cambios recientes sin subir todavía)`
        : `Última sincronización: ${fecha}`;
    } else if (cfg.activo) {
      calendarUltimaSincEl.hidden = false;
      calendarUltimaSincEl.textContent = "Aún no se ha sincronizado";
    } else {
      calendarUltimaSincEl.hidden = true;
    }
  }

  if (btnConectarCalendar) {
    btnConectarCalendar.addEventListener("click", async () => {
      if (!window.CalendarSync || !window.CalendarSync.configurado()) {
        mostrarToast("Falta configurar la integración con Google Calendar");
        return;
      }
      btnConectarCalendar.disabled = true;
      try {
        await window.CalendarSync.activar(ctxCalendar());
        mostrarToast("Conectado con Google Calendar");
      } catch (err) {
        console.error(err);
        mostrarToast("No se pudo conectar con Google Calendar");
      } finally {
        btnConectarCalendar.disabled = false;
        await actualizarEstadoCalendar();
      }
    });
  }

  if (btnSincronizarCalendar) {
    btnSincronizarCalendar.addEventListener("click", async () => {
      btnSincronizarCalendar.disabled = true;
      try {
        await window.CalendarSync.sincronizarTodo(ctxCalendar());
        mostrarToast("Sincronizado con Google Calendar");
      } catch (err) {
        console.error(err);
        mostrarToast("No se pudo sincronizar con Google Calendar");
      } finally {
        btnSincronizarCalendar.disabled = false;
        await actualizarEstadoCalendar();
      }
    });
  }

  if (btnDesconectarCalendar) {
    btnDesconectarCalendar.addEventListener("click", async () => {
      const borrarTambien = confirm(
        'Para desconectar: Aceptar borra también el calendario "Mis Pagos" (y todos sus eventos) de tu cuenta de Google. Cancelar sólo desconecta la app — el calendario se queda como está, por si quieres volver a conectarlo después.'
      );
      try {
        await window.CalendarSync.desactivar(ctxCalendar(), borrarTambien);
        mostrarToast(borrarTambien ? "Calendario desconectado y borrado" : "Calendario desconectado");
      } catch (err) {
        console.error(err);
        mostrarToast("No se pudo desconectar");
      } finally {
        await actualizarEstadoCalendar();
      }
    });
  }

  // ---------- permisos de notificación ----------

  const estadoPermisoEl = $("#estadoPermiso");
  const btnActivarNotif = $("#btnActivarNotif");

  function actualizarEstadoPermiso() {
    const permiso = ("Notification" in window) ? Notification.permission : "unsupported";
    const activo = permiso === "granted";
    estadoPermisoEl.dataset.activo = String(activo);
    estadoPermisoEl.textContent = activo ? "Activadas" : permiso === "denied" ? "Bloqueadas por el navegador" : "No activadas";
    btnActivarNotif.hidden = activo;
  }

  btnActivarNotif.addEventListener("click", async () => {
    if (!("Notification" in window)) {
      mostrarToast("Este navegador no soporta notificaciones");
      return;
    }
    const permiso = await Notification.requestPermission();
    actualizarEstadoPermiso();
    if (permiso === "granted") {
      mostrarToast("Notificaciones activadas");
      registrarPeriodicSync();
      revisarNotificacionesPendientes();
    } else {
      mostrarToast("No se activaron las notificaciones");
    }
  });

  // ---------- revisión de notificaciones al abrir la app ----------

  async function revisarNotificacionesPendientes() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const pendientes = L.notificacionesPendientes(cuentas, settingsGlobal, new Set());
    for (const n of pendientes) {
      if (pagosMapa[n.cuentaId] === n.cicloAnchor && n.slot !== "corte") continue;
      const yaMostrada = await DB.NotifLog.yaMostrada(n.key);
      if (yaMostrada) continue;
      mostrarNotificacionLocal(n);
      await DB.NotifLog.marcar(n.key);
    }
    // Igual que en el service worker: se registra siempre, para que el
    // diagnóstico sepa cuándo fue la última revisión real, sin importar si
    // hubo o no avisos que mostrar esta vez.
    await DB.Settings.marcarUltimaRevision(Date.now());
  }

  function mostrarNotificacionLocal(n) {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then((reg) =>
        reg.showNotification(n.titulo, { body: n.cuerpo, icon: "icons/icon-192.png", tag: n.key })
      );
    } else if ("Notification" in window) {
      new Notification(n.titulo, { body: n.cuerpo, icon: "icons/icon-192.png", tag: n.key });
    }
  }

  // ---------- service worker + periodic background sync (mejor esfuerzo) ----------

  async function registrarServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    try {
      await navigator.serviceWorker.register("service-worker.js");
    } catch (err) {
      console.error("No se pudo registrar el service worker", err);
    }
  }

  async function registrarPeriodicSync() {
    try {
      const reg = await navigator.serviceWorker.ready;
      if ("periodicSync" in reg) {
        const status = await navigator.permissions.query({ name: "periodic-background-sync" });
        if (status.state === "granted") {
          await reg.periodicSync.register("check-payments", { minInterval: 12 * 60 * 60 * 1000 });
        }
      } else if ("sync" in reg) {
        await reg.sync.register("check-payments-once");
      }
    } catch (err) {
      // No disponible en este navegador/versión; el chequeo al abrir la app sigue funcionando.
    }
  }

  // ---------- diagnóstico honesto del chequeo en segundo plano ----------
  // En vez de prometer algo que el navegador no garantiza, esta tarjeta en
  // Ajustes muestra el estado REAL: si la app está instalada, si Chrome ya
  // concedió el permiso de revisión en segundo plano, y cuándo fue la última
  // vez que de verdad se ejecutó una revisión (haya sido al abrir la app o
  // en segundo plano).

  function appInstalada() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  async function estadoChequeoSegundoPlano() {
    if (!("serviceWorker" in navigator) || !("PeriodicSyncManager" in window)) {
      return { texto: "No disponible en este navegador", ok: false };
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      if (!("periodicSync" in reg)) return { texto: "No disponible en este navegador", ok: false };
      const status = await navigator.permissions.query({ name: "periodic-background-sync" });
      if (status.state !== "granted") {
        return { texto: "Aún no concedido (úsala seguido para que Chrome lo active)", ok: false };
      }
      const tags = await reg.periodicSync.getTags();
      return tags.includes("check-payments")
        ? { texto: "Activo", ok: true }
        : { texto: "Concedido, pero no registrado todavía", ok: false };
    } catch (err) {
      return { texto: "No se pudo consultar", ok: false };
    }
  }

  async function actualizarDiagnostico() {
    const elInstalada = $("#diagInstalada");
    const elBgSync = $("#diagBgSync");
    const elPersistente = $("#diagPersistente");
    const elUltimaRevision = $("#diagUltimaRevision");
    if (!elInstalada) return; // la tarjeta aún no existe en el DOM (no debería pasar, pero por si acaso)

    const instalada = appInstalada();
    elInstalada.textContent = instalada ? "Sí" : "No — instálala desde el menú del navegador";
    elInstalada.dataset.ok = String(instalada);

    const bgSync = await estadoChequeoSegundoPlano();
    elBgSync.textContent = bgSync.texto;
    elBgSync.dataset.ok = String(bgSync.ok);

    let persistente = false;
    if (navigator.storage && navigator.storage.persisted) {
      try {
        persistente = await navigator.storage.persisted();
      } catch (err) {
        persistente = false;
      }
    }
    elPersistente.textContent = persistente ? "Sí" : "No concedido";
    elPersistente.dataset.ok = String(persistente);

    settingsGlobal = await DB.Settings.obtener();
    elUltimaRevision.textContent = settingsGlobal.ultimaRevisionTs
      ? new Date(settingsGlobal.ultimaRevisionTs).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })
      : "Todavía no se ha revisado";
  }

  $("#btnRevisarAhora").addEventListener("click", async () => {
    await recargarDatos();
    await revisarNotificacionesPendientes();
    await actualizarDiagnostico();
    mostrarToast("Revisión completa");
  });

  // ---------- exportar / importar respaldo ----------

  $("#btnExportar").addEventListener("click", async () => {
    const datos = { version: 1, exportadoEl: new Date().toISOString(), cuentas, settings: settingsGlobal, pagos: pagosMapa };
    const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const fecha = L.formatoISO(L.hoy());
    a.href = url;
    a.download = `mis-pagos-respaldo-${fecha}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    mostrarToast("Respaldo exportado");
  });

  $("#btnImportar").addEventListener("click", () => $("#inputImportar").click());

  $("#inputImportar").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const texto = await file.text();
      const datos = JSON.parse(texto);
      if (!Array.isArray(datos.cuentas)) throw new Error("Formato inválido");
      for (const cuenta of datos.cuentas) {
        await DB.Cuentas.guardar(cuenta);
      }
      if (datos.settings) await DB.Settings.guardar(datos.settings);
      if (datos.pagos) {
        for (const [cuentaId, cicloAnchor] of Object.entries(datos.pagos)) {
          await DB.Pagos.marcarPagado(cuentaId, cicloAnchor);
        }
      }
      await recargarDatos();
      mostrarToast("Respaldo importado");
    } catch (err) {
      mostrarToast("No se pudo leer el archivo de respaldo");
    } finally {
      ev.target.value = "";
    }
  });

  // ---------- carga inicial ----------

  async function recargarDatos() {
    cuentas = await DB.Cuentas.listar();
    pagosMapa = await DB.Pagos.obtenerMapa();
    renderLista();
  }

  async function iniciar() {
    settingsGlobal = await DB.Settings.obtener();
    await recargarDatos();
    await cargarCategorias();
    renderListaCategorias();
    pintarAjustesGlobales();
    actualizarEstadoPermiso();

    // vista inicial según el hash (soporta recarga con #ajustes, por ejemplo)
    const inicial = location.hash.replace("#", "") || "lista";
    history.replaceState({ vista: inicial }, "", inicial === "lista" ? location.pathname : "#" + inicial);
    irAVista(inicial);
    if (inicial === "ajustes") {
      actualizarDiagnostico();
      actualizarEstadoCalendar();
    }

    // Pide almacenamiento persistente: reduce el riesgo de que el navegador
    // borre las cuentas guardadas bajo presión de espacio. Es silencioso, no
    // interrumpe con ningún permiso visible para la persona.
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }

    await registrarServiceWorker();
    if ("Notification" in window && Notification.permission === "granted") {
      registrarPeriodicSync();
    }
    revisarNotificacionesPendientes();

    // Intento de sincronización silenciosa con Google Calendar (si la
    // integración ya está conectada): nunca muestra una ventana de Google,
    // sólo se pone al día si puede renovar el acceso solo. No bloquea el
    // resto del arranque de la app.
    resincronizarTodoConCalendarSiActivo();

    // Revisa de nuevo si la app vuelve a primer plano (p. ej. cambió el día)
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        recargarDatos()
          .then(revisarNotificacionesPendientes)
          .then(() => {
            if (!vistaAjustes.classList.contains("oculto")) {
              actualizarDiagnostico();
              actualizarEstadoCalendar();
            }
          });
      }
    });
  }

  iniciar();
})();

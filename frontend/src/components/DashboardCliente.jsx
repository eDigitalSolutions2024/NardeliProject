import { LuArrowLeft, LuTag, LuPackage, LuPercent, LuReceipt, LuPencil, LuFileText, LuGift, LuRefreshCw, LuMessageCircle, LuShieldAlert, LuHistory, LuX, LuPlus } from 'react-icons/lu';
import { aviso, pedirConfirmacion, pedirValor } from '../utils/avisos';
import SelectField from './ui/SelectField';
import SearchField from './ui/SearchField';
import { pedirPasswordAdmin } from '../utils/pedirPassword';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTema } from '../utils/tema';
import MostrarMas from './ui/MostrarMas';
import useMostrarMas from './ui/useMostrarMas';
import './Dashboard.css'; // estilos compartidos nd-* (pestañas, botones); ya no vienen de Dashboard al cargar por partes
import './DashboardCliente.css';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import API_BASE_URL, { API_ORIGIN, authHeaders } from '../api';
import ModalAccesoInvitaciones from './ModalAccesoInvitaciones';
import ModalAccesoEmpresaQR from './ModalAccesoEmpresaQR';
import ModalListaInvitaciones from './ModalListaInvitaciones';
import FormulariosNardeli from './FormulariosNardeli';
import ChecklistsReserva from './ChecklistsReserva';
import MiniCalendarioDisponibilidad from './MiniCalendarioDisponibilidad';
import useDisponibilidadReservas from '../hooks/useDisponibilidadReservas';

// Placeholder si no hay imagen
const PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="100%" height="100%" fill="#f3f4f6"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#9ca3af" font-family="Arial" font-size="14">Sin imagen</text></svg>`
  );

const resolveImg = (img) => {
  if (!img) return PLACEHOLDER;
  const clean = String(img).replace(/\\/g, '/');
  if (clean.startsWith('http')) return clean;
  return `${API_ORIGIN}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

// Parseo robusto de precio
const toPrice = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const s = v.trim().replace(/\s+/g, '').replace(',', '.').replace(/[^0-9.\-]/g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const money = (n) =>
  Number(n || 0).toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const DashboardCliente = ({ reservaId: reservaIdProp }) => {
  useTema(); // sigue el tema elegido en el Dashboard
  // Inventario (con precio para fallback visual)
  const [items, setItems] = useState([]); // [{id, nombre, categoria, stock, unidad, imagen, precio, descripcion}]
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [seleccion, setSeleccion] = useState({}); // { [id]: { item, qty } }
  const [error, setError] = useState('');

  const [showModalInvitaciones, setShowModalInvitaciones] = useState(false);
  const [reservaSeleccionadaId, setReservaSeleccionadaId] = useState(null);

  const [showModalEmpresaQR, setShowModalEmpresaQR] = useState(false);
  const [reservaEmpresaQRId, setReservaEmpresaQRId] = useState(null);

  const [showModalListaInvitaciones, setShowModalListaInvitaciones] = useState(false);
  const [reservaListaInvitacionesId, setReservaListaInvitacionesId] = useState(null);


  const role = localStorage.getItem('role');

  const abrirModalInvitaciones = (reservaId) => {
    setReservaSeleccionadaId(reservaId);
    setShowModalInvitaciones(true);
  };

  const abrirModalListaInvitaciones = (reservaId) => {
    setReservaListaInvitacionesId(reservaId);
    setShowModalListaInvitaciones(true);
  };

  const abrirModalEmpresaQR = (reservaId) => {
    setReservaEmpresaQRId(reservaId);
    setShowModalEmpresaQR(true);
  };


  // ====== AUTH: rol y perfil (para restringir y etiquetar issuer)
  const [me, setMe] = useState(null);           // { id, name, email, role }
  const [userRole, setUserRole] = useState(null); // 'admin' | 'assistant' | etc.

  // Snapshot de utensilios guardados en la BD
  const [utensiliosBD, setUtensiliosBD] = useState([]); // [{ itemId, nombre, precio, descripcion, ... }]

  // Descuento de la reserva (admin)
  const [descTipo, setDescTipo] = useState('monto'); // 'monto' | 'porcentaje'
  const [descValor, setDescValor] = useState(0);

  // ACCESORIOS
  const [accesorios, setAccesorios] = useState([]); // lista desde /accesorios
  const [loadingAcc, setLoadingAcc] = useState(false);
  const [selAccesorios, setSelAccesorios] = useState({}); // { [accesorioId]: qty }

  const [historial, setHistorial] = useState([]);
  const [showHistorial, setShowHistorial] = useState(false);

  // Productos a los que se aplicará el descuento global (por item, opcional)
const [discountItems, setDiscountItems] = useState({}); // { [itemId]: true }
  // Última selección de descuento confirmada con el backend (recién cargada
  // o recién guardada). Sirve para detectar cuándo el usuario está a punto
  // de DESMARCAR un producto que ya tenía el descuento aplicado.
  const discountBaselineRef = useRef({});
  const seQuitaAlgunDescuento = (nuevo) => {
    const anterior = discountBaselineRef.current || {};
    return Object.keys(anterior).some((k) => anterior[k] === true && !nuevo[k]);
  };

  // MODAL "Ver accesorios"
  const [showAccModal, setShowAccModal] = useState(false);

  const { search } = useLocation();
  const { reservaId: reservaIdParam } = useParams();
  const navigate = useNavigate();

  // Modo admin vía ?mode=admin
  // El "modo admin" ya no se activa solo con la URL: además el servidor tiene
  // que confirmar que la sesión es de admin/asistente (GET /auth/me).
  const modeParam = useMemo(() => new URLSearchParams(search).get('mode'), [search]);
  const isAdmin = useMemo(
    () => modeParam === 'admin' && (userRole === 'admin' || userRole === 'asistente'),
    [modeParam, userRole]
  );

  // Vista de solo lectura (?soloLectura=1) — se usa para eventos que ya
  // pasaron: se puede ver todo (precios, historial, recibos, invitaciones)
  // pero no agregar/quitar artículos, cambiar precios/descuentos, ni crear
  // recibos o invitaciones nuevas.
  const soloLectura = useMemo(() => new URLSearchParams(search).get('soloLectura') === '1', [search]);

  // Cotizador: ve precios y subtotal, pero no edita precios ni aplica descuentos.
  const isCotizador = userRole === 'cotizador';
  const verPrecios = isAdmin || isCotizador;

  // Rol asistente por API
  const isAssistant = useMemo(() => userRole === 'asistente', [userRole]);
  // ✅ staff = admin (por query) o admin/assistant real por API
  const isStaff = useMemo(() => isAdmin || isAssistant || userRole === 'admin', [isAdmin, isAssistant, userRole]);

  // Cargar /auth/me para saber el rol real
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    (async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!r.ok) return;
        const d = await r.json();
        setMe(d);
        const role = d?.role || d?.rol || d?.user?.role || d?.user?.rol || null;
        setUserRole(role);
      } catch {}
    })();
  }, [API_BASE_URL]);

  // Id de reserva inicial: prop > param > query
  const initialReservaId = useMemo(() => {
    const fromQuery = new URLSearchParams(search).get('reservaId');
    return reservaIdProp ?? reservaIdParam ?? fromQuery ?? null;
  }, [reservaIdProp, reservaIdParam, search]);

  // Estado real de reservaId (permite resolverlo con el token si no vino por URL)
  const [reservaId, setReservaId] = useState(initialReservaId);

  // Resolver reservaId con el token si no vino por URL/prop
  useEffect(() => {
    if (reservaId) return; // ya la tenemos
    const token = localStorage.getItem('token');
    if (!token) {
      window.location.href = '/login';
      return;
    }

    (async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/reservas/activa`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        if (d?.ok && d?.reservaId) {
          setReservaId(d.reservaId);
          const usp = new URLSearchParams(search);
          usp.set('reservaId', d.reservaId);
          window.history.replaceState({}, '', `/cliente/dashboard?${usp.toString()}`);
        } else {
          setError('No se pudo obtener tu reserva activa.');
        }
      } catch (e) {
        console.error('activa GET:', e);
        setError('No se pudo conectar para obtener tu reserva. Intenta de nuevo.');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservaId]);

  // 1) Cargar inventario (incluye precio como fallback)
  useEffect(() => {
    let alive = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const urlInv = `${API_BASE_URL}/productos/inventario`;
        const rInv = await fetch(urlInv, { headers: { 'Content-Type': 'application/json', ...authHeaders() } });
        if (!rInv.ok) throw new Error(`HTTP ${rInv.status} inventario`);
        const dInv = await rInv.json();
        const listInv = Array.isArray(dInv) ? dInv : (dInv.items || []);
        const normalizados = listInv.map((x) => ({
          id: x._id || x.id,
          nombre: x.nombre || 'Ítem',
          categoria: x.categoria || 'general',
          stock: Number(x.stock ?? x.cantidad ?? 0),
          unidad: x.unidad || 'pza',
          imagen: x.imagen || '',
          precio: toPrice(x.precio ?? 0), // fallback visual
          descripcion: x.descripcion || '' // descripción desde inventario
        }));
        if (alive) setItems(normalizados);
      } catch (e) {
        console.error('Error cargando inventario', e);
        if (alive) setError('No se pudo cargar el inventario.');
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => { alive = false; };
  }, [API_BASE_URL]);

  // 1b) Cargar ACCESORIOS
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoadingAcc(true);
        const r = await fetch(`${API_BASE_URL}/accesorios`);
        const list = r.ok ? await r.json() : [];
        if (alive) setAccesorios(Array.isArray(list) ? list : []);
      } catch (e) {
        console.error('accesorios GET:', e);
      } finally {
        if (alive) setLoadingAcc(false);
      }
    })();
    return () => { alive = false; };
  }, [API_BASE_URL]);

  // 2) Cargar descuento existente + accesorios guardados en la reserva
  useEffect(() => {
    if (!reservaId) return;
    (async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}`);
        if (!r.ok) return;
        const d = await r.json();

        // Descuento
        const des = d?.precios?.descuento || d?.descuento;
        if (des) {
          setDescTipo(des.tipo || 'monto');
          setDescValor(Number(des.valor || 0));
        }

        // Hidratar accesorios desde resumenSeleccion.accesorios (si no hay en memoria)
        if (Object.keys(selAccesorios || {}).length === 0) {
          const accResumen = d?.resumenSeleccion?.accesorios || [];
          if (Array.isArray(accResumen) && accResumen.length) {
            const pre = {};
            accResumen.forEach(a => {
              if (a?.accesorioId) pre[String(a.accesorioId)] = Number(a?.cantidad || 0);
            });
            if (Object.keys(pre).length) setSelAccesorios(pre);
          }
        }
      } catch (err) {
        console.error('GET reserva (descuento + accesorios):', err);
      }
    })();
  }, [reservaId, API_BASE_URL, selAccesorios]);

  // 2b) (duplicado light) Cargar descuento existente desde la reserva
  useEffect(() => {
    if (!reservaId) return;
    (async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}`);
        if (!r.ok) return;
        const d = await r.json();
        const des = d?.precios?.descuento || d?.descuento;
        if (des) {
          setDescTipo(des.tipo || 'monto');
          setDescValor(Number(des.valor || 0));
        }
      } catch {}
    })();
  }, [reservaId]);

  // Snapshot completo de la reserva para prefill del recibo (cliente, fechas, etc.)
  const [reservaData, setReservaData] = useState(null);

  const { porFecha, precargarDesde } = useDisponibilidadReservas();
  const fechaReserva = useMemo(() => {
    if (!reservaData?.fecha) return null;
    const d = new Date(reservaData.fecha);
    if (isNaN(d)) return null;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, [reservaData?.fecha]);

  useEffect(() => {
    if (!reservaData?.fecha) return;
    const d = new Date(reservaData.fecha);
    if (isNaN(d)) return;
    precargarDesde(d.getFullYear(), d.getMonth(), 0);
  }, [reservaData?.fecha, precargarDesde]);

  // === Pagos parciales / historial de recibos ===
const [receipts, setReceipts] = useState([]);     // historial de recibos de la reserva
const [loadingReceipts, setLoadingReceipts] = useState(false);

// Monto a cobrar en este recibo (por defecto: saldo)
const [paymentAmount, setPaymentAmount] = useState(0);


  useEffect(() => {
    if (!reservaId) return;
    (async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}`);
        if (!r.ok) return;
        const d = await r.json();
        setReservaData(d);
      } catch {}
    })();
  }, [reservaId, API_BASE_URL]);


useEffect(() => {
  if (!reservaId) { setReceipts([]); return; }
  let abort = false;
  (async () => {
    try {
      setLoadingReceipts(true);
      const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}/receipts`);
      const data = r.ok ? await r.json() : [];
      if (!abort) setReceipts(Array.isArray(data) ? data : (data.items || []));
    } catch {
      if (!abort) setReceipts([]);
    } finally {
      if (!abort) setLoadingReceipts(false);
    }
  })();
  return () => { abort = true; };
}, [reservaId, API_BASE_URL]);



  // 2c) Prefill de accesorios desde BD (si ya hay guardados como préstamo)
  useEffect(() => {
    if (!accesorios.length || !utensiliosBD.length) return;
    const pre = {};
    utensiliosBD.forEach(u => {
      if (u?.esPrestamo && (u?.accesorioOrigenId || u?.itemId)) {
        const key = String(u.accesorioOrigenId || u.itemId);
        pre[key] = Number(u.cantidad || 0);
      }
    });
    if (Object.keys(pre).length) setSelAccesorios(pre);
  }, [accesorios, utensiliosBD]);

  // 2d) Cargar accesorios desde localStorage si no había en BD
  useEffect(() => {
    if (!reservaId || !accesorios.length) return;
    if (Object.keys(selAccesorios).length > 0) return;
    const raw = localStorage.getItem(`acc_${reservaId}`);
    if (raw) {
      try { setSelAccesorios(JSON.parse(raw)); } catch {}
    }
  }, [reservaId, accesorios]); // eslint-disable-line

  // Persistir selección de accesorios en localStorage
  useEffect(() => {
    if (!reservaId) return;
    localStorage.setItem(`acc_${reservaId}`, JSON.stringify(selAccesorios));
  }, [selAccesorios, reservaId]);

  // Mapas rápidos
  const reservedPriceById = useMemo(() => {
    const m = new Map();
    (utensiliosBD || []).forEach(u => {
      const id = String(u.itemId || u.id || u._id);
      m.set(id, toPrice(u.precio));
    });
    return m;
  }, [utensiliosBD]);

  const invPriceById = useMemo(() => {
    const m = new Map();
    (items || []).forEach(p => m.set(String(p.id), toPrice(p.precio)));
    return m;
  }, [items]);

  // Precio para UI: 1) el que ya tiene esta reserva (precio congelado con el
  // que se cotizó)  2) catálogo (solo para artículos nuevos que nunca se han
  // agregado a esta reserva)  3) 0
  //
  // OJO: antes era al revés (catálogo primero) — eso hacía que con solo
  // volver a guardar el carrito de una reserva ya existente (p. ej. para
  // cambiar la cantidad de OTRO artículo), cualquier producto cuyo precio
  // hubiera subido en el catálogo desde que se cotizó se resincronizaba
  // solo, sin que nadie lo pidiera, cambiando el total que ya se le había
  // dado al cliente. Si de verdad se quiere actualizar el precio de un
  // artículo ya reservado, existe la acción dedicada "editar precio" por
  // artículo — esto no debe pasar como efecto secundario de guardar.
  const priceFor = (productId) => {
    const id = String(productId);

    const r = reservedPriceById.get(id);
    if (Number.isFinite(r) && r > 0) return r;

    const i = invPriceById.get(id);
    if (Number.isFinite(i) && i > 0) return i;

    return 0;
  };

  // Precio de catálogo puro (sin el congelado de la reserva) — se usa SOLO
  // para el precio que se muestra junto a cada artículo en la lista de
  // inventario (lado izquierdo), que debe reflejar siempre lo que hay hoy
  // en la BD de productos, aunque ese artículo ya esté en esta reserva con
  // un precio distinto. El precio ya congelado solo se usa en el resumen
  // de selección y en "Editar precio" (que edita justo ese congelado).
  const catalogPriceFor = (productId) => {
    const i = invPriceById.get(String(productId));
    return Number.isFinite(i) && i > 0 ? i : 0;
  };


  // 3) Cargar selección (BD o localStorage)
  useEffect(() => {
  if (!reservaId || items.length === 0) return;

  const mergeSeleccionFromSaved = (savedArr) => {
    if (!Array.isArray(savedArr) || savedArr.length === 0) return;

    // ⬅️ NUEVO: guardar snapshot completo para precios
    setUtensiliosBD(savedArr);

    const byId = new Map(items.map(it => [String(it.id), it]));
    const next = {};
    savedArr.forEach(s => {
      const sid = String(s.itemId || s.id || s._id);
      const base = byId.get(sid) || {
        id: sid,
        nombre: s.nombre || 'Ítem',
        categoria: s.categoria || 'general',
        unidad: s.unidad || 'pza',
        imagen: s.imagen || '',
        stock: Number(s.stock ?? 0),
        precio: toPrice(s.precio),
        descripcion: s.descripcion || ''
      };
      if (!base.descripcion && byId.get(sid)?.descripcion) {
        base.descripcion = byId.get(sid).descripcion;
      }
      next[sid] = { item: base, qty: Number(s.cantidad ?? s.qty ?? 0) };
    });
    const descuentosIniciales = {};

savedArr.forEach(s => {

  const sid = String(s.itemId || s.id || s._id);

  if (s.aplicarDescuento === true) {
    descuentosIniciales[sid] = true;
  }
});

setDiscountItems(descuentosIniciales);
    discountBaselineRef.current = descuentosIniciales;

    setSeleccion(next);
  };

    (async () => {
      try {
        let saved = null;
        const r1 = await fetch(`${API_BASE_URL}/reservas/${reservaId}/utensilios`);
        if (r1.ok) {
          const d1 = await r1.json();
          saved = Array.isArray(d1) ? d1 : d1.items;
        } else {
          const r2 = await fetch(`${API_BASE_URL}/reservas/${reservaId}`);
          if (r2.ok) {
            const d2 = await r2.json();
            saved = d2?.utensilios || d2?.items || d2?.seleccion || null;
          }
        }

        if (saved && saved.length) {
          mergeSeleccionFromSaved(saved);
          return;
        }

        const raw = localStorage.getItem(`sel_${reservaId}`);
        if (raw) {
          const arr = JSON.parse(raw);
          mergeSeleccionFromSaved(arr);
        }
      } catch (e) {
        console.error('cargar selección:', e);
        const raw = localStorage.getItem(`sel_${reservaId}`);
        if (raw) {
          try {
            const arr = JSON.parse(raw);
            mergeSeleccionFromSaved(arr);
          } catch {}
        }
      }
    })();
  }, [reservaId, items, API_BASE_URL]);

  // 4) Persistir selección en localStorage (con precio mostrado)
  useEffect(() => {
    if (!reservaId) return;
    const arr = Object.values(seleccion).map(({ item, qty }) => ({
      itemId: item.id,
      nombre: item.nombre,
      cantidad: qty,
      unidad: item.unidad,
      categoria: item.categoria,
      precio: priceFor(item.id),
      descripcion: item.descripcion || ''
    }));
    localStorage.setItem(`sel_${reservaId}`, JSON.stringify(arr));
  }, [seleccion, reservaId, reservedPriceById, invPriceById]);

  // ====== utilidades de UI
  const cats = useMemo(() => {
    const set = new Set(items.map(i => i.categoria));
    return ['Todas', ...Array.from(set)];
  }, [items]);

  const filtrados = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items.filter(i => {
      const passCat = !cat || cat === 'Todas' || i.categoria === cat;
      const hayTerm = !term || (
        i.nombre?.toLowerCase().includes(term) ||
        i.descripcion?.toLowerCase().includes(term)
      );
      return passCat && hayTerm;
    });
  }, [items, q, cat]);
  const mProd = useMostrarMas(filtrados); // en teléfono: de 5 en 5
  const mAcc = useMostrarMas(accesorios);

  const setQty = (item, qty) => {
    const stock = items.find(p => p.id === item.id)?.stock ?? 0;
    qty = Math.max(0, Math.min(qty, stock));
    setSeleccion(prev => {
      const next = { ...prev };
      if (qty === 0){
        delete next[item.id];
      } else {
        const snapshotItem = { ...item };
        next[item.id] = { item: snapshotItem, qty };
      }
      return next;
    });
  };

  const setQtyAcc = (acc, qty) => {
    const stock = Number(acc.stock ?? 0);
    qty = Math.max(0, Math.min(qty, stock));
    setSelAccesorios(prev => {
      const next = { ...prev };
      if (qty === 0) delete next[acc._id];
      else next[acc._id] = qty;
      return next;
    });
  };

  const inc = (item, delta) => setQty(item, (seleccion[item.id]?.qty || 0) + delta);

  const totalUnidades = useMemo(
    () => Object.values(seleccion).reduce((acc, x) => acc + x.qty, 0),
    [seleccion]
  );

  const totalMonto = useMemo(
    () => Object.values(seleccion).reduce((acc, x) => acc + (priceFor(x.item.id) * x.qty), 0),
    [seleccion, reservedPriceById, invPriceById]
  );

  const subTotalUI = totalMonto;

  // Subtotal solo de los productos con descuento activo
const subtotalDescuento = useMemo(
  () => Object.values(seleccion).reduce((acc, x) => {
    const idStr = String(x.item.id);
    if (!discountItems[idStr]) return acc; // este producto NO tiene descuento
    const linea = priceFor(x.item.id) * x.qty;
    return acc + linea;
  }, 0),
  [seleccion, discountItems, reservedPriceById, invPriceById]
);


  const descuentoMonto = useMemo(() => {
  const base = subtotalDescuento;        // solo sobre productos marcados
  const v = Number(descValor) || 0;
  if (!base || v <= 0) return 0;

  if (descTipo === 'porcentaje') {
    const pct = Math.max(0, Math.min(100, v)) / 100;
    return Math.min(base, base * pct);
  }

  // tipo = "monto": descuentas hasta lo que abarcan los productos marcados
  return Math.min(base, Math.max(0, v));
}, [descTipo, descValor, subtotalDescuento]);

  const totalConDescuento = useMemo(
    () => Math.max(0, subTotalUI - descuentoMonto),
    [subTotalUI, descuentoMonto]
  );
  // Suma de pagos ya registrados
const totalPagado = useMemo(() => {
  try {
    return (receipts || []).reduce((sum, r) => sum + Number(r?.amount || 0), 0);
  } catch { return 0; }
}, [receipts]);

// Saldo restante (no negativo)
const saldoRestante = useMemo(() => {
  const rest = Number(totalConDescuento || 0) - Number(totalPagado || 0);
  return Math.max(0, Number.isFinite(rest) ? rest : 0);
}, [totalConDescuento, totalPagado]);


  // ====== Guardar selección (persiste productos/utensilios)
  const guardarSeleccion = async () => {
    if (!reservaId) {
      aviso('No se encontró el ID de la reserva.');
      return false;
    }

    // Si esta selección desmarca un producto que ya tenía el descuento
    // aplicado, se pide contraseña de administrador como filtro extra.
    let adminPassword;
    if (seQuitaAlgunDescuento(discountItems)) {
      adminPassword = await pedirPasswordAdmin('Vas a quitar el descuento de un producto. Ingresa la contraseña de un administrador para confirmar:');
      if (adminPassword === null) return false; // canceló
      if (!adminPassword.trim()) {
        aviso('Debes ingresar una contraseña.');
        return false;
      }
    }

    const token = localStorage.getItem('token') || '';
    const itemsPayload = Object.values(seleccion).map(({ item, qty }) => {
      const id = String(item.id);
      const base = {
        itemId: item.id,
        nombre: item.nombre,
        cantidad: qty,
        unidad: item.unidad,
        categoria: item.categoria,
        descripcion: item.descripcion || ''
      };
      if (reservedPriceById.has(id)) {
        base.precio = priceFor(id);
      }
      return base;
    });
    try {
      setSaving(true);
      const res = await fetch(`${API_BASE_URL}/reservas/${reservaId}/utensilios`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : undefined,
        },
        body: JSON.stringify({
          items: itemsPayload,
          discountItems,
          updatedAt: new Date().toISOString(),
          ...(adminPassword ? { adminPassword } : {})
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.msg || `HTTP ${res.status}`);
      }
      discountBaselineRef.current = discountItems;
      try {
        const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}/utensilios`);
        if (r.ok) setUtensiliosBD(await r.json());
      } catch {}
      aviso('¡Selección guardada!');
      return true;
    } catch (e) {
      console.error(e);
      aviso(e.message || 'No se pudo guardar la selección');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const cargarHistorial = async () => {
  try {
    if (!reservaId) {
      aviso('No se encontró la reserva.');
      return;
    }

    const res = await fetch(`${API_BASE_URL}/reservas/${reservaId}/historial`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` }
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data?.msg || `HTTP ${res.status}`);
    }

    setHistorial(Array.isArray(data?.historial) ? data.historial : []);
    setShowHistorial(true);
  } catch (e) {
    console.error('cargarHistorial:', e);
    aviso('No se pudo cargar el historial');
  }
};

  // ===== Vista del historial: tipo visual, filtro y fecha agrupada =====
  const [filtroHist, setFiltroHist] = useState('todos');
  const GRUPOS_HIST = [
    { id: 'todos', label: 'Todo' },
    { id: 'precio', label: 'Precios' },
    { id: 'producto', label: 'Productos' },
    { id: 'descuento', label: 'Descuentos' },
    { id: 'pago', label: 'Pagos' },
    { id: 'campo', label: 'Datos' },
    { id: 'otros', label: 'Otros' },
  ];
  const grupoDe = (h) => (['precio', 'producto', 'descuento', 'pago', 'campo'].includes(h.tipo) ? h.tipo : 'otros');
  const visualHist = (h) => {
    if (h.accion === 'price_denied') return { Icono: LuShieldAlert, tono: 'rojo' };
    switch (h.tipo) {
      case 'precio': return { Icono: LuTag, tono: 'dorado' };
      case 'producto': return { Icono: h.accion === 'add' ? LuPlus : LuPackage, tono: 'morado' };
      case 'descuento': return { Icono: LuPercent, tono: 'verde' };
      case 'pago': return { Icono: LuReceipt, tono: 'verde' };
      case 'formato': return { Icono: LuFileText, tono: 'azul' };
      case 'accesorios': return { Icono: LuGift, tono: 'morado' };
      case 'conversion': return { Icono: LuRefreshCw, tono: 'azul' };
      case 'estado': return { Icono: LuRefreshCw, tono: 'azul' };
      case 'invitacion': return { Icono: LuGift, tono: 'azul' };
      case 'checklist': return { Icono: LuFileText, tono: 'azul' };
      case 'whatsapp': return { Icono: LuMessageCircle, tono: h.accion === 'alert_error' ? 'rojo' : 'verde' };
      default: return { Icono: LuPencil, tono: 'gris' };
    }
  };
  // Cambio "antes → después" para mostrarlo en chips (si aplica)
  const chipsHist = (h) => {
    const dinero = (n) => `$${Number(n ?? 0).toFixed(2)}`;
    if (h.tipo === 'precio' && h.accion === 'price_update') return [dinero(h.valorAntes), dinero(h.valorDespues)];
    if (h.tipo === 'descuento') return [dinero(h.descuentoAntes), dinero(h.descuentoDespues)];
    if (h.tipo === 'producto' && h.accion === 'update' && !h.etiqueta) return [`${h.cantidadAntes ?? '?'} pza`, `${h.cantidadDespues ?? '?'} pza`];
    if (h.tipo === 'campo' && h.campo !== 'creacion' && (h.valorAntes != null || h.valorDespues != null)) return [String(h.valorAntes ?? '—'), String(h.valorDespues ?? '—')];
    return null;
  };
  const tituloHist = (h) => {
    if (h.tipo === 'precio' && h.accion === 'price_update') return h.etiqueta || 'Precio modificado';
    if (h.tipo === 'campo') return h.etiqueta || h.campo || 'Dato modificado';
    if (h.tipo === 'producto' && h.etiqueta) return h.etiqueta;
    if (h.tipo === 'producto') {
      const n = h.producto?.nombre || '';
      return h.accion === 'add' ? `Producto agregado: ${n}` : h.accion === 'remove' ? `Producto quitado: ${n}` : `Cantidad cambiada: ${n}`;
    }
    if (h.tipo === 'descuento') return h.accion === 'discount_remove' ? 'Descuento quitado' : 'Descuento modificado';
    return formatearCambio(h);
  };
  const diaHist = (f) => {
    const d = new Date(f); const hoy = new Date(); const ayer = new Date(); ayer.setDate(hoy.getDate() - 1);
    const mismo = (a, b) => a.toDateString() === b.toDateString();
    if (mismo(d, hoy)) return 'Hoy';
    if (mismo(d, ayer)) return 'Ayer';
    return d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  };

  const formatearCambio = (item) => {
  if (item.tipo === 'conversion') {
    if (item.accion === 'evento_a_cotizacion') return 'Convertido de evento a cotización';
    if (item.accion === 'cotizacion_a_evento') return 'Convertido de cotización a evento';
  }

  if (item.tipo === 'campo') {
    const antes = item.valorAntes ?? '—';
    const despues = item.valorDespues ?? '—';
    return `${item.etiqueta || item.campo}: "${antes}" → "${despues}"`;
  }

  if (item.tipo === 'producto') {
    if (item.accion === 'add') return `Producto agregado: ${item.producto?.nombre || ''}`;
    if (item.accion === 'remove') return `Producto eliminado: ${item.producto?.nombre || ''}`;
    if (item.accion === 'update') return `Cantidad actualizada: ${item.producto?.nombre || ''} (${item.cantidadAntes ?? '?'} → ${item.cantidadDespues ?? '?'})`;
  }

  if (item.tipo === 'descuento') {
    return item.etiqueta || `Descuento actualizado: $${item.descuentoAntes ?? 0} → $${item.descuentoDespues ?? 0}`;
  }

  if (item.tipo === 'precio') {
    if (item.accion === 'price_update') return `${item.etiqueta || 'Precio'}: $${Number(item.valorAntes ?? 0).toFixed(2)} → $${Number(item.valorDespues ?? 0).toFixed(2)}`;
    return item.etiqueta || 'Intento de cambio de precio rechazado';
  }

  if (['pago', 'formato', 'accesorios', 'estado', 'invitacion', 'checklist'].includes(item.tipo)) {
    return item.etiqueta || 'Cambio registrado';
  }

  if (item.tipo === 'whatsapp') {
    if (item.accion === 'alert_sent') return 'Notificación WhatsApp enviada';
    if (item.accion === 'alert_error') return 'Error al enviar notificación WhatsApp';
  }

  return item.etiqueta || item.campo || 'Cambio registrado';
};

  // ====== Aplicar accesorios como préstamo (precio $0) a la reserva
  const aplicarAccesorios = async () => {
    if (!reservaId) return;
    const seleccionAcc = Object.entries(selAccesorios)
      .map(([accesorioId, cantidad]) => ({ accesorioId, cantidad: Number(cantidad || 0) }))
      .filter(x => x.cantidad > 0);

    if (seleccionAcc.length === 0) return; // no hay accesorios, saltar

    try {
      const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}/accesorios/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seleccion: seleccionAcc }),
      });
      if (!r.ok) {
        const t = await r.text().catch(()=> '');
        throw new Error(t || `HTTP ${r.status}`);
      }
      // refrescar snapshot opcional
      try {
        const r2 = await fetch(`${API_BASE_URL}/reservas/${reservaId}/utensilios`);
        if (r2.ok) setUtensiliosBD(await r2.json());
      } catch {}
      aviso('Accesorios guardados en la reserva');
      setShowAccModal(false);
    } catch (e) {
      console.error('aplicarAccesorios', e);
      aviso('No se pudieron aplicar los accesorios a la reserva');
    }
  };

  // ====== Finalizar: guarda productos + aplica accesorios
  const finalizarReserva = async () => {
  try {
    const ok = await guardarSeleccion();
    if (!ok) return;
    await aplicarAccesorios();
    aviso('Reserva finalizada y cambios guardados');
  } catch (e) {
    console.error('finalizarReserva', e);
    aviso('No se pudo finalizar la reserva');
  }
};

const actualizarReserva = async () => {
  try {
    const ok = await guardarSeleccion();
    if (!ok) return;
    await aplicarAccesorios();
    aviso('Saldos Actualizados');
  } catch (e) {
    console.error('Actualizar Saldo', e);
    aviso('No se pudo Actualizar el saldo de la reserva');
  }
};

  // ====== Editar precio (solo admin) — modifica SOLO el snapshot de utensilios
  const editarPrecio = async (item) => {
    if (!isAdmin && !isCotizador) return;
    if (!reservaId) { aviso('No hay reservaId'); return; }

    // 1) La contraseña de administrador se pide desde que se entra a editar (la valida el servidor).
    const adminPassword = await pedirPasswordAdmin(`Para editar el precio de "${item.nombre}" ingresa la contraseña de administrador:`);
    if (adminPassword === null) return; // canceló
    try {
      const chk = await fetch(`${API_BASE_URL}/reservas/verificar-clave-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ adminPassword, reservaId, articulo: item.nombre })
      });
      if (!chk.ok) {
        const j = await chk.json().catch(() => ({}));
        aviso(j?.msg || 'Contraseña de administrador incorrecta');
        return;
      }
    } catch {
      aviso('No se pudo verificar la contraseña. Revisa tu conexión.');
      return;
    }

    // 2) Nuevo precio
    const actual = priceFor(item.id);
    const input = await pedirValor(`Nuevo precio para "${item.nombre}"`, (Number.isFinite(actual) ? actual : 0).toFixed(2));
    if (input === null) return;

    const value = Number(String(input).replace(',', '.').trim());
    if (!Number.isFinite(value) || value < 0) {
      aviso('Precio inválido');
      return;
    }

    // 3) Confirmación antes de guardar
    const antes = Number.isFinite(actual) ? actual : 0;
    if (value === antes) { aviso('El precio nuevo es igual al actual; no se cambió nada.'); return; }
    if (!await pedirConfirmacion(`¿Seguro que quieres cambiar el precio de "${item.nombre}" de $${antes.toFixed(2)} a $${value.toFixed(2)}? Este cambio queda registrado con tu nombre.`, { peligro: true, titulo: 'Confirmar cambio de precio' })) return;

    // 4) Guardar (el servidor vuelve a validar la contraseña)
    const token = localStorage.getItem('token') || '';

    try {
      const resp = await fetch(
        `${API_BASE_URL}/reservas/${reservaId}/utensilios/${encodeURIComponent(item.id)}/precio`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ precio: value, nombre: item.nombre, adminPassword })
        }
      );

      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        let msg;
        try {
          const j = JSON.parse(text);
          msg = j?.msg || text;
        } catch {
          msg = text || `HTTP ${resp.status}`;
        }
        throw new Error(msg);
      }

      const data = await resp.json().catch(() => ({}));

      if (Array.isArray(data?.utensilios)) {
        setUtensiliosBD(data.utensilios);
      } else {
        const r = await fetch(`${API_BASE_URL}/reservas/${reservaId}/utensilios`);
        if (r.ok) setUtensiliosBD(await r.json());
      }

      setSeleccion(prev => (prev[item.id] ? { ...prev, [item.id]: { ...prev[item.id] } } : prev));
    } catch (err) {
      console.error('editarPrecio', err);
      aviso(
        err?.message?.includes('Failed to fetch')
          ? 'No se pudo contactar al servidor (posible CORS/preflight).'
          : err?.message || 'No se pudo actualizar el precio en la reserva'
      );
    }
  };

  // Derivado: accesorios seleccionados con sus datos (para el modal)
  const accesoriosSeleccionados = useMemo(() => {
    return Object.entries(selAccesorios)
      .map(([accesorioId, cantidad]) => {
        const acc = (accesorios || []).find(a => String(a._id) === String(accesorioId));
        if (!acc) return null;
        return {
          accesorioId: String(acc._id),
          nombre: acc.nombre,
          categoria: acc.categoria || 'Accesorio',
          unidad: acc.unidad || 'pza',
          cantidad: Number(cantidad || 0),
          precioReposicion: Number(acc.precioReposicion || 0),
          descripcion: acc.descripcion || '',
          imagen: acc.imagen || ''
        };
      })
      .filter(Boolean);
  }, [selAccesorios, accesorios]);

  // ====== RECIBO: estado, prefill y submit
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [activeTab, setActiveTab] = useState('panel');


  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${da}`;
  }, []);

  const [receiptForm, setReceiptForm] = useState({
    customerName: '',
    concept: '',
    paymentMethod: 'TRANSFERENCIA',
    currency: 'MXN',
    issuedAt: '', // YYYY-MM-DD
    notes: '',
    taxRate: 0.16,
    exchangeRate: '',
  });

 

 async function openReceiptModalPrefill() {
  if (!reservaData) {
    aviso('Aún no se carga la reserva. Intenta de nuevo en unos segundos.');
    return;
  }

  if (String(reservaData.tipoReserva || '').toLowerCase().trim() === 'cotizacion') {
    aviso('No se pueden generar recibos en una cotización. Primero conviértela en evento.', 'warning');
    return;
  }

  // Cargar tipo de cambio global primero
  let globalTC = null;
  try {
    const tcRes = await fetch(`${API_BASE_URL}/settings/tipo-cambio`);
    const tcData = await tcRes.json();
    if (tcData.value) globalTC = Number(tcData.value);
  } catch {}

  const fmtFechaMX = (d) => {
    try {
      const dt = d ? new Date(d) : null;
      return dt ? dt.toLocaleDateString('es-MX') : '';
    } catch { return ''; }
  };

  const cliente = (reservaData?.cliente || '').trim() || 'Cliente';
  const conceptoBase = [
    (reservaData?.tipoEvento || 'Evento'),
    fmtFechaMX(reservaData?.fecha)
  ].filter(Boolean).join(' – ');
  const concept = `${conceptoBase}${conceptoBase ? ' • ' : ''}Reserva ${reservaId || ''}`.trim();
  const notasParts = [
    reservaData?.descripcion && `Descripción: ${reservaData.descripcion}`,
    (reservaData?.horaInicio && reservaData?.horaFin) && `Horario: ${reservaData.horaInicio}–${reservaData.horaFin}`,
    Number.isFinite(+reservaData?.cantidadPersonas) && `Personas: ${reservaData.cantidadPersonas}`,
    reservaData?.correo && `Correo: ${reservaData.correo}`,
    reservaData?.telefono && `Tel: ${reservaData.telefono}`
  ].filter(Boolean);

  // Una sola llamada con todos los datos incluyendo el tipo de cambio
  setReceiptForm(f => ({
    ...f,
    customerName: cliente,
    concept,
    issuedAt: todayStr,
    currency: reservaData?.precios?.moneda || f.currency || 'MXN',
    notes: notasParts.join(' • '),
    ...(globalTC ? { exchangeRate: globalTC } : {}),
  }));

  setPaymentAmount(Number(saldoRestante || 0));
  setShowReceiptModal(true);
}


async function deleteReceiptById(id) {
  if (!id) return;
  if (!await pedirConfirmacion('¿Eliminar este recibo? Esta acción no se puede deshacer.')) return;

  try {
    const r = await fetch(`${API_BASE_URL}/receipts/${id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
    });

    if (!r.ok) {
      const text = await r.text().catch(() => '');
      let msg;
      try {
        const j = JSON.parse(text);
        msg = j?.msg || j?.error || text;
      } catch {
        msg = text || `HTTP ${r.status}`;
      }
      throw new Error(msg);
    }

    // refrescar lista de recibos después de borrar
    if (!reservaId) return;
    try {
      const rr = await fetch(`${API_BASE_URL}/reservas/${reservaId}/receipts`);
      const data = rr.ok ? await rr.json() : [];
      setReceipts(Array.isArray(data) ? data : (data.items || []));
    } catch (e) {
      console.error('refresh receipts after delete', e);
    }

    aviso('Recibo eliminado correctamente');
  } catch (err) {
    console.error('deleteReceiptById', err);
    aviso(err?.message || 'No se pudo eliminar el recibo');
  }
}



  async function submitReceipt() {
    try {
      if (!reservaId) return aviso('No hay reservaId');

      const itemsPayload = Object.values(seleccion).map(({ item, qty }) => ({
        description: item.nombre,
        quantity: qty,
        unitPrice: Number(priceFor(item.id) || 0),
      }));
      // === Validación: no sobrepagar ===
const esUSD = receiptForm.currency === 'USD';
const tipoCambio = Number(receiptForm.exchangeRate || 0);
if (esUSD && (!tipoCambio || tipoCambio <= 0)) {
  return aviso('Ingresa el tipo de cambio (MXN por USD) para continuar.');
}
const amtOriginal = Number(paymentAmount || 0);
let amt = esUSD ? amtOriginal * tipoCambio : amtOriginal;
if (!Number.isFinite(amtOriginal) || amtOriginal <= 0) {
  return aviso('El monto a cobrar debe ser mayor a cero.');
}
// Tolerancia: USD puede generar diferencias de centavos por redondeo del tipo de cambio
const tolerancia = esUSD ? 1.0 : 0.01;
if (amt > saldoRestante + tolerancia) {
  const maxUSD = esUSD ? (saldoRestante / tipoCambio).toFixed(2) : null;
  return aviso(esUSD
    ? `No puedes cobrar más del saldo restante. Máximo: USD $${maxUSD} (= $${saldoRestante.toFixed(2)} MXN)`
    : `No puedes cobrar más del saldo restante ($${saldoRestante.toFixed(2)}).`
  );
}
// Si está dentro de la tolerancia, ajustar al saldo exacto para que el backend no rechace
if (amt > saldoRestante) amt = saldoRestante;


      if (itemsPayload.length === 0) {
        return aviso('No hay artículos en la selección para generar el recibo.');
      }

      const payload = {
  customerName: receiptForm.customerName || 'Cliente',
  concept: receiptForm.concept || `Reserva ${reservaId}`,
  items: itemsPayload,
  taxRate: Number(receiptForm.taxRate || 0),
  currency: 'MXN',
  paymentMethod: receiptForm.paymentMethod || 'EFECTIVO',
  issuedAt: receiptForm.issuedAt || todayStr,
  issuedBy: me?.email || me?.name || 'centro de eventos Nardeli',
  notes: receiptForm.notes || '',
  tz: 'America/Ciudad_Juarez',
  amount: amt,  // siempre en MXN
  ...(esUSD && {
    amountOriginal: amtOriginal,
    currencyOriginal: 'USD',
    exchangeRate: tipoCambio,
  }),


  // 🔽 datos útiles de la reserva:
  orderId: reservaId,
  customerId: reservaData?.clienteId || undefined,   // si quieres enlazar al usuario autenticado
  contact: {
    email: reservaData?.correo || undefined,
    phone: reservaData?.telefono || undefined,
  },
  event: {
    type: reservaData?.tipoEvento || undefined,
    date: reservaData?.fecha || undefined,
    start: reservaData?.horaInicio || undefined,
    end: reservaData?.horaFin || undefined,
    people: reservaData?.cantidadPersonas || undefined,
  },
};


      const r = await fetch(`${API_BASE_URL}/receipts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(payload),
      });

      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || 'No se pudo crear el recibo');

      const id = data?.receipt?._id || data?.receipt?.id;
      if (!id) {
        aviso('Recibo creado, pero no se obtuvo el ID para el PDF.');
        setShowReceiptModal(false);
        return;
      }
      window.open(`${API_BASE_URL}/receipts/${id}/pdf`, '_blank');
      setShowReceiptModal(false);
    } catch (e) {
      console.error('submitReceipt', e);
      aviso(e?.message || 'Error al generar el recibo');
    }
  }



  // 👇 PÉGALO DEBAJO DE submitReceipt (o junto a tus helpers) y ANTES del return
function openReceiptPdfById(id) {
  if (!id) return;
  const url = `${API_BASE_URL}/receipts/${id}/pdf`;
  window.open(url, '_blank', 'noopener'); // abre en nueva pestaña
}



function openEstadoCuentaPdf() {
  if (!reservaId) {
    aviso('No hay reserva seleccionada');
    return;
  }

  const url =
    `${API_BASE_URL}/reservas/${reservaId}/estado-cuenta/pdf`;

  window.open(
    url,
    '_blank',
    'noopener'
  );
}


  // Cierra esta ventana y regresa a la página que la abrió; si se abrió directo, vuelve al panel.
  const volver = () => {
    window.close();
    setTimeout(() => navigate(isCotizador ? '/cotizador' : '/dashboard'), 250);
  };

  return (
    <div className="cliente-dashboard">
      <div className="cd-header">
        <button type="button" className="cd-back" onClick={volver} title="Volver y cerrar esta ventana">
          <LuArrowLeft aria-hidden="true" /> Volver
        </button>
        <div className="cd-header-text">
          <h2>Panel del Cliente</h2>
          <small>
            {isAdmin ? 'Vista de administrador — se muestran precios (desde la reserva)' : 'Selecciona los artículos que necesitas para tu evento'}
          </small>
        </div>
        <div className={`badge ${isAdmin ? 'admin' : 'ok'}`}>
          {isAdmin ? 'ADMIN' : 'Reserva'}{!isAdmin && ':'} {isAdmin ? '' : (reservaId || '—')}
        </div>
      </div>

      {isStaff && (
        <div className="nd-seg">
          {[
            { key: 'panel',      label: 'Panel Cliente' },
            { key: 'formatos',   label: 'Formatos' },
            { key: 'checklists', label: 'Checklists' },
          ].map(t => (
            <button
              key={t.key}
              className={`nd-seg-btn ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'formatos' && isStaff && (
        <FormulariosNardeli reservaId={reservaId} />
      )}

      {activeTab === 'checklists' && isStaff && (
        <ChecklistsReserva reservaId={reservaId} />
      )}

      <div className="cd-toolbar" style={{ display: activeTab !== 'panel' ? 'none' : undefined }}>
        <SearchField
          placeholder="Buscar (mesas, platos, sillas...)"
          value={q}
          onChange={setQ}
          style={{ flex: '1 1 260px' }}
        />
        <SelectField
          value={cat || 'Todas'}
          onChange={setCat}
          options={cats.map(c => ({ value: c, label: c }))}
          aria-label="Categoría"
        />
        <button className="cd-btn cd-btn-clear" onClick={() => { setQ(''); setCat(''); }}>
          Limpiar filtros
        </button>
      </div>

      <div className="cd-content" style={{ display: activeTab !== 'panel' ? 'none' : undefined }}>
        <div
          className="cd-main-col"
          style={soloLectura ? { pointerEvents: 'none', opacity: 0.6 } : undefined}
          title={soloLectura ? 'Evento pasado: solo consulta, no se pueden agregar ni quitar artículos' : undefined}
        >
        {/* Inventario */}
        <div className="cd-card">
          {loading ? (
            <div className="empty">Cargando inventario…</div>
          ) : error ? (
            <div className="empty">{error}</div>
          ) : filtrados.length === 0 ? (
            <div className="empty">No hay coincidencias con tu búsqueda.</div>
          ) : (
            <div className="inventory-grid">
              {mProd.visibles.map((it) => {
                const sel = seleccion[it.id];
                const qty = sel?.qty || 0;
                const stock = items.find(p => p.id === it.id)?.stock ?? 0;
                const agotado = stock <= 0;
                const precioNum = catalogPriceFor(it.id);

                return (
                  <div key={it.id} className="item-card">
                    <img
                      className="item-img"
                      src={resolveImg(it.imagen)}
                      alt={it.nombre}
                      onError={(e) => { e.currentTarget.src = PLACEHOLDER; }}
                    />
                    <div>
                      <h4 className="item-title" style={{ display:'flex', alignItems:'center', gap:8 }}>
                        {it.nombre}
                        {isCotizador && !isAdmin && <span className="item-price"> ${precioNum.toFixed(2)}</span>}
                        {(isAdmin || isCotizador) && (
                          <>
                            {isAdmin && <span className="item-price"> ${precioNum.toFixed(2)}</span>}
                            <button
                              type="button"
                              className="edit-price-btn"
                              onClick={() => editarPrecio(it)}
                              title="Editar precio de este artículo en la reserva"
                              style={{
                                fontSize: 12,
                                padding: '2px 8px',
                                borderRadius: 8,
                                border: '1px solid #ddd',
                                background: '#fff',
                                cursor: 'pointer'
                              }}
                            >
                              Editar precio
                            </button>
                          </>
                        )}
                      </h4>

                      <div className="item-meta">
                        <span className="badge">{it.categoria}</span>
                        <span className={`badge ${agotado ? 'out' : stock < 10 ? 'warn' : 'ok'}`}>
                          Stock: {stock} {it.unidad || 'pza'}
                        </span>
                      </div>

                      <div className="item-actions">
                        <div className="qty">
                          <button onClick={() => setQty(it, Math.max(0, qty - 1))} disabled={qty <= 0}>−</button>
                          <input
                            type="number"
                            min="0"
                            max={stock}
                            value={qty}
                            onChange={(e) => setQty(it, Number(e.target.value))}
                          />
                          <button onClick={() => setQty(it, Math.min(qty + 1, stock))} disabled={qty >= stock}>+</button>
                        </div>
                        <button
                          className="add-btn"
                          onClick={() => setQty(it, Math.min((qty || 0) + 1, stock))}
                          disabled={agotado}
                        >
                          Añadir
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <MostrarMas m={mProd} />
        </div>

        {/* ACCESORIOS */}
        <div className="cd-card">
          <h3>Accesorios (préstamo)</h3>
          {loadingAcc ? (
            <div className="empty">Cargando accesorios…</div>
          ) : accesorios.length === 0 ? (
            <div className="empty">No hay accesorios disponibles.</div>
          ) : (
            <div className="inventory-grid">
              {mAcc.visibles.map(acc => {
                const qty = selAccesorios[acc._id] || 0;
                const stock = Number(acc.stock ?? 0);
                const agotado = stock <= 0;
                return (
                  <div key={acc._id} className="item-card">
                    <img
                      className="item-img"
                      src={resolveImg(acc.imagen)}
                      alt={acc.nombre}
                      onError={(e) => { e.currentTarget.src = PLACEHOLDER; }}
                    />
                    <div>
                      <h4 className="item-title">{acc.nombre}</h4>
                      <div className="item-meta">
                        <span className="badge">{acc.categoria || 'Accesorio'}</span>
                        <span className={`badge ${agotado ? 'out' : stock < 10 ? 'warn' : 'ok'}`}>
                          Stock: {stock} {acc.unidad || 'pza'}
                        </span>
                      </div>

                      <div className="item-actions">
                        <div className="qty">
                          <button onClick={() => setQtyAcc(acc, Math.max(0, qty - 1))} disabled={qty <= 0}>−</button>
                          <input
                            type="number"
                            min="0"
                            max={stock}
                            value={qty}
                            onChange={(e) => setQtyAcc(acc, Number(e.target.value))}
                          />
                          <button onClick={() => setQtyAcc(acc, Math.min(qty + 1, stock))} disabled={qty >= stock}>+</button>
                        </div>
                        <button
                          className="add-btn"
                          onClick={() => setQtyAcc(acc, Math.min((qty || 0) + 1, stock))}
                          disabled={agotado}
                        >
                          Añadir
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <MostrarMas m={mAcc} />
        </div>
        </div>

        {/* Resumen (productos) */}
        <div className="cd-card summary">
          <div style={{display:'flex', alignItems:'center', justifyContent:'space-between'}}>
            <h3>Resumen de selección</h3>
            <button
              type="button"
              className="cd-btn"
              onClick={() => setShowAccModal(true)}
              title="Ver accesorios seleccionados"
            >
              Ver accesorios
            </button>
          </div>

          <div className="sel-list">
            {Object.values(seleccion).length === 0 ? (
              <div className="empty">Aún no has agregado artículos.</div>
            ) : (
              Object.values(seleccion).map(({ item, qty }) => {
              const p = priceFor(item.id);
              const sub = p * qty;
              const idStr = String(item.id);

              return (
                <div key={idStr} className="sel-item">
                  <div>
                    <strong>{item.nombre}</strong>
                    <div className="small">
                      <small>
                        {qty} {item.unidad || 'pza'} • {item.categoria}
                        {verPrecios && <strong>{money(sub)}</strong>}
                      </small>
                    </div>

                    {isAdmin && (
                      <label
                        className="small"
                        style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}
                      >
                        <input
                          type="checkbox"
                          checked={!!discountItems[idStr]}
                          disabled={soloLectura}
                          onChange={(e) =>
                            setDiscountItems(prev => ({
                              ...prev,
                              [idStr]: e.target.checked
                            }))
                          }
                        />
                        Aplicar descuento a este producto
                      </label>
                    )}
                  </div>

                  <div className="d-flex" style={{ display:'flex', alignItems:'center', gap:8 }}>
                    {verPrecios && <strong>${sub.toFixed(2)}</strong>}
                    {!soloLectura && (
                      <button className="del" onClick={() => setQty(item, 0)}>Quitar</button>
                    )}
                  </div>
                </div>
              );
            })

            )}
          </div>

          <div style={{display:'flex', justifyContent:'space-between', marginBottom:8}}>
            <strong>Total unidades</strong>
            <strong>{totalUnidades}</strong>
          </div>

          {isCotizador && !isAdmin && (
            <div style={{display:'flex', justifyContent:'space-between', marginBottom:12}}>
              <strong>Subtotal $</strong>
              <strong>{money(subTotalUI)}</strong>
            </div>
          )}

          {isAdmin && (
            <>
              <div style={{display:'flex', justifyContent:'space-between', marginBottom:12}}>
                <strong>Subtotal $</strong>
                <strong>{money(subTotalUI)}</strong>
              </div>

              <hr style={{ margin: '12px 0', borderColor: '#eee' }} />

              <h4 style={{ marginBottom: 8 }}>Descuento</h4>
              {!soloLectura && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <SelectField
                  value={descTipo}
                  onChange={setDescTipo}
                  options={[
                    { value: 'monto', label: 'Monto ($)' },
                    { value: 'porcentaje', label: '% Porcentaje' },
                  ]}
                  style={{ maxWidth: 170 }}
                />

                <input
                  className="cd-input"
                  type="number"
                  min="0"
                  step={descTipo === 'porcentaje' ? '0.01' : '0.01'}
                  value={descValor}
                  onChange={(e) => setDescValor(e.target.value)}
                  placeholder={descTipo === 'porcentaje' ? 'Ej. 10 = 10%' : 'Ej. 500 = $500'}
                  style={{ maxWidth: 160 }}
                />

                <button className="cd-btn" type="button" onClick={() => {
                  (async () => {
                    if (!reservaId) return aviso('No hay reservaId');
                    try {
                          const hayProductosConDescuento =
                          Object.values(discountItems).some(v => v === true);

                        if (!hayProductosConDescuento) {
                          aviso('Debes seleccionar al menos un producto para aplicar descuento.');
                          return;
                        }

                      const nuevoValor = Number(descValor) || 0;

                      // Desmarcar un producto que ya tenía el descuento
                      // aplicado requiere la contraseña de un admin.
                      let adminPassword;
                      if (seQuitaAlgunDescuento(discountItems)) {
                        adminPassword = await pedirPasswordAdmin('Vas a quitar el descuento de un producto. Ingresa la contraseña de un administrador para confirmar:');
                        if (adminPassword === null) return; // canceló
                        if (!adminPassword.trim()) {
                          aviso('Debes ingresar una contraseña.');
                          return;
                        }
                      }

                      const res = await fetch(`${API_BASE_URL}/reservas/${reservaId}/precios`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', ...authHeaders() },
                        body: JSON.stringify({
                        descuento: {
                          tipo: descTipo,
                          valor: nuevoValor
                        },
                        discountItems,
                        ...(adminPassword ? { adminPassword } : {})
                      })
                      });
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        throw new Error(err.msg || `HTTP ${res.status}`);
                      }
                      discountBaselineRef.current = discountItems;
                      aviso('Descuento guardado');
                    } catch (e) {
                      console.error(e); aviso(e.message || 'No se pudo guardar el descuento');
                    }
                  })();
                }}>
                  Guardar descuento
                </button>
              </div>
              )}

              <div style={{ display: 'grid', rowGap: 6, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Subtotal</span>
                  <strong>{money(subTotalUI)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#dc2626' }}>
                  <span>
                    {descTipo === 'porcentaje'
                    ? `Descuento (${Number(descValor) || 0}%) en productos seleccionados`
                    : 'Descuento en productos seleccionados'}

                  </span>
                  <strong>- {money(descuentoMonto)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16 }}>
                  <span>Total</span>
                 <strong>{money(totalConDescuento)}</strong>
                </div>
              </div>
            </>
          )}

          {!soloLectura && (
          <button
            className="save"
            onMouseEnter={(e) => {
  e.target.style.transform = 'translateY(-1px)'
  e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
}}

onMouseLeave={(e) => {
  e.target.style.transform = 'translateY(0)'
  e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
}}
            disabled={saving || Object.values(seleccion).length === 0}
            onClick={finalizarReserva}
          >
            {saving ? 'Guardando…' : 'Finalizar Reserva'}
          </button>
          )}



          <button
              className="pdf"
              type="button"
              onMouseEnter={(e) => {
  e.target.style.transform = 'translateY(-1px)'
  e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
}}

onMouseLeave={(e) => {
  e.target.style.transform = 'translateY(0)'
  e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
}}
              onClick={async () => {
                if (!reservaId) return aviso('No hay reservaId');
                const url = `${API_BASE_URL}/reservas/${reservaId}/pdf`;
                window.open(url, '_blank');

                // Refrescar historial de recibos
                try {
                  const rr = await fetch(`${API_BASE_URL}/reservas/${reservaId}/receipts`);
                  if (rr.ok) {
                    const list = await rr.json();
                    setReceipts(Array.isArray(list) ? list : (list.items || []));
                  }
                } catch (e) {
                  console.error('refresh receipts', e);
                }
              }}
            >
              Descargar PDF
            </button>

            {!soloLectura && (
            <button
            className="pdf pdf-saldo"
            style={{
              background: 'linear-gradient(135deg, #d4ff3f, #b7db2d)',
              color: '#1a1a1a',
              marginTop: 8,
              border: 'none',
              borderRadius: 10,
              padding: '10px 18px',
              fontWeight: '700',
              cursor: 'pointer',
              boxShadow: '0 4px 10px rgba(183, 219, 45, 0.35)',
              transition: 'all 0.2s ease'
            }}
            onMouseEnter={(e) => {
              e.target.style.transform = 'translateY(-1px)'
              e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
            }}

            onMouseLeave={(e) => {
              e.target.style.transform = 'translateY(0)'
              e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
            }}
            disabled={saving || Object.values(seleccion).length === 0}
            onClick={actualizarReserva}
          >
            {saving ? 'Guardando…' : 'Actualizar Saldo de la Reserva'}
          </button>
            )}

          {fechaReserva && (
            <div style={{ marginTop: 12, maxWidth: 360 }}>
              <MiniCalendarioDisponibilidad
                fecha={fechaReserva}
                onSeleccionarFecha={() => {}}
                excluirId={reservaId}
                porFecha={porFecha}
                precargarDesde={precargarDesde}
              />
            </div>
          )}

            {!soloLectura && (
            <button
              className="pdf"
              type="button"
              style={{ background: '#7c3aed', color: '#fff', marginTop: 8 }}
              onMouseEnter={(e) => {
                e.target.style.transform = 'translateY(-1px)'
                e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
              }}

              onMouseLeave={(e) => {
                e.target.style.transform = 'translateY(0)'
                e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
              }}
              onClick={() => {
                console.log('click invitaciones', reservaId);
                abrirModalInvitaciones(reservaId);
              }}
            >
              Invitaciones QR
            </button>
            )}

            {isStaff && !soloLectura && (
              <button
                className="pdf"
                type="button"
                style={{ background: '#8b5cf6', color: '#fff', marginTop: 8, marginLeft: 8 }}
                onClick={() => abrirModalEmpresaQR(reservaId)}
              >
                Acceso QR para empresa
              </button>
            )}

            {isStaff && (
              <button
                className="pdf"
                type="button"
                style={{ background: '#2b6777', color: '#fff', marginTop: 8, marginLeft: 8 }}
                onClick={() => abrirModalListaInvitaciones(reservaId)}
              >
                Ver invitaciones
              </button>
            )}

          {isStaff && (
            <div style={{ marginTop: 8, display: 'block', flexDirection: 'column', gap: 6, }}>
              {!soloLectura && (
              <button
                className="pdf"
                type="button"
                style={{ background: '#6d28d9', color: '#fff' }}
                onMouseEnter={(e) => {
  e.target.style.transform = 'translateY(-1px)'
  e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
}}

onMouseLeave={(e) => {
  e.target.style.transform = 'translateY(0)'
  e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
}}
                onClick={openReceiptModalPrefill}
                title="Generar recibo a partir de esta selección"
              >
                Generar recibo
              </button>
              )}

              <button
                className="pdf"
                type="button"
                style={{ background: '#0f766e', color: '#fff' }}
                onMouseEnter={(e) => {
  e.target.style.transform = 'translateY(-1px)'
  e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
}}

onMouseLeave={(e) => {
  e.target.style.transform = 'translateY(0)'
  e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
}}
                onClick={() => setShowHistoryModal(true)}
                title="Ver historial de pagos / recibos de esta reserva"
              >
                Ver historial de recibos
              </button>

              <button
                className="pdf"
                type="button"
                onMouseEnter={(e) => {
  e.target.style.transform = 'translateY(-1px)'
  e.target.style.boxShadow = '0 6px 14px rgba(183, 219, 45, 0.45)'
}}

onMouseLeave={(e) => {
  e.target.style.transform = 'translateY(0)'
  e.target.style.boxShadow = '0 4px 10px rgba(183, 219, 45, 0.35)'
}}
                onClick={cargarHistorial}
              >
                Ver historial de cambios
              </button>


              <button
  className="pdf"
  type="button"
  style={{
    background: '#9333ea',
    color: '#fff',
    marginTop: 8
  }}
  onMouseEnter={(e) => {
    e.target.style.transform = 'translateY(-1px)';
    e.target.style.boxShadow =
      '0 6px 14px rgba(147,51,234,.35)';
  }}
  onMouseLeave={(e) => {
    e.target.style.transform = 'translateY(0)';
    e.target.style.boxShadow =
      '0 4px 10px rgba(147,51,234,.25)';
  }}
  onClick={openEstadoCuentaPdf}
>
  Estado de cuenta
</button>
            </div>
          )}

        </div>
      </div>

      {/* MODAL SOLO ACCESORIOS */}
      {showAccModal && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
          }}
          onClick={() => setShowAccModal(false)}
        >
          <div
            style={{ background: '#fff', width: 'min(720px, 96%)', borderRadius: 12, padding: 16, maxHeight: '80vh', overflow: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Accesorios seleccionados</h3>
              <button className="del" onClick={() => setShowAccModal(false)}>Cerrar</button>
            </div>

            {accesoriosSeleccionados.length === 0 ? (
              <div className="empty">Sin accesorios seleccionados.</div>
            ) : (
              <div style={{ display:'grid', rowGap:10 }}>
                {accesoriosSeleccionados.map(acc => (
                  <div key={acc.accesorioId} className="sel-item">
                    <div style={{ display:'flex', gap:12, alignItems:'center' }}>
                      <img
                        src={resolveImg(acc.imagen)}
                        alt=""
                        style={{ width:44, height:44, objectFit:'cover', borderRadius:8 }}
                        onError={(e)=>{e.currentTarget.src=PLACEHOLDER;}}
                      />
                      <div>
                        <strong>{acc.nombre}</strong>
                        <div className="small">
                          <small>
                            {acc.cantidad} {acc.unidad} • {acc.categoria} • préstamo ($0)
                          </small>
                          {Number(acc.precioReposicion) > 0 && (
                            <div><small>Reposición: ${acc.precioReposicion.toFixed(2)}</small></div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:16 }}>
              <button className="cd-btn cd-btn-clear" onClick={()=>setShowAccModal(false)}>Cancelar</button>
              <button className="cd-btn" onClick={aplicarAccesorios}>Guardar en reserva</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Generar Recibo (solo staff) */}
      {showReceiptModal && isStaff && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100
          }}
          onClick={() => setShowReceiptModal(false)}
        >
          <div
            className="rc-modal"
            style={{ background:'#fff', width:'min(760px, 96%)', borderRadius:12, padding:16, maxHeight:'82vh', overflow:'auto' }}
            onClick={(e)=>e.stopPropagation()}
          >
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
              <h3 style={{ margin: 0 }}>Generar recibo</h3>
              <button className="del" onClick={() => setShowReceiptModal(false)}>Cerrar</button>
            </div>

            <div className="small rc-info" style={{ marginBottom: 12, color:'#555' }}>
              <div>Reserva: <strong>{reservaId || '—'}</strong></div>
              <div>Emisor: <strong>{me?.email || me?.name || 'sistema'}</strong></div>
              <div>Total actual (con descuento): <strong>${totalConDescuento.toFixed(2)}</strong></div>
            </div>

            <div className="rc-grid">
              <div>
                <label>Cliente</label>
                <input
                  className="cd-input"
                  value={receiptForm.customerName}
                  onChange={(e)=>setReceiptForm(s=>({...s, customerName:e.target.value}))}
                  placeholder="Nombre del cliente"
                />
              </div>
              <div>
                <label>Fecha (YYYY-MM-DD)</label>
                <input
                  className="cd-input"
                  value={receiptForm.issuedAt}
                  onChange={(e)=>setReceiptForm(s=>({...s, issuedAt:e.target.value}))}
                  placeholder={todayStr}
                />
              </div>
              <div>
                <label>Concepto</label>
                <input
                  className="cd-input"
                  value={receiptForm.concept}
                  onChange={(e)=>setReceiptForm(s=>({...s, concept:e.target.value}))}
                  placeholder={`Renta/servicio – Reserva ${reservaId || ''}`}
                />
              </div>
              <div>
                <label>Método de pago</label>
                <SelectField
                  value={receiptForm.paymentMethod}
                  onChange={(v) => setReceiptForm(s => ({ ...s, paymentMethod: v }))}
                  options={[
                    { value: 'EFECTIVO', label: 'EFECTIVO' },
                    { value: 'TARJETA', label: 'TARJETA' },
                    { value: 'TRANSFERENCIA', label: 'TRANSFERENCIA' },
                    { value: 'OTRO', label: 'OTRO' },
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <label>Moneda del pago</label>
                <SelectField
                  value={receiptForm.currency}
                  onChange={(v) => setReceiptForm(s => ({ ...s, currency: v }))}
                  options={[
                    { value: 'MXN', label: 'MXN — Pesos mexicanos' },
                    { value: 'USD', label: 'USD — Dólares' },
                  ]}
                  style={{ width: '100%' }}
                />
              </div>
              {receiptForm.currency === 'USD' && (
                <div>
                  <label>Tipo de cambio (MXN por 1 USD)</label>
                  <input
                    className="cd-input"
                    type="number"
                    step="0.01"
                    min="1"
                    value={receiptForm.exchangeRate}
                    onChange={(e)=> me?.role === 'admin' && setReceiptForm(s=>({...s, exchangeRate:e.target.value}))}
                    readOnly={me?.role !== 'admin'}
                    style={me?.role !== 'admin' ? { background: '#f3f4f6', cursor: 'not-allowed' } : {}}
                    placeholder="Ej. 18.50"
                    title={me?.role !== 'admin' ? 'Solo el administrador puede modificar el tipo de cambio' : ''}
                  />
                  {receiptForm.exchangeRate > 0 && paymentAmount > 0 && (
                    <small className="small" style={{color:'#6D28D9', fontWeight:600}}>
                      USD ${Number(paymentAmount).toFixed(2)} × ${Number(receiptForm.exchangeRate).toFixed(2)} = ${(paymentAmount * receiptForm.exchangeRate).toFixed(2)} MXN
                    </small>
                  )}
                </div>
              )}
              <div>
                <label>IVA / Tasa impuesto</label>
                <input
                  className="cd-input"
                  type="number"
                  step="0.01"
                  min="0"
                  max="1"
                  value={receiptForm.taxRate}
                  onChange={(e)=>setReceiptForm(s=>({...s, taxRate:Number(e.target.value || 0)}))}
                  placeholder="0.16"
                />
                <small className="small">Ejemplo: 0.16 = 16%</small>
              </div>

              <div>
                <label>Monto a cobrar ahora ({receiptForm.currency === 'USD' ? 'USD $' : 'MXN $'})</label>
                <input
                  className="cd-input"
                  type="number"
                  step="0.01"
                  min="0"
                  value={paymentAmount}
                  onChange={(e)=>setPaymentAmount(Math.max(0, Number(e.target.value || 0)))}
                  placeholder={receiptForm.currency === 'USD' && receiptForm.exchangeRate > 0
                    ? (saldoRestante / receiptForm.exchangeRate).toFixed(2)
                    : saldoRestante.toFixed(2)}
                />
                <small className="small">
                  Saldo restante: <strong>{money(saldoRestante)} MXN</strong>
                  {receiptForm.currency === 'USD' && receiptForm.exchangeRate > 0 && (
                    <> · USD máx: <strong>${(saldoRestante / receiptForm.exchangeRate).toFixed(2)}</strong></>
                  )}
                </small>
              </div>

              <div style={{ gridColumn:'1 / -1' }}>
                <label>Notas</label>
                <input
                  className="cd-input"
                  value={receiptForm.notes}
                  onChange={(e)=>setReceiptForm(s=>({...s, notes:e.target.value}))}
                  placeholder="Observaciones"
                />
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <h4 style={{ marginBottom: 8 }}>Artículos del recibo</h4>
              {Object.values(seleccion).length === 0 ? (
                <div className="empty">No hay artículos seleccionados.</div>
              ) : (
                <div className="rc-items" style={{ border:'1px solid #eee', borderRadius:8, padding:10 }}>
                  {Object.values(seleccion).map(({ item, qty }) => {
                    const p = priceFor(item.id);
                    return (
                      <div key={item.id} className="sel-item">
                        <div><strong>{item.nombre}</strong> <small>• {item.categoria}</small></div>
                        <div className="small">
                          {qty} {item.unidad || 'pza'} × ${p.toFixed(2)} = <strong>${(qty*p).toFixed(2)}</strong>
                        </div>
                      </div>
                    );
                  })}
                  <div style={{ display:'flex', justifyContent:'space-between', marginTop:8 }}>
                    <span>Subtotal estimado</span>
                    <strong>{money(subTotalUI)}</strong>
                  </div>
                  <div style={{ display:'flex', justifyContent:'space-between', color:'#dc2626' }}>
                    <span>Descuento aplicado</span>
                    <strong>- ${descuentoMonto.toFixed(2)}</strong>
                  </div>
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:16 }}>
                    <span>Total estimado</span>
                    <strong>${totalConDescuento.toFixed(2)}</strong>
                  </div>
                </div>
              )}
            </div>


            {/*<div style={{ marginTop: 16 }}>
  <h4 style={{ marginBottom: 8 }}>Historial de recibos</h4>
  {loadingReceipts ? (
    <div className="empty">Cargando historial…</div>
  ) : (receipts || []).length === 0 ? (
    <div className="empty">Aún no hay pagos registrados.</div>
  ) : (
    <div style={{ border:'1px solid #eee', borderRadius:8, overflow:'hidden' }}>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr 1fr', fontWeight:600, padding:'8px 10px', background:'#fafafa' }}>
        <div>Fecha</div><div>Método</div><div>Folio</div><div>Monto</div>
      </div>
      {(receipts || []).map((rc) => (
  <div
    key={rc._id}
    onDoubleClick={() => openReceiptPdfById(rc._id)}     // ⬅️ doble click abre PDF
    role="button"
    tabIndex={0}
    title="Doble click para abrir el PDF del recibo"
    onKeyDown={(e) => { if (e.key === 'Enter') openReceiptPdfById(rc._id); }} // accesible con Enter
    style={{
      display:'grid',
      gridTemplateColumns:'1fr 1fr 1fr 1fr',
      padding:'8px 10px',
      borderTop:'1px solid #eee',
      cursor:'pointer',                                   // feedback visual
      userSelect:'none'
    }}
  >
    <div>{rc.issuedAt ? new Date(rc.issuedAt).toLocaleString('es-MX') : '—'}</div>
    <div>{rc.paymentMethod || '—'}</div>
    <div>{rc.folio || rc._id?.slice(-6)?.toUpperCase() || '—'}</div>
    <div>${Number(rc.amount || 0).toFixed(2)}</div>
  </div>
))}

      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr 1fr', padding:'10px', background:'#fafafa', borderTop:'1px solid #eee' }}>
        <div style={{ gridColumn:'1 / 3' }}><strong>Totales</strong></div>
        <div><strong>Pagado:</strong></div>
        <div><strong>${totalPagado.toFixed(2)}</strong></div>
      </div>
    </div>
  )}
</div>*/}


            <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:16 }}>
              <button className="cd-btn cd-btn-clear" onClick={()=>setShowReceiptModal(false)}>Cancelar</button>
              <button className="cd-btn btn-pdf-rojo" onClick={submitReceipt}>Generar y abrir PDF</button>
            </div>
          </div>
        </div>
      )}

      {showHistorial && (() => {
        const lista = historial.filter((h) => filtroHist === 'todos' || grupoDe(h) === filtroHist);
        const porDia = [];
        lista.forEach((h) => {
          const dia = diaHist(h.fecha);
          const ultimo = porDia[porDia.length - 1];
          if (ultimo && ultimo.dia === dia) ultimo.items.push(h); else porDia.push({ dia, items: [h] });
        });
        return (
          <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowHistorial(false); }}>
            <div className="modal-content hc-modal" role="dialog" aria-label="Historial de cambios">
              <div className="hc-head">
                <span className="hc-head-ico"><LuHistory /></span>
                <div className="hc-head-txt">
                  <h2>Historial de cambios</h2>
                  <p>{historial.length} {historial.length === 1 ? 'movimiento' : 'movimientos'} en esta reserva · quién, cuándo y qué</p>
                </div>
                <button type="button" className="hc-x" onClick={() => setShowHistorial(false)} aria-label="Cerrar"><LuX /></button>
              </div>

              <div className="hc-filtros">
                {GRUPOS_HIST.map((g) => (
                  <button key={g.id} type="button" className={`hc-chip ${filtroHist === g.id ? 'on' : ''}`} onClick={() => setFiltroHist(g.id)}>{g.label}</button>
                ))}
              </div>

              <div className="hc-body">
                {lista.length === 0 && <p className="hc-vacio">{historial.length ? 'No hay cambios de este tipo.' : 'Todavía no hay cambios registrados.'}</p>}
                {porDia.map((g) => (
                  <section key={g.dia} className="hc-dia">
                    <h3>{g.dia}</h3>
                    {g.items.map((h) => {
                      const { Icono, tono } = visualHist(h);
                      const chips = chipsHist(h);
                      const quien = h.usuarioEmail || 'Sistema';
                      return (
                        <article key={h._id} className={`hc-item hc-${tono}`}>
                          <span className="hc-ico"><Icono /></span>
                          <div className="hc-cuerpo">
                            <div className="hc-titulo">{tituloHist(h)}</div>
                            {chips && (
                              <div className="hc-cambio">
                                <span className="hc-antes">{chips[0]}</span>
                                <span className="hc-flecha">→</span>
                                <span className="hc-despues">{chips[1]}</span>
                              </div>
                            )}
                            <div className="hc-meta">
                              <span className="hc-avatar">{quien.charAt(0).toUpperCase()}</span>
                              <span className="hc-quien">{quien}</span>
                              {h.usuarioRole && <span className="hc-rol">{h.usuarioRole}</span>}
                              <span className="hc-hora">{new Date(h.fecha).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </section>
                ))}
              </div>
            </div>
          </div>
        );
      })()}


      {/* MODAL: Historial de Recibos (solo staff) */}
      {showHistoryModal && isStaff && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1150
          }}
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            style={{
              background: '#fff',
              width: 'min(720px, 96%)',
              borderRadius: 12,
              padding: 16,
              maxHeight: '80vh',
              overflow: 'auto'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8
              }}
            >
              <h3 style={{ margin: 0 }}>Historial de recibos</h3>
              <button className="del" onClick={() => setShowHistoryModal(false)}>
                Cerrar
              </button>
            </div>

            <div className="small" style={{ marginBottom: 10, color: '#555' }}>
              <div>
                Reserva: <strong>{reservaId || '—'}</strong>
              </div>
              <div>
                Total con descuento: <strong>${totalConDescuento.toFixed(2)}</strong>
              </div>
              <div>
                Total pagado: <strong>${totalPagado.toFixed(2)}</strong>
              </div>
              <div>
                Saldo restante: <strong>{money(saldoRestante)}</strong>
              </div>
            </div>

            {loadingReceipts ? (
              <div className="empty">Cargando historial…</div>
            ) : (receipts || []).length === 0 ? (
              <div className="empty">Aún no hay pagos registrados.</div>
            ) : (
              <div style={{ border: '1px solid #eee', borderRadius: 8, overflow: 'hidden' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 1fr 1fr',
                    fontWeight: 600,
                    padding: '8px 10px',
                    background: '#fafafa'
                  }}
                >
                  <div>Fecha</div>
                  <div>Método</div>
                  <div>Folio</div>
                  <div>Monto</div>
                </div>

                {(receipts || []).map((rc) => (
        <div
          key={rc._id}
          onDoubleClick={() => openReceiptPdfById(rc._id)}
          role="button"
          tabIndex={0}
          title="Doble click para abrir el PDF del recibo"
          onKeyDown={(e) => {
            if (e.key === 'Enter') openReceiptPdfById(rc._id);
          }}
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr 1fr',
            padding: '8px 10px',
            borderTop: '1px solid #eee',
            cursor: 'pointer',
            userSelect: 'none'
          }}
        >
          <div>{rc.issuedAt ? new Date(rc.issuedAt).toLocaleString('es-MX') : '—'}</div>
          <div>{rc.paymentMethod || '—'}</div>
          <div>{rc.folio || rc._id?.slice(-6)?.toUpperCase() || '—'}</div>

          {/* Columna monto + botón eliminar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span>{money(rc.amount)}</span>
            {!soloLectura && (
              <button
                type="button"
                className="del"
                style={{ fontSize: 11, padding: '2px 8px' }}
                onClick={(e) => {
                  e.stopPropagation();           // para que no dispare el doble click de abrir PDF
                  deleteReceiptById(rc._id);
                }}
              >
                Eliminar
              </button>
            )}
          </div>
        </div>
      ))}


                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 1fr 1fr',
                    padding: '10px',
                    background: '#fafafa',
                    borderTop: '1px solid #eee'
                  }}
                >
                  <div style={{ gridColumn: '1 / 3' }}>
                    <strong>Totales</strong>
                  </div>
                  <div>
                    <strong>Pagado:</strong>
                  </div>
                  <div>
                    <strong>{money(totalPagado)}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Invitaciones QR */}
      <ModalAccesoInvitaciones
        open={showModalInvitaciones}
        onClose={() => setShowModalInvitaciones(false)}
        reservaId={reservaSeleccionadaId}
      />

      {/* MODAL: Acceso QR delegado a empresa partner */}
      <ModalAccesoEmpresaQR
        open={showModalEmpresaQR}
        onClose={() => setShowModalEmpresaQR(false)}
        reservaId={reservaEmpresaQRId}
      />

      {/* MODAL: Lista de admin de todas las invitaciones (cliente + empresas partner) */}
      <ModalListaInvitaciones
        open={showModalListaInvitaciones}
        onClose={() => setShowModalListaInvitaciones(false)}
        reservaId={reservaListaInvitacionesId}
      />

    </div>
  );
};

export default DashboardCliente;

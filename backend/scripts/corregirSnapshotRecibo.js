// Corrige la "foto" (snapshot) de UN recibo para que coincida con el estado
// actual de su reserva: productos, subtotal, descuento, total y saldo.
// El saldo se calcula con lo pagado hasta ese recibo (en orden de fecha).
//
// Uso (desde la carpeta backend):
//   node scripts/corregirSnapshotRecibo.js R-XXXXXX            -> solo muestra, NO guarda
//   node scripts/corregirSnapshotRecibo.js R-XXXXXX --aplicar  -> guarda (con respaldo)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Receipt = require('../models/Receipt');
const Reserva = require('../models/Reservas');

const folio = process.argv[2];
const aplicar = process.argv.includes('--aplicar');
const money = (n) => Number(n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

async function main() {
  if (!folio || folio.startsWith('--')) {
    console.log('Uso: node scripts/corregirSnapshotRecibo.js R-XXXXXX [--aplicar]');
    return 1;
  }

  await mongoose.connect(process.env.MONGO_URI);

  const rc = await Receipt.findOne({ folio }).lean();
  if (!rc) { console.log(`No existe un recibo con folio ${folio}`); return 1; }

  const reserva = await Reserva.findById(rc.orderId).lean();
  if (!reserva) { console.log('El recibo apunta a una reserva que no existe'); return 1; }

  const productos = (reserva.utensilios || [])
    .filter((p) => Number(p.cantidad || 0) > 0)
    .map((p) => ({
      nombre: p.nombre,
      cantidad: p.cantidad || 1,
      precio: p.precio || 0,
      aplicarDescuento: !!p.aplicarDescuento,
    }));

  const calculado = productos.reduce((a, p) => a + p.precio * p.cantidad, 0);
  const subtotal = Number(reserva.precios?.subtotal || reserva.subTotal || calculado || 0);
  const descuento = Number(reserva.descuentoCalculado || 0);
  const total = Math.max(0, subtotal - descuento);

  const todos = await Receipt.find({ orderId: rc.orderId }).sort({ issuedAt: 1, createdAt: 1 }).lean();
  const idx = todos.findIndex((r) => String(r._id) === String(rc._id));
  const pagadoHasta = todos.slice(0, idx + 1).reduce((a, r) => a + Number(r.amount || 0), 0);
  const saldo = Math.max(0, total - pagadoHasta);

  const antes = rc.snapshot || {};
  const nuevo = { ...antes, productos, subtotal, descuento, total, saldo };

  console.log(`\nRecibo ${folio}  (${reserva.cliente}, ${reserva.tipoReserva})`);
  console.log(`Pagado hasta este recibo: ${money(pagadoHasta)}  (recibos de la reserva: ${todos.map((r) => r.folio).join(', ')})`);
  console.log('\n            ANTES                 DESPUES');
  console.log(`productos   ${String((antes.productos || []).length).padEnd(21)} ${productos.length}`);
  console.log(`subtotal    ${money(antes.subtotal).padEnd(21)} ${money(subtotal)}`);
  console.log(`descuento   ${money(antes.descuento).padEnd(21)} ${money(descuento)}`);
  console.log(`total       ${money(antes.total).padEnd(21)} ${money(total)}`);
  console.log(`saldo       ${money(antes.saldo).padEnd(21)} ${money(saldo)}`);
  console.log('\nProductos que quedarían:');
  productos.forEach((p) => console.log(`  - ${p.nombre} x${p.cantidad}  ${money(p.precio)}`));

  if (!aplicar) {
    console.log('\nSOLO SIMULACION: no se guardó nada. Para guardar agrega --aplicar');
    return 0;
  }

  const respaldo = path.join(__dirname, `respaldo_${folio}_${Date.now()}.json`);
  fs.writeFileSync(respaldo, JSON.stringify(rc, null, 2));
  console.log(`\nRespaldo del recibo original: ${respaldo}`);

  await Receipt.updateOne({ _id: rc._id }, { $set: { snapshot: nuevo } });
  const check = await Receipt.findById(rc._id).lean();
  console.log(`GUARDADO. Ahora: ${check.snapshot.productos.length} productos, total ${money(check.snapshot.total)}, saldo ${money(check.snapshot.saldo)}`);
  return 0;
}

main()
  .then((code) => mongoose.disconnect().finally(() => process.exit(code)))
  .catch((e) => { console.error('ERROR:', e.message); process.exit(1); });

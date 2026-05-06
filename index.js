const mqtt = require("mqtt");
const { Pool } = require("pg");

const client = mqtt.connect("mqtt://broker.hivemq.com");

const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "sap_prototipo",
  password: "10Co#5Zcn",
  port: 5432,
});

let pesoKG = 0;
let pesoG = 0;
let barcodeActual = "0";

// 🔥 CONTEXTO
let loteActual = null;
let componentesActuales = [];
let ultimoEscaneo = null;

// ==========================
// 🔹 CONEXIÓN
// ==========================
client.on("connect", () => {
  console.log("✅ Conectado a MQTT");

  client.subscribe("dariza/peso/esp32");
  client.subscribe("dariza/barcode/esp32");
  client.subscribe("dariza/lote/request");

  // 🔥 NUEVO
  client.subscribe("dariza/validacion/request");
});

// ==========================
// 🔹 MENSAJES
// ==========================
client.on("message", async (topic, message) => {

  // ============================================
  // 📦 REQUEST WEB → DB
  // ============================================
  if (topic === "dariza/lote/request") {
    try {
      const data = JSON.parse(message.toString());

      loteActual = data.lote.trim().toUpperCase();

      console.log("📩 REQUEST WEB:");
      console.log("📦 Lote:", loteActual);
      console.log("----------------------");

      const loteData = await pool.query(
        "SELECT * FROM lotes WHERE lote = $1",
        [loteActual]
      );

      if (loteData.rows.length === 0) {

        console.log("❌ LOTE NO EXISTE");

        componentesActuales = [];
        ultimoEscaneo = null;

        client.publish("dariza/lote/response", JSON.stringify({
          status: "error",
          mensaje: "Lote no existe",
          lote: null,
          componentes: []
        }));

        return;
      }

      const componentes = await pool.query(
        "SELECT * FROM componentes WHERE lote = $1",
        [loteActual]
      );

      componentesActuales = componentes.rows;

      const payload = {
        status: "ok",
        lote: loteData.rows[0],
        componentes: componentesActuales
      };

      client.publish("dariza/lote/response", JSON.stringify(payload));

      console.log("📤 RESPUESTA ENVIADA A WEB");
      console.log("----------------------");

    } catch (err) {
      console.log("❌ Error en request DB:", err);

      client.publish("dariza/lote/response", JSON.stringify({
        status: "error",
        mensaje: "Error servidor",
        lote: null,
        componentes: []
      }));
    }
  }

  // ============================================
  // 📦 BARCODE → VALIDAR
  // ============================================
  if (topic === "dariza/barcode/esp32") {
    try {
      const data = JSON.parse(message.toString());
      barcodeActual = data.barcode;

      if (!barcodeActual || barcodeActual === "0") return;

      console.log("📦 Barcode leído:", barcodeActual);

      const encontrado = componentesActuales.find(
        c => c.kardex === barcodeActual
      );

      let payload;

      if (encontrado) {
        console.log("✅ ARTÍCULO CORRECTO");

        ultimoEscaneo = encontrado;

        payload = {
          status: "ok",
          kardex: barcodeActual,
          unidad: encontrado.unidad,
          requerido: parseFloat(encontrado.cantidad_requerida),
          validado: encontrado.validado
        };

      } else {
        console.log("❌ ARTÍCULO NO ENCONTRADO");

        ultimoEscaneo = null;

        payload = {
          status: "error",
          kardex: barcodeActual
        };
      }

      client.publish("dariza/barcode/response", JSON.stringify(payload));

    } catch (err) {
      console.log("❌ Error leyendo barcode");
    }
  }

  // ============================================
  // 🔥 GUARDAR VALIDACIÓN + FECHA
  // ============================================
  if (topic === "dariza/validacion/request") {
    try {
      const data = JSON.parse(message.toString());

      const lote = data.lote;
      const kardex = data.kardex;

      // 🔥 NUEVO: fecha desde la web
      const fecha_validacion = data.fecha_validacion;

      console.log("💾 Guardando validación:", lote, kardex, fecha_validacion);

      await pool.query(
        `UPDATE componentes 
         SET validado = 1,
             fecha_validacion = $3
         WHERE lote = $1 AND kardex = $2`,
        [lote, kardex, fecha_validacion]
      );

      console.log("✅ VALIDACIÓN GUARDADA");

    } catch (err) {
      console.log("❌ Error guardando validación:", err);
    }
  }

  // ============================================
  // ⚖️ PESO
  // ============================================
  if (topic === "dariza/peso/esp32") {
    try {
      const data = JSON.parse(message.toString());

      pesoKG = data.kg;
      pesoG = data.g;

      client.publish(
        "dariza/peso/web",
        JSON.stringify({
          kg: pesoKG,
          g: pesoG
        })
      );

    } catch (err) {
      console.log("❌ Error leyendo peso");
    }
  }

  // ============================================
  // 🔥 LOG
  // ============================================
  console.log("⚖️ KG:", pesoKG);
  console.log("⚖️ G :", pesoG);
  console.log("📦 Barcode:", barcodeActual);
  console.log("----------------------");
});
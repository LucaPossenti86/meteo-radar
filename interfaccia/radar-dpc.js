// Meteo-Radar · lettura del radar della Protezione Civile (prodotto SRI, pioggia al suolo in mm/h).
// Il file è un GeoTIFF 1200×1400 (1 km per pixel, numeri decimali, compressione LZW) in proiezione
// Trasversa di Mercatore centrata a 12,5° E e 42° N (WGS84). Il browser lo riceve dal "ponte" Cloudflare
// (vedi ponte-radar/), che lo scarica dal servizio della Protezione Civile e aggiunge il permesso CORS.
// Qui lo si decodifica, lo si riproietta sulla mappa (Web Mercator) e lo si colora con la scala dell'app.
(function () {
'use strict';

// ------------------------------------------------ TIFF: lettura dell'intestazione e decompressione LZW
function leggiTiff(buf) {
  const dv = new DataView(buf), le = dv.getUint16(0) === 0x4949;
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const ifd = u32(4), n = u16(ifd), tag = {};
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12, id = u16(e), tipo = u16(e + 2), quanti = u32(e + 4);
    const dim = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 }[tipo] || 1;
    const dove = dim * quanti <= 4 ? e + 8 : u32(e + 8);
    const val = [];
    for (let k = 0; k < Math.min(quanti, 4096); k++) {
      const o = dove + k * dim;
      val.push(tipo === 3 ? u16(o) : tipo === 4 ? u32(o) : tipo === 12 ? dv.getFloat64(o, le) : tipo === 11 ? dv.getFloat32(o, le) : dv.getUint8(o));
    }
    tag[id] = val;
  }
  const L = tag[256][0], H = tag[257][0], comp = (tag[259] || [1])[0];
  if ((tag[258] || [32])[0] !== 32 || (tag[339] || [3])[0] !== 3) throw new Error('Formato del radar inatteso');
  const off = tag[273], cnt = tag[279], righePerStrip = (tag[278] || [H])[0];
  const out = new Uint8Array(L * H * 4);
  let pos = 0;
  for (let s = 0; s < off.length; s++) {
    const pezzo = new Uint8Array(buf, off[s], cnt[s]);
    const lung = Math.min(righePerStrip, H - s * righePerStrip) * L * 4;
    const dati = comp === 5 ? lzw(pezzo, lung) : comp === 1 ? pezzo : null;
    if (!dati) throw new Error('Compressione del radar non gestita (' + comp + ')');
    out.set(dati.subarray(0, lung), pos); pos += lung;
  }
  // i byte sono già nell'ordine della macchina se il file è "little endian" (II), come quelli della Protezione Civile
  let valori;
  if (le) valori = new Float32Array(out.buffer);
  else { const d2 = new DataView(out.buffer); valori = new Float32Array(L * H); for (let i = 0; i < L * H; i++) valori[i] = d2.getFloat32(i * 4, false); }
  const scala = tag[33550], punto = tag[33922];
  return { L, H, valori, x0: punto[3], y0: punto[4], dx: scala[0], dy: scala[1] };
}
function lzw(src, lung) {
  const out = new Uint8Array(lung);
  const pre = new Int16Array(4096), suf = new Uint8Array(4096), len = new Uint16Array(4096), primo = new Uint8Array(4096);
  for (let i = 0; i < 256; i++) { pre[i] = -1; suf[i] = i; len[i] = 1; primo[i] = i; }
  const bitTot = src.length * 8;
  let bit = 0, larg = 9, prossimo = 258, vecchio = -1, op = 0;
  const scrivi = c => { const l = len[c]; if (op + l > lung) { op = lung; return; } let p = c; for (let k = l - 1; k >= 0; k--) { out[op + k] = suf[p]; p = pre[p]; } op += l; };
  while (op < lung) {
    if (bit + larg > bitTot) break;
    let c = 0;
    for (let k = 0; k < larg; k++) { const b = bit + k; c = (c << 1) | ((src[b >> 3] >> (7 - (b & 7))) & 1); }
    bit += larg;
    if (c === 257) break;
    if (c === 256) { larg = 9; prossimo = 258; vecchio = -1; continue; }
    if (vecchio === -1) { scrivi(c); vecchio = c; continue; }
    if (c < prossimo) {
      scrivi(c);
      if (prossimo < 4096) { pre[prossimo] = vecchio; suf[prossimo] = primo[c]; len[prossimo] = len[vecchio] + 1; primo[prossimo] = primo[vecchio]; prossimo++; }
    } else {
      if (prossimo < 4096) { pre[prossimo] = vecchio; suf[prossimo] = primo[vecchio]; len[prossimo] = len[vecchio] + 1; primo[prossimo] = primo[vecchio]; prossimo++; }
      scrivi(c);
    }
    vecchio = c;
    if (prossimo + 1 >= (1 << larg) && larg < 12) larg++;
  }
  return out;
}

// ------------------------------------------------ proiezione: lat/lon (WGS84) -> Trasversa di Mercatore del radar
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), EP2 = E2 / (1 - E2);
const LON0 = 12.5 * Math.PI / 180, LAT0 = 42 * Math.PI / 180;
function arco(f) {
  const e4 = E2 * E2, e6 = e4 * E2;
  return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * f - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * f)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * f) - (35 * e6 / 3072) * Math.sin(6 * f));
}
const M0 = arco(LAT0);
function versoRadar(la, lo) {
  const f = la * Math.PI / 180, l = lo * Math.PI / 180;
  const s = Math.sin(f), c = Math.cos(f), t = Math.tan(f);
  const N = A / Math.sqrt(1 - E2 * s * s), T = t * t, C = EP2 * c * c, a = (l - LON0) * c;
  const x = N * (a + (1 - T + C) * a ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * a ** 5 / 120);
  const y = arco(f) - M0 + N * t * (a * a / 2 + (5 - T + 9 * C + 4 * C * C) * a ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * a ** 6 / 720);
  return [x, y];
}

// ------------------------------------------------ immagine colorata in Web Mercator
// AREA: rettangolo (lat/lon) che contiene tutto il radar; LARG: pixel dell'immagine in larghezza
const AREA = { s: 35.0, n: 48.0, o: 5.0, e: 20.0 }, LARG = 1100;
const merc = la => Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360));
const alt = Math.round(LARG * (merc(AREA.n) - merc(AREA.s)) / ((AREA.e - AREA.o) * Math.PI / 180));
let indice = null;
function preparaIndice(g) {
  const ys = merc(AREA.s), yn = merc(AREA.n);
  indice = new Int32Array(LARG * alt);
  for (let r = 0; r < alt; r++) {
    const ym = yn - (r + 0.5) / alt * (yn - ys), la = (2 * Math.atan(Math.exp(ym)) - Math.PI / 2) * 180 / Math.PI;
    for (let c = 0; c < LARG; c++) {
      const lo = AREA.o + (c + 0.5) / LARG * (AREA.e - AREA.o);
      const [x, y] = versoRadar(la, lo);
      const col = Math.floor((x - g.x0) / g.dx), riga = Math.floor((g.y0 - y) / g.dy);
      indice[r * LARG + c] = col >= 0 && col < g.L && riga >= 0 && riga < g.H ? riga * g.L + col : -1;
    }
  }
}
// scala: [[soglia mm/h, [r, g, b, a 0-255]], ...] dalla più bassa alla più alta
// sotto (facoltativo): immagine della pioggia stimata dal satellite, grande LARG x alt sulla stessa AREA;
// resta visibile solo dove il radar non arriva (fuori portata o valore -9999 = "nessun dato")
function disegna(buf, scala, sotto) {
  const g = leggiTiff(buf);
  if (!indice) preparaIndice(g);
  const tela = document.createElement('canvas'); tela.width = LARG; tela.height = alt;
  const ctx = tela.getContext('2d');
  if (sotto) ctx.drawImage(sotto, 0, 0, LARG, alt);
  const img = sotto ? ctx.getImageData(0, 0, LARG, alt) : ctx.createImageData(LARG, alt), d = img.data, v = g.valori;
  let pioggia = 0;
  for (let i = 0; i < indice.length; i++) {
    const k = indice[i]; if (k < 0) continue;
    const x = v[k]; if (!(x >= 0)) continue; // il radar non vede questo punto: resta il satellite
    if (sotto) d[i * 4 + 3] = 0;           // il radar lo vede: il satellite qui si toglie
    if (!(x >= scala[0][0])) continue;
    let col = scala[0][1];
    for (let j = 1; j < scala.length && x >= scala[j][0]; j++) col = scala[j][1];
    const o = i * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = col[3]; pioggia++;
  }
  ctx.putImageData(img, 0, 0);
  return { tela, limiti: [[AREA.s, AREA.o], [AREA.n, AREA.e]], pioggia };
}

window.MRradarDPC = { leggiTiff, disegna, versoRadar, AREA, LARG, ALT: alt };
})();

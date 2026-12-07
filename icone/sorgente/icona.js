// icona: il monte del logo (stesso disegno della barra laterale) su petrolio, con due archi da radar
const fondo='#1d5d78', carta='#f8f8f4', tinta='#9cc3d3';
function svg(S, {tondo=true, scala=1, favicon=false}={}){
  // contenuto progettato su 100x100, centrato; scala<1 per la zona sicura delle icone "maskable"
  const t=`translate(${50-50*scala} ${50-50*scala}) scale(${scala})`;
  const sw = favicon ? 9 : 6.5;
  const archi = favicon ? '' : `<path d="M60 27A12 12 0 0 1 72 39" fill="none" stroke="${tinta}" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M60 17A22 22 0 0 1 82 39" fill="none" stroke="${tinta}" stroke-width="4.5" stroke-linecap="round" opacity=".75"/>`;
  const monte = favicon
    ? `<path d="M8 84 37 32l13 19 13-22 29 55z" fill="none" stroke="${carta}" stroke-width="${sw}" stroke-linejoin="round"/>`
    : `<path d="M14 82 38 42l11 16 11-19 25 43z" fill="none" stroke="${carta}" stroke-width="${sw}" stroke-linejoin="round"/>
       <path d="M31 70h35" stroke="${carta}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="7 5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${tondo?22:0}" fill="${fondo}"/>
  <g transform="${t}">${archi}${monte}</g></svg>`;
}
module.exports=svg;

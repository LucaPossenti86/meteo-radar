"""Meteo Radar: pagella della pioggia (9/12/2026). Gira ogni mattina su GitHub dopo la raccolta delle stazioni
(.github/workflows/raccolta.yml); si può far girare anche sul PC:
    python -I .github/raccolta/verifica_pioggia.py

Cosa fa:
  1. prende una sessantina di pluviometri di Arpa Piemonte sparsi tra pianura e montagne (uno per riquadro di circa 25 km);
  2. legge la pioggia caduta ogni giorno (Arpa Piemonte, dati giornalieri, CC BY 4.0), negli ultimi 60 giorni;
  3. legge cosa avevano previsto il giorno prima i 19 modelli della scheda (Open-Meteo, previsioni passate, CC BY 4.0);
  4. confronta i metodi per dire "domani piove (almeno 1 mm)":
       vecchio   media delle quantità delle famiglie (il metodo fino all'8/12/2026)
       famiglie  quota di famiglie che danno almeno 1 mm (tutti i modelli uguali dentro la famiglia)
       maglia    come "famiglie", ma dentro la famiglia i modelli a maglie fitte contano di più
       pesata    come "maglia", con le famiglie pesate secondo quanto hanno sbagliato nei giorni PRIMA (voto onesto)
  5. sceglie da solo le regole migliori e le scrive in dati/verifica/pioggia.json; la pagina le legge all'avvio
     (MR.previsione.impostaRegole). Una regola cambia solo se nei conti sbaglia meno di quella di partenza.
  6. scenari (ensemble): ogni giorno salva la probabilità prevista per domani da ECMWF, ICON, GFS, ICON-D2 e ICON svizzero
     (dati/verifica/scenari.json); quando arriva la pioggia misurata la confronta. L'archivio delle previsioni passate
     non conserva gli scenari, quindi questa parte del voto si riempie un giorno alla volta.

Punteggio usato: "errore di Brier" = media di (probabilità prevista − 1 se è piovuto, 0 se no)². 0 è perfetto; dire sempre
50% fa 0,25. Per le soglie del simbolo: indice di Heidke (0 = come tirare a caso, 1 = perfetto).
Scrive solo nella cartella dati/verifica/.
"""
import json
import math
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

sys.dont_write_bytecode = True
RADICE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
USCITA = os.path.join(RADICE, 'dati', 'verifica')
ROMA = ZoneInfo('Europe/Rome')
AGENTE = 'meteo-radar-verifica/1.0'
PAUSA = 1.5
GIORNI = 60          # finestra della pagella
RITARDO = 3          # Arpa pubblica i dati giornalieri con 2-3 giorni di ritardo
SOGLIA = 1.0         # mm nel giorno: "è piovuto"
MIN_GIORNI_PESI = 20 # giorni prima di un giorno per poterne imparare i pesi

URL_ANAG = 'https://utility.arpa.piemonte.it/api_realtime/pie_anag?page_size=1000'
URL_GIORNO = 'https://utility.arpa.piemonte.it/meteoidro/dati_giornalieri_meteo/?format=json&data_min={g}&data_max={g}&page_size=1000'
URL_PASSATE = 'https://previous-runs-api.open-meteo.com/v1/forecast'
URL_ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble'

# Stessi modelli e famiglie della scheda (motore/scheda.js, MODELLI_TUTTI) e stesse maglie (motore/previsione.js, KM).
MODELLI = [
    ('icon_global', 'ICON', 13), ('icon_eu', 'ICON', 7), ('icon_d2', 'ICON', 2), ('italia_meteo_arpae_icon_2i', 'ICON', 2.2),
    ('meteoswiss_icon_ch1', 'ICON', 1), ('meteoswiss_icon_ch2', 'ICON', 2),
    ('ecmwf_ifs', 'ECMWF', 9), ('ecmwf_ifs025', 'ECMWF', 25), ('ecmwf_aifs025_single', 'ECMWF', 25),
    ('meteofrance_arpege_europe', 'Météo-France', 11), ('meteofrance_arome_france', 'Météo-France', 2.5), ('meteofrance_arome_france_hd', 'Météo-France', 1.5),
    ('knmi_harmonie_arome_europe', 'HARMONIE', 5.5), ('dmi_harmonie_arome_europe', 'HARMONIE', 2),
    ('gfs_global', 'GFS', 13), ('ukmo_global_deterministic_10km', 'UKMO', 10), ('gem_global', 'GEM', 15), ('jma_gsm', 'JMA', 55), ('cma_grapes_global', 'CMA', 15),
]
ENSEMBLE = ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless', 'icon_d2', 'meteoswiss_icon_ch2']
SOGLIE_SIMBOLO = [30, 40, 50, 60]
PARTENZA = {'pesoRisoluzione': True, 'pesiFamiglie': None, 'sogliaSimbolo': 40}


def scarica(url, prove=4):
    for k in range(prove):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': AGENTE})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:
            if 'CERTIFICATE' in str(e):
                # sul PC dietro un proxy aziendale Python non riconosce il certificato: si passa da curl
                return subprocess.run(['curl', '-sf', '-A', AGENTE, url], capture_output=True, check=True, timeout=180).stdout
            if k == prove - 1:
                raise
            print('  errore', type(e).__name__, e, '- riprovo', flush=True)
            time.sleep(10 * (k + 1))


def leggi(nome, vuoto):
    try:
        with open(os.path.join(USCITA, nome), encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return vuoto


def scrivi(nome, dati):
    os.makedirs(USCITA, exist_ok=True)
    with open(os.path.join(USCITA, nome), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(dati, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)


def punto(x):
    """'PIE-001003-900' dall'indirizzo .../punti_misura_meteo/PIE-001003-900/?format=json"""
    m = re.search(r'/punti_misura_meteo/([^/]+)/', x.get('fk_id_punto_misura_meteo') or '')
    return m.group(1) if m else None


# ------------------------------------------------------------------ stazioni e pioggia misurata
def stazioni():
    """Una sessantina di pluviometri, uno per riquadro di 0,25° (circa 25 km). L'elenco si tiene fisso nel file,
    così la pagella confronta sempre gli stessi posti; si rifà solo se il file non c'è."""
    salvate = leggi('stazioni.json', None)
    if salvate:
        return salvate
    anag = json.loads(scarica(URL_ANAG))
    prova = (date.today() - timedelta(days=RITARDO + 1)).isoformat()
    con_pioggia = set()
    for x in json.loads(scarica(URL_GIORNO.format(g=prova))).get('results') or []:
        if x.get('ptot') is not None:
            con_pioggia.add(punto(x))
    riquadri = {}
    for s in anag:
        k = 'PIE-%s-%s' % (s['codice_istat_comune'], s['progr_punto_com'])
        if k not in con_pioggia or not s.get('lat') or not s.get('lng'):
            continue
        r = (math.floor(s['lat'] * 4), math.floor(s['lng'] * 4))
        if r not in riquadri:
            riquadri[r] = {'k': k, 'n': s['name'].title(), 'la': round(s['lat'], 4), 'lo': round(s['lng'], 4), 'q': s.get('quote')}
    elenco = sorted(riquadri.values(), key=lambda x: x['k'])
    scrivi('stazioni.json', elenco)
    return elenco


def pioggia_misurata(staz, giorni):
    """{giorno: {chiave stazione: mm}}; i giorni già letti restano nel file osservate.json."""
    oss = leggi('osservate.json', {})
    chiavi = {s['k'] for s in staz}
    for g in giorni:
        if g in oss:
            continue
        print('  pioggia misurata', g, flush=True)
        valori = {}
        for x in json.loads(scarica(URL_GIORNO.format(g=g))).get('results') or []:
            k = punto(x)
            if k in chiavi and x.get('data') == g and x.get('ptot') is not None:
                valori[k] = x['ptot'] + 0.0
        if valori:
            oss[g] = valori
        time.sleep(PAUSA)
    tieni = set(giorni) | {g for g in oss if g >= giorni[0]}
    oss = {g: v for g, v in oss.items() if g in tieni}
    scrivi('osservate.json', oss)
    return oss


# ------------------------------------------------------------------ pioggia prevista il giorno prima
def pioggia_prevista(staz, da, a):
    """{chiave stazione: {giorno: {modello: mm nel giorno}}} dalle previsioni fatte circa 24 ore prima."""
    out = {}
    for i in range(0, len(staz), 10):
        blocco = staz[i:i + 10]
        q = {'latitude': ','.join(str(s['la']) for s in blocco), 'longitude': ','.join(str(s['lo']) for s in blocco),
             'hourly': 'precipitation_previous_day1', 'models': ','.join(m[0] for m in MODELLI),
             'start_date': da, 'end_date': a, 'timezone': 'Europe/Rome'}
        print('  previsioni passate', i, flush=True)
        j = json.loads(scarica(URL_PASSATE + '?' + urllib.parse.urlencode(q)))
        for s, r in zip(blocco, j if isinstance(j, list) else [j]):
            h = r['hourly']
            per = out.setdefault(s['k'], {})
            for m, _, _ in MODELLI:
                col = h.get('precipitation_previous_day1_' + m)
                if not col:
                    continue
                somme = {}
                for t, v in zip(h['time'], col):
                    g = t[:10]
                    if v is None:
                        somme.setdefault(g, [0.0, 0])
                        continue
                    x = somme.setdefault(g, [0.0, 0]); x[0] += v; x[1] += 1
                for g, (mm, n) in somme.items():
                    if n >= 22:  # giorno quasi completo
                        per.setdefault(g, {})[m] = mm
        time.sleep(PAUSA)
    return out


# ------------------------------------------------------------------ metodi
def famiglie_del_giorno(prev, maglia):
    """{famiglia: mm} dentro la famiglia media pesata con 1/√km (maglia) o semplice"""
    acc = {}
    for m, fam, km in MODELLI:
        if m in prev:
            w = 1 / math.sqrt(km) if maglia else 1.0
            x = acc.setdefault(fam, [0.0, 0.0]); x[0] += prev[m] * w; x[1] += w
    return {f: s / w for f, (s, w) in acc.items() if w}


def quota(fam, pesi):
    w = sum(pesi.get(f, 1.0) for f in fam)
    wb = sum(pesi.get(f, 1.0) for f, v in fam.items() if v >= SOGLIA)
    return wb / w if w else None


def brier(casi):
    return sum((p - o) ** 2 for p, o in casi) / len(casi) if casi else None


def tabella(casi, soglia):
    """hits, falsi allarmi, mancati, giusti negativi -> indici"""
    a = sum(1 for p, o in casi if p >= soglia and o)
    b = sum(1 for p, o in casi if p >= soglia and not o)
    c = sum(1 for p, o in casi if p < soglia and o)
    d = sum(1 for p, o in casi if p < soglia and not o)
    n = a + b + c + d
    att = ((a + b) * (a + c) + (c + d) * (b + d)) / n if n else 0
    hss = (a + d - att) / (n - att) if n and n != att else None
    return {'presi': a, 'falsi': b, 'mancati': c, 'giusti_no': d,
            'presi_pct': round(100 * a / (a + c)) if a + c else None,
            'falsi_pct': round(100 * b / (a + b)) if a + b else None,
            'giusti_pct': round(100 * (a + d) / n) if n else None,
            'heidke': round(hss, 3) if hss is not None else None}


def pesi_da(casi_fam):
    """pesi delle famiglie da [(famiglia, previsto sì/no, piovuto sì/no)]: 1/errore, media 1, tra 0,3 e 2"""
    err = {}
    for f, p, o in casi_fam:
        x = err.setdefault(f, [0, 0]); x[0] += (p != o); x[1] += 1
    tassi = {f: max(e / n, 0.02) for f, (e, n) in err.items() if n >= 10}
    if not tassi:
        return {}
    grezzi = {f: 1 / t for f, t in tassi.items()}
    m = sum(grezzi.values()) / len(grezzi)
    return {f: round(min(2.0, max(0.3, v / m)), 2) for f, v in grezzi.items()}


def valuta(staz, oss, prev, giorni):
    righe = []  # (giorno, stazione, piovuto, {famiglia: mm} semplice, {famiglia: mm} maglia)
    for g in giorni:
        for s in staz:
            o = oss.get(g, {}).get(s['k'])
            p = prev.get(s['k'], {}).get(g)
            if o is None or not p or len(p) < 8:
                continue
            righe.append((g, s['k'], o >= SOGLIA, famiglie_del_giorno(p, False), famiglie_del_giorno(p, True), o, p))
    casi = {'vecchio': [], 'famiglie': [], 'maglia': [], 'pesata': []}
    quantita = []
    cumulati, giorni_visti = [], set()  # esiti delle famiglie nei giorni già passati (voto onesto: si impara solo da prima)
    for g in sorted({r[0] for r in righe}):
        pesi = pesi_da(cumulati) if len(giorni_visti) >= MIN_GIORNI_PESI else {}
        del_giorno = [r for r in righe if r[0] == g]
        for _, k, piovuto, fs, fm, o, p in del_giorno:
            media = sum(fs.values()) / len(fs)
            casi['vecchio'].append((1.0 if media >= SOGLIA else 0.0, piovuto))
            casi['famiglie'].append((quota(fs, {}), piovuto))
            casi['maglia'].append((quota(fm, {}), piovuto))
            if pesi:
                casi['pesata'].append((quota(fm, pesi), piovuto))
            quantita.append((sum(fm.values()) / len(fm), o))
        cumulati += [(f, v >= SOGLIA, r[2]) for r in del_giorno for f, v in r[4].items()]
        giorni_visti.add(g)
    # per il confronto con "pesata" serve lo stesso insieme di giorni: gli altri metodi su quei giorni
    n_pes = len(casi['pesata'])
    stessi = {k: v[-n_pes:] for k, v in casi.items()} if n_pes else {}
    fam_casi = [(f, v >= SOGLIA, r[2]) for r in righe for f, v in r[4].items()]
    return righe, casi, stessi, fam_casi, quantita


# ------------------------------------------------------------------ scenari (ensemble), un giorno alla volta
def scenari_domani(staz):
    """probabilità (0-1) di almeno 1 mm domani per ogni stazione: per ogni modello la quota di scenari col totale
    del giorno ≥ 1 mm, poi la media tra i modelli (come nella pagina)."""
    domani = (datetime.now(ROMA).date() + timedelta(days=1)).isoformat()
    out = {}
    for i in range(0, len(staz), 10):
        blocco = staz[i:i + 10]
        q = {'latitude': ','.join(str(s['la']) for s in blocco), 'longitude': ','.join(str(s['lo']) for s in blocco),
             'hourly': 'precipitation', 'models': ','.join(ENSEMBLE), 'forecast_days': 3, 'timezone': 'Europe/Rome'}
        j = json.loads(scarica(URL_ENSEMBLE + '?' + urllib.parse.urlencode(q)))
        for s, r in zip(blocco, j if isinstance(j, list) else [j]):
            h = r['hourly']
            idx = [n for n, t in enumerate(h['time']) if t.startswith(domani)]
            sist = {}
            for k, col in h.items():
                if not k.startswith('precipitation'):
                    continue
                parti = k.split('_')
                nome = '_'.join(p for p in parti[1:] if not p.startswith('member'))
                vals = [col[n] for n in idx]
                if sum(v is not None for v in vals) >= 20:
                    sist.setdefault(nome, []).append(sum(v or 0 for v in vals))
            quote = [sum(1 for t in tot if t >= SOGLIA) / len(tot) for tot in sist.values() if len(tot) >= 5]
            if quote:
                out[s['k']] = round(sum(quote) / len(quote), 3)
        time.sleep(PAUSA)
    return domani, out


def main():
    oggi = datetime.now(ROMA).date()
    ultimo = oggi - timedelta(days=RITARDO)
    giorni = [(ultimo - timedelta(days=GIORNI - 1 - i)).isoformat() for i in range(GIORNI)]
    staz = stazioni()
    print('stazioni', len(staz), flush=True)
    oss = pioggia_misurata(staz, giorni)
    prev = pioggia_prevista(staz, giorni[0], giorni[-1])
    righe, casi, stessi, fam_casi, quantita = valuta(staz, oss, prev, giorni)
    if len(righe) < 200:
        print('troppo pochi casi:', len(righe)); return

    bs = {k: brier(v) for k, v in casi.items()}
    bs_stessi = {k: brier(v) for k, v in stessi.items()} if stessi else {}
    # regole: si cambia solo se si sbaglia meno
    regole = dict(PARTENZA)
    regole['pesoRisoluzione'] = bs['maglia'] <= bs['famiglie']
    base = 'maglia' if regole['pesoRisoluzione'] else 'famiglie'
    pesi = pesi_da(fam_casi)
    # i pesi delle famiglie si usano solo se fanno sbagliare almeno l'1% in meno (sotto è rumore)
    if bs_stessi and bs_stessi.get('pesata') is not None and bs_stessi['pesata'] < bs_stessi[base] * 0.99:
        regole['pesiFamiglie'] = pesi
        base_casi = casi['pesata']
    else:
        base_casi = casi[base]
    heidke = {s: tabella(base_casi, s / 100)['heidke'] for s in SOGLIE_SIMBOLO}
    validi = {s: h for s, h in heidke.items() if h is not None}
    if validi:
        regole['sogliaSimbolo'] = max(validi, key=lambda s: (validi[s], -abs(s - 40)))

    # scenari: archivio di ieri e di oggi, voto quando c'è la pioggia misurata
    archivio = leggi('scenari.json', {})
    try:
        d, prob = scenari_domani(staz)
        if prob:
            archivio[d] = prob
    except Exception as e:
        print('scenari non arrivati:', e)
    archivio = {g: v for g, v in archivio.items() if g >= giorni[0]}
    scrivi('scenari.json', archivio)
    sc, mm = [], []
    for g, probs in archivio.items():
        for k, p in probs.items():
            o = oss.get(g, {}).get(k)
            pf = prev.get(k, {}).get(g)
            if o is None or not pf:
                continue
            sc.append((p, o >= SOGLIA))
            mm.append((quota(famiglie_del_giorno(pf, regole['pesoRisoluzione']), regole['pesiFamiglie'] or {}), o >= SOGLIA))

    nomi = {'vecchio': 'media delle quantità (metodo fino all\'8/12)', 'famiglie': 'quota di famiglie', 'maglia': 'quota di famiglie, modelli fini più pesanti',
            'pesata': 'quota di famiglie pesate con la pagella'}
    risultato = {
        'aggiornato': oggi.isoformat(), 'rete': 'Arpa Piemonte', 'stazioni': len(staz), 'dal': giorni[0], 'al': giorni[-1],
        'casi': len(righe), 'piovosi': sum(1 for r in righe if r[2]), 'soglia_mm': SOGLIA, 'anticipo': 'previsione del giorno prima',
        'metodi': {k: {'nome': nomi[k], 'casi': len(v), 'brier': round(bs[k], 4) if bs[k] is not None else None,
                       **tabella(v, 0.5 if k != 'vecchio' else 0.5)} for k, v in casi.items() if v},
        'metodi_stessi_giorni': {k: round(v, 4) for k, v in bs_stessi.items() if v is not None},
        'heidke_per_soglia': heidke,
        'famiglie': {f: {'peso': pesi.get(f), 'sbagliati_pct': round(100 * sum(1 for x in fam_casi if x[0] == f and x[1] != x[2]) / max(1, sum(1 for x in fam_casi if x[0] == f)))}
                     for f in sorted({x[0] for x in fam_casi})},
        'quantita_errore_mm': round(sum(abs(p - o) for p, o in quantita) / len(quantita), 2),
        'scenari': {'casi': len(sc), 'giorni': len({g for g in archivio if g <= giorni[-1]}), 'brier': round(brier(sc), 4) if sc else None,
                    'brier_modelli': round(brier(mm), 4) if mm else None},
        'regole': dict(regole, aggiornato=oggi.isoformat()),
    }
    scrivi('pioggia.json', risultato)
    print(json.dumps(risultato, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()

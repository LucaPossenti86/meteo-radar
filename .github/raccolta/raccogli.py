"""Meteo Radar: raccolta giornaliera delle temperature ora per ora di alcune reti di stazioni.

Gira ogni mattina su GitHub (.github/workflows/raccolta.yml); si può far girare anche sul PC:
    python -I .github/raccolta/raccogli.py

Perché serve: la correzione della temperatura impara dagli ultimi 31 giorni di una stazione vera.
  - Meteotrentino (CC-BY 4.0) dà solo gli ultimi 7 giorni: senza raccolta non si arriva mai a 31.
  - MeteoSvizzera (CC BY 4.0) dà tutto, ma in file grandi (circa 1 MB per stazione): troppo per il telefono.
  - Arpa Piemonte (CC BY 4.0) dà le ore solo degli ultimi 3 giorni, e non permette alla pagina di leggerle
    (manca il permesso CORS). Minima e massima di ogni giorno invece le tiene da anni.
  - Centro Funzionale Valle d'Aosta (CC BY 4.0) pubblica minima e massima di ogni giorno solo in un bollettino PDF
    che copre circa gli ultimi 70 giorni: qui si leggono e si tengono anche nell'archivio.
Qui si tengono le temperature orarie in file piccoli, che la pagina legge da GitHub Pages.

Scrive solo nella cartella dati/ore/:
  indice.json               quali giorni ci sono, per ogni rete, e quanti valori orari ha ogni giorno
  TN/AAAA-MM-GG.json        Meteotrentino: tutte le stazioni attive
  CH/AAAA-MM-GG.json        MeteoSvizzera (SwissMetNet): le 46 stazioni entro 25 km dall'Italia (raccolta sospesa)
  PIE/AAAA-MM-GG.json       Arpa Piemonte: tutte le stazioni con il termometro
  VDA/AAAA-MM-GG.json       Valle d'Aosta: solo minima e massima del giorno, 33 stazioni
  archivio/RETE-AAAA-MM.csv Meteotrentino e Arpa Piemonte, un file per mese finito (le fonti non tengono le ore)
  archivio/VDA-estremi-AAAA-MM.csv  Valle d'Aosta, minima e massima di ogni giorno (anche il mese in corso)
Un file di un giorno: {"giorno": "AAAA-MM-GG", "ore": {"codice": [24 valori in °C, null se manca]}}.
Per Arpa Piemonte c'è anche "estremi": {"codice": [minima, massima del giorno]}, come li pubblica Arpa
(arrivano con 2-3 giorni di ritardo). Per la Valle d'Aosta ci sono solo gli "estremi", come nel bollettino.
Le ore sono quelle di Roma (00 = da mezzanotte all'una), come nella pagina. Si tengono gli ultimi 40 giorni.

Valore dell'ora H = temperatura media intorno all'ora intera (come per le stazioni dell'Alto Adige):
  - Meteotrentino: media dei valori ogni 15 minuti da H-30 a H+15, se ce ne sono almeno 3 su 4.
    Le ore del servizio portano scritto il fuso (oggi "+01", ora solare): si convertono in ora di Roma.
  - MeteoSvizzera: media delle due medie orarie che finiscono alle H e alle H+1 (cioè da H-1 a H+1).
    Le ore dei file sono in UTC e indicano la FINE dell'ora (verificato il 6/12/2026 con i dati ogni 10 minuti).
  - Arpa Piemonte: il valore orario così com'è (le ore portano scritto il fuso). Confrontato il 6/12/2026 con i
    METAR di Torino Caselle e Cuneo (pianura, stesso sole): il valore delle H somiglia di più alla misura delle
    H e 15-30 minuti, scarto piccolo come quello delle altre reti.
Si leggono solo servizi open data pubblicati, una richiesta alla volta e con una pausa tra l'una e l'altra.
"""
import csv
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

sys.dont_write_bytecode = True
RADICE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
USCITA = os.path.join(RADICE, 'dati', 'ore')
ROMA = ZoneInfo('Europe/Rome')
FINESTRA = 40          # giorni tenuti nei file di ogni giorno
AGENTE = 'meteo-radar-raccolta/1.0'
PAUSA = 2.0            # secondi tra una richiesta e l'altra

URL_TN_LISTA = 'https://dati.meteotrentino.it/service.asmx/listaStazioniJson'
URL_TN_DATI = 'https://dati.meteotrentino.it/service.asmx/datiRealtimeUnaStazione?stazione={c}&h={h}'
URL_CH = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/{c}/ogd-smn_{c}_h_recent.csv'
# Stazioni SwissMetNet entro 25 km dal confine italiano (calcolato il 6/12/2026 sui confini ISTAT).
RACCOGLI_CH = False   # sospesa dopo la prova del 6/12/2026 (vedi sotto, in main)
STAZIONI_CH = ('AND ANT ATT BEH BIA BIN BIV BUF CEV CIM COM COV EGH EVO GEN GOR GRC GRH GRO GSB GUE LAT LUG MAG MAR '
               'MOB MTE MTR NAS OTL PIO PMA ROB ROE SAM SBE SBO SCU SIA SIM SMM ULR VIO VIS VLS ZER').split()
# Arpa Piemonte (servizi pubblicati in https://utility.arpa.piemonte.it/api_realtime/docs e /schema/)
URL_PIE_ANAG = 'https://utility.arpa.piemonte.it/api_realtime/pie_anag?page_size=1000'
URL_PIE_ORE = 'https://utility.arpa.piemonte.it/api_realtime/data_pie?date_from={g}T00:00&date_to={g}T23:59&page_size=10000&page={p}'
URL_PIE_GIORNO = 'https://utility.arpa.piemonte.it/meteoidro/dati_giornalieri_meteo/?format=json&data_min={g}&data_max={g}&page_size=1000'
# Centro Funzionale Valle d'Aosta: bollettino giornaliero pubblico (PDF), linkato dalla pagina "Mappa dati stazioni"
URL_VDA = 'https://cf.regione.vda.it/uploads/prodotti_cf/bollettini/dettaglio/bollettino_giornalieri.pdf'


def scarica(url, prove=4):
    for k in range(prove):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': AGENTE})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:  # rete, server occupato: si riprova con calma
            if k == prove - 1:
                raise
            print('  errore', type(e).__name__, e, '- riprovo', flush=True)
            time.sleep(15 * (k + 1))


def oggi_roma():
    return datetime.now(ROMA).date()


def chiave_locale(t_utc):
    """(giorno, ora) di Roma per un istante in UTC."""
    t = t_utc.astimezone(ROMA)
    return t.strftime('%Y-%m-%d'), t.hour


def medie(gruppi, minimo):
    """{(giorno, ora): [valori]} -> {giorno: [24 valori]}"""
    out = {}
    for (g, h), v in gruppi.items():
        if len(v) >= minimo:
            out.setdefault(g, [None] * 24)[h] = round(sum(v) / len(v), 1) + 0.0  # + 0.0: niente "-0.0"
    return out


# ------------------------------------------------------------------ Meteotrentino
def stazioni_tn():
    j = json.loads(scarica(URL_TN_LISTA))
    return [s['codice'] for s in j['sites'] if not s.get('fine')]


def ore_tn(codice, ore_indietro):
    j = json.loads(scarica(URL_TN_DATI.format(c=codice, h=ore_indietro)))
    gruppi = {}
    for f in j.get('features') or []:
        p = f.get('properties') or {}
        chiave_t = next((k for k in p if k.startswith('ta(')), None)  # "ta(°C)": temperatura dell'aria
        if not chiave_t or p.get(chiave_t) in ('', None) or not p.get('datetime'):
            continue
        s = p['datetime']
        if re.search(r'[+-]\d\d$', s):  # "+01" -> "+01:00"
            s += ':00'
        t = datetime.fromisoformat(s)
        if t.tzinfo is None:  # non dovrebbe succedere: il servizio scrive il fuso. Se manca, ora solare.
            t = t.replace(tzinfo=timezone(timedelta(hours=1)))
        # da H-30 a H+15 -> ora H (si sposta di mezz'ora e si tiene l'ora)
        gruppi.setdefault(chiave_locale(t + timedelta(minutes=30)), []).append(float(p[chiave_t]))
    return medie(gruppi, 3)


# ------------------------------------------------------------------ MeteoSvizzera
def ore_ch(codice):
    testo = scarica(URL_CH.format(c=codice.lower())).decode('latin-1')
    righe = csv.reader(io.StringIO(testo), delimiter=';')
    intest = next(righe)
    i_t, i_v = intest.index('reference_timestamp'), intest.index('tre200h0')
    h0 = {}
    for r in righe:
        if len(r) > i_v and r[i_v] != '':
            t = datetime.strptime(r[i_t], '%d.%m.%Y %H:%M').replace(tzinfo=timezone.utc)
            h0[t] = float(r[i_v])
    gruppi = {}
    un_ora = timedelta(hours=1)
    for t, v in h0.items():  # t = fine dell'ora: v è la media da t-1h a t
        if t + un_ora in h0:
            gruppi[chiave_locale(t)] = [v, h0[t + un_ora]]
    return medie(gruppi, 2)


# ------------------------------------------------------------------ Arpa Piemonte
def anagrafica_pie():
    """{'PIE-<istat comune>-<progressivo>': codice stazione} (il primo è il codice dei dati giornalieri)"""
    out = {}
    for s in json.loads(scarica(URL_PIE_ANAG)):
        out['PIE-%s-%s' % (s['codice_istat_comune'], s['progr_punto_com'])] = s['station_code']
    return out


def ore_pie(giorno):
    """Tutte le stazioni in una volta: {codice: {giorno: [24]}}"""
    dati, p = {}, 1
    while True:
        j = json.loads(scarica(URL_PIE_ORE.format(g=giorno, p=p)))
        for x in j.get('data') or []:
            if x.get('air_temperature') is None:
                continue
            g, h = chiave_locale(datetime.fromisoformat(x['date']))
            dati.setdefault(x['station_code'], {}).setdefault(g, [None] * 24)[h] = round(x['air_temperature'], 1) + 0.0
        if p >= (j.get('total_pages') or 1):
            return dati
        p += 1
        time.sleep(PAUSA)


def estremi_pie(giorno, anag):
    """Minima e massima del giorno pubblicate da Arpa: {codice: [minima, massima]}"""
    out = {}
    for x in json.loads(scarica(URL_PIE_GIORNO.format(g=giorno))).get('results') or []:
        m = re.search(r'/punti_misura_meteo/([^/]+)/', x.get('fk_id_punto_misura_meteo') or '')
        if m and m.group(1) in anag and x.get('data') == giorno and x.get('tmin') is not None and x.get('tmax') is not None:
            out[anag[m.group(1)]] = [x['tmin'] + 0.0, x['tmax'] + 0.0]
    return out


# ------------------------------------------------------------------ file
# ------------------------------------------------------------------ Valle d'Aosta
def codice_vda(nome):
    """'Aosta - Mont-Fleury' -> 'aosta-mont-fleury' (il bollettino non ha codici delle stazioni)"""
    s = unicodedata.normalize('NFKD', nome).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def leggi_bollettino_vda(testo):
    """Testo del bollettino estratto con "pdftotext -raw" (nell'ordine in cui è scritto: con "-layout" le date
    scivolano di due righe). Ogni stazione: nome, "Quota: N m s.l.m.", coordinate, poi una riga per giorno
    "GG/MM/AAAA Tmed T14h Tmax Tmin Prec ..." ("NA" = dato mancante).
    Restituisce ({codice: {n, la, lo, q}}, {giorno: {codice: [minima, massima]}})."""
    stazioni, estremi, cur = {}, {}, None
    righe = [r.strip() for r in testo.splitlines()]
    num = lambda x: None if x == 'NA' else float(x)
    for i, r in enumerate(righe):
        m = re.match(r'Quota:\s*(\d+)\s*m', r)
        if m and i > 0:
            nome = righe[i - 1]
            cur = codice_vda(nome)
            stazioni[cur] = {'n': nome, 'q': int(m.group(1))}
            continue
        m = re.match(r'Coordinate WGS84: latitudine (\d+\.\d+); longitudine (\d+\.\d+)', r)
        if m and cur:
            stazioni[cur]['la'], stazioni[cur]['lo'] = float(m.group(1)), float(m.group(2))
            continue
        m = re.match(r'(\d\d)/(\d\d)/(\d{4})\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)', r)
        if m and cur:
            try:
                tmax, tmin = num(m.group(6)), num(m.group(7))
            except ValueError:
                continue
            if tmin is None or tmax is None or not -50 < tmin <= tmax < 50:
                continue
            estremi.setdefault('%s-%s-%s' % (m.group(3), m.group(2), m.group(1)), {})[cur] = [tmin, tmax]
    return stazioni, estremi


def estremi_vda():
    pdf = scarica(URL_VDA)
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'bollettino.pdf')
        with open(p, 'wb') as f:
            f.write(pdf)
        testo = subprocess.run(['pdftotext', '-raw', '-enc', 'UTF-8', p, '-'], capture_output=True, check=True, timeout=120).stdout
    return leggi_bollettino_vda(testo.decode('utf-8', 'replace'))


def archivia_estremi(rete, estremi):
    """archivio/RETE-estremi-AAAA-MM.csv con minima e massima di ogni giorno: si aggiunge e si corregge, non si toglie."""
    mesi = {}
    for g, e in estremi.items():
        mesi.setdefault(g[:7], {})[g] = e
    for mese, giorni in mesi.items():
        p = os.path.join(USCITA, 'archivio', '%s-estremi-%s.csv' % (rete, mese))
        righe = {}
        if os.path.exists(p):
            with open(p, encoding='utf-8', newline='') as f:
                for r in list(csv.reader(f))[1:]:
                    righe[(r[0], r[1])] = r[2:4]
        for g, e in giorni.items():
            for c, (tmin, tmax) in e.items():
                righe[(c, g)] = [str(tmin + 0.0), str(tmax + 0.0)]
        out = io.StringIO()
        w = csv.writer(out, lineterminator='\n')
        w.writerow(['codice', 'giorno', 'minima', 'massima'])
        for (c, g) in sorted(righe):
            w.writerow([c, g] + righe[(c, g)])
        scrivi_se_cambia(p, out.getvalue())


def leggi_json(p, vuoto):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return vuoto


def scrivi_se_cambia(p, testo):
    vecchio = None
    if os.path.exists(p):
        with open(p, encoding='utf-8', newline='') as f:
            vecchio = f.read()
    if vecchio == testo:
        return False
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(testo)
    return True


def testo_giorno(giorno, ore, estremi=None):
    pulito = lambda v: [None if x is None else x + 0.0 for x in v]  # + 0.0: niente "-0.0"
    riga = lambda d: ',\n'.join(json.dumps(c) + ':' + json.dumps(pulito(v), separators=(',', ':')) for c, v in sorted(d.items()))
    t = '{"giorno":"' + giorno + '","ore":{\n' + riga(ore) + '\n}'
    if estremi:
        t += ',"estremi":{\n' + riga(estremi) + '\n}'
    return t + '}\n'


def salva_rete(rete, dati, primo, ultimo, estremi=None):
    """dati: {codice: {giorno: [24]}}; estremi: {giorno: {codice: [min, max]}}.
    Scrive i giorni da primo a ultimo, unendo con quello che c'è già."""
    cartella = os.path.join(USCITA, rete)
    per_giorno = {}
    for c, giorni in dati.items():
        for g, v in giorni.items():
            if primo <= g <= ultimo:
                per_giorno.setdefault(g, {})[c] = v
    estremi = {g: e for g, e in (estremi or {}).items() if primo <= g <= ultimo}
    cambiati = 0
    for g in sorted(set(per_giorno) | set(estremi)):
        ore = per_giorno.get(g, {})
        p = os.path.join(cartella, g + '.json')
        vecchio = leggi_json(p, {})
        for c, v in vecchio.get('ore', {}).items():  # quello che già c'era resta, se oggi manca
            n = ore.setdefault(c, [None] * 24)
            ore[c] = [x if x is not None else y for x, y in zip(n, v)]
        est = dict(vecchio.get('estremi', {}), **estremi.get(g, {}))  # gli estremi nuovi (anche corretti) vincono
        cambiati += scrivi_se_cambia(p, testo_giorno(g, ore, est))
    return cambiati


def pulisci_e_conta(rete, primo):
    """Toglie i giorni più vecchi della finestra e conta i valori di quelli che restano."""
    cartella = os.path.join(USCITA, rete)
    conta = {}
    if not os.path.isdir(cartella):
        return conta
    for nome in sorted(os.listdir(cartella)):
        m = re.fullmatch(r'(\d{4}-\d\d-\d\d)\.json', nome)
        if not m:
            continue
        if m.group(1) < primo:
            os.remove(os.path.join(cartella, nome))
            continue
        f = leggi_json(os.path.join(cartella, nome), {})
        conta[m.group(1)] = sum(1 for v in f.get('ore', {}).values() for x in v if x is not None) + 2 * len(f.get('estremi', {}))
    return conta


def archivia_mesi(rete, oggi):
    """Per ogni mese finito di cui ci sono giorni: archivio/RETE-AAAA-MM.csv (si aggiunge, non si toglie mai nulla)."""
    cartella = os.path.join(USCITA, rete)
    mese_corrente = oggi.strftime('%Y-%m')
    mesi = {}
    for nome in sorted(os.listdir(cartella)) if os.path.isdir(cartella) else []:
        m = re.fullmatch(r'((\d{4}-\d\d)-\d\d)\.json', nome)
        if m and m.group(2) < mese_corrente:
            mesi.setdefault(m.group(2), []).append(m.group(1))
    for mese, giorni in mesi.items():
        p = os.path.join(USCITA, 'archivio', rete + '-' + mese + '.csv')
        righe = {}
        if os.path.exists(p):
            with open(p, encoding='utf-8', newline='') as f:
                for r in list(csv.reader(f))[1:]:
                    righe[(r[0], r[1])] = r[2:]
        for g in giorni:
            for c, v in leggi_json(os.path.join(cartella, g + '.json'), {}).get('ore', {}).items():
                nuovo = ['' if x is None else str(x) for x in v]
                vecchio = righe.get((c, g), [''] * 24)
                righe[(c, g)] = [n if n != '' else o for n, o in zip(nuovo, vecchio)]
        if not righe:  # nessuna ora in quel mese (es. Arpa Piemonte prima dell'inizio della raccolta)
            continue
        out = io.StringIO()
        w = csv.writer(out, lineterminator='\n')
        w.writerow(['codice', 'giorno'] + ['h%02d' % h for h in range(24)])
        for (c, g) in sorted(righe):
            w.writerow([c, g] + righe[(c, g)])
        scrivi_se_cambia(p, out.getvalue())


def main():
    oggi = oggi_roma()
    ieri = (oggi - timedelta(days=1)).isoformat()
    primo = (oggi - timedelta(days=FINESTRA)).isoformat()
    indice = leggi_json(os.path.join(USCITA, 'indice.json'), {})
    errori = []

    # Meteotrentino: di solito bastano le ultime 48 ore; se mancano giorni recenti si chiedono 7 giorni (il massimo)
    ultimi7 = [(oggi - timedelta(days=k)).isoformat() for k in range(1, 8)]
    gia = (indice.get('fonti', {}).get('TN', {}) or {}).get('giorni', {})
    ore_indietro = 48 if all(g in gia for g in ultimi7) else 168
    dati = {}
    try:
        codici = stazioni_tn()
    except Exception as e:
        codici = []
        errori.append('Meteotrentino elenco: %s' % e)
    print('Meteotrentino: %d stazioni, ultime %d ore' % (len(codici), ore_indietro), flush=True)
    for c in codici:
        try:
            dati[c] = ore_tn(c, ore_indietro)
        except Exception as e:
            errori.append('Meteotrentino %s: %s' % (c, e))
        time.sleep(PAUSA)
    n_tn = salva_rete('TN', dati, max(primo, ultimi7[-1]), ieri)

    # MeteoSvizzera: il file "recent" va dal 1° gennaio a ieri. Sospesa (RACCOGLI_CH): nella prova del 6/12/2026 le
    # stazioni svizzere non battono il ripiego per i posti italiani, e MeteoSvizzera tiene i dati di tutto l'anno.
    n_ch = 0
    if RACCOGLI_CH:
        dati = {}
        print('MeteoSvizzera: %d stazioni' % len(STAZIONI_CH), flush=True)
        for c in STAZIONI_CH:
            try:
                dati[c] = ore_ch(c)
            except Exception as e:
                errori.append('MeteoSvizzera %s: %s' % (c, e))
            time.sleep(PAUSA)
        n_ch = salva_rete('CH', dati, primo, ieri)

    # Arpa Piemonte: le ore degli ultimi 3 giorni (tutte le stazioni in una richiesta per giorno);
    # minima e massima dei giorni della finestra che non le hanno ancora, e sempre degli ultimi 7 (Arpa le completa e corregge)
    dati, estremi, n_pie_rich = {}, {}, 0
    print('Arpa Piemonte', flush=True)
    for k in (3, 2, 1):
        g = (oggi - timedelta(days=k)).isoformat()
        try:
            for c, giorni in ore_pie(g).items():
                dati.setdefault(c, {}).update(giorni)
        except Exception as e:
            errori.append('Arpa Piemonte ore %s: %s' % (g, e))
        n_pie_rich += 1
        time.sleep(PAUSA)
    try:
        anag = anagrafica_pie()
    except Exception as e:
        anag = {}
        errori.append('Arpa Piemonte anagrafica: %s' % e)
    for k in range(1, FINESTRA + 1) if anag else []:
        g = (oggi - timedelta(days=k)).isoformat()
        if k > 7 and leggi_json(os.path.join(USCITA, 'PIE', g + '.json'), {}).get('estremi'):
            continue
        try:
            estremi[g] = estremi_pie(g, anag)
        except Exception as e:
            errori.append('Arpa Piemonte estremi %s: %s' % (g, e))
        n_pie_rich += 1
        time.sleep(PAUSA)
    n_pie = salva_rete('PIE', dati, primo, ieri, estremi)

    # Valle d'Aosta: un PDF con circa 70 giorni di minime e massime di 33 stazioni
    n_vda = 0
    print("Valle d'Aosta", flush=True)
    try:
        st_vda, est_vda = estremi_vda()
        print('  %d stazioni, %d giorni' % (len(st_vda), len(est_vda)), flush=True)
        if not est_vda:
            raise ValueError('nessun dato letto dal bollettino')
        n_vda = salva_rete('VDA', {}, primo, ieri, est_vda)
        archivia_estremi('VDA', {g: e for g, e in est_vda.items() if g <= ieri})
    except Exception as e:
        errori.append("Valle d'Aosta: %s" % e)

    archivia_mesi('TN', oggi)
    archivia_mesi('PIE', oggi)
    if RACCOGLI_CH:
        fonti_ch = {'CH': {'nome': 'MeteoSvizzera', 'licenza': 'CC BY 4.0', 'giorni': pulisci_e_conta('CH', primo)}}
    fonti = {
        'TN': {'nome': 'Meteotrentino', 'licenza': 'CC-BY 4.0', 'giorni': pulisci_e_conta('TN', primo)},
        'PIE': {'nome': 'Arpa Piemonte', 'licenza': 'CC BY 4.0', 'giorni': pulisci_e_conta('PIE', primo)},
        'VDA': {'nome': "Centro Funzionale Valle d'Aosta", 'licenza': 'CC BY 4.0', 'giorni': pulisci_e_conta('VDA', primo)},
    }
    if RACCOGLI_CH:
        fonti.update(fonti_ch)
    nuovo = {'aggiornato': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%MZ'), 'fuso': 'Europe/Rome', 'fonti': fonti}
    if errori:
        nuovo['errori'] = errori[:50]
    scrivi_se_cambia(os.path.join(USCITA, 'indice.json'), json.dumps(nuovo, ensure_ascii=False, indent=1) + '\n')
    print("giorni scritti o aggiornati: Meteotrentino %d, MeteoSvizzera %d, Arpa Piemonte %d, Valle d'Aosta %d; errori %d" % (n_tn, n_ch, n_pie, n_vda, len(errori)))
    for e in errori:
        print('  ', e)
    # fallisce (e GitHub avvisa per e-mail) solo se non è arrivato quasi niente
    if len(errori) > (len(codici) + (len(STAZIONI_CH) if RACCOGLI_CH else 0) + n_pie_rich + 1) // 2:
        sys.exit('troppi errori')


if __name__ == '__main__':
    main()

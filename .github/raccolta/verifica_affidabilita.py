"""Meteo Radar: pagella dell'affidabilità (9/12/2026). Gira ogni mattina su GitHub dopo la pagella della pioggia
(.github/workflows/raccolta.yml); si può far girare anche sul PC:
    python -I .github/raccolta/verifica_affidabilita.py

Il tachimetro dell'affidabilità dice quanto fidarsi della temperatura massima prevista. Si misura con lo "scarto":
quanto sono lontane tra loro le previsioni. Questa pagella controlla se lo scarto dice davvero qualcosa:
  1. stesse stazioni Arpa Piemonte della pagella della pioggia (dati/verifica/stazioni.json); temperatura massima
     misurata ogni giorno negli ultimi 60 giorni (Arpa Piemonte, CC BY 4.0);
  2. temperatura prevista 1 e 3 giorni prima dai 19 modelli della scheda (Open-Meteo, previsioni passate, CC BY 4.0);
  3. errore della massima prevista (media delle famiglie) rispetto a quella misurata, tolto l'errore fisso di ogni
     stazione (la scheda lo corregge già con le stazioni vicine);
  4. confronta le misure dello scarto:
       vecchio   la famiglia più calda meno la più fredda (il metodo fino all'8/12/2026)
       famiglie  come sopra ma senza la famiglia più calda e la più fredda, e solo famiglie con il giorno completo
       scenari   quanto si allargano gli scenari (ensemble) di ogni sistema, media tra i sistemi
       media     media di "famiglie" e "scenari"
     Gli scenari passati non sono in archivio: ogni giorno se ne salva uno (dati/verifica/scenari_t.json), quindi
     "scenari" e "media" entrano in gara solo dopo qualche settimana. Si parte da "media": lo scarto tra le famiglie
     da solo, a 5-6 giorni, può risultare piccolo per caso, mentre gli scenari si allargano come devono; le soglie
     intanto si tarano sullo scarto tra le famiglie.
  5. sceglie la misura che segue meglio l'errore vero e le soglie: "alta" dove l'errore tipico resta entro 1,5°,
     "bassa" dove supera 2,5°. Scrive dati/verifica/affidabilita.json; la pagina lo legge all'avvio.
Scrive solo nella cartella dati/verifica/.
"""
import json
import math
import os
import sys
import time
import urllib.parse
from datetime import datetime, timedelta

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verifica_pioggia as vp  # noqa: E402  stessi modelli, stazioni e funzioni di scarico

ANTICIPI = (1, 3)
ERR_ALTA = 1.5      # errore tipico (°) fino a cui l'affidabilità è "alta"
ERR_BASSA = 2.5     # oltre questo è "bassa"
PARTENZA = {'misuraAffidabilita': 'media', 'sogliaAlta': 1.5, 'sogliaBassa': 3.0}
MIN_CASI_SCENARI = 300


def temperatura_misurata(staz, giorni):
    """{giorno: {stazione: tmax}}; i giorni già letti restano in osservate_t.json."""
    oss = vp.leggi('osservate_t.json', {})
    chiavi = {s['k'] for s in staz}
    for g in giorni:
        if g in oss:
            continue
        print('  massima misurata', g, flush=True)
        valori = {}
        for x in json.loads(vp.scarica(vp.URL_GIORNO.format(g=g))).get('results') or []:
            k = vp.punto(x)
            if k in chiavi and x.get('data') == g and x.get('tmax') is not None:
                valori[k] = x['tmax'] + 0.0
        if valori:
            oss[g] = valori
        time.sleep(vp.PAUSA)
    oss = {g: v for g, v in oss.items() if g >= giorni[0]}
    vp.scrivi('osservate_t.json', oss)
    return oss


def temperatura_prevista(staz, da, a):
    """{anticipo: {stazione: {giorno: {modello: massima}}}}, solo giorni con almeno 20 ore."""
    out = {n: {} for n in ANTICIPI}
    var = ['temperature_2m_previous_day%d' % n for n in ANTICIPI]
    for i in range(0, len(staz), 10):
        blocco = staz[i:i + 10]
        q = {'latitude': ','.join(str(s['la']) for s in blocco), 'longitude': ','.join(str(s['lo']) for s in blocco),
             'hourly': ','.join(var), 'models': ','.join(m[0] for m in vp.MODELLI),
             'start_date': da, 'end_date': a, 'timezone': 'Europe/Rome'}
        print('  temperature previste', i, flush=True)
        j = json.loads(vp.scarica(vp.URL_PASSATE + '?' + urllib.parse.urlencode(q)))
        for s, r in zip(blocco, j if isinstance(j, list) else [j]):
            h = r['hourly']
            for n, v in zip(ANTICIPI, var):
                per = out[n].setdefault(s['k'], {})
                for m, _, _ in vp.MODELLI:
                    col = h.get(v + '_' + m)
                    if not col:
                        continue
                    giorno = {}
                    for t, x in zip(h['time'], col):
                        if x is not None:
                            giorno.setdefault(t[:10], []).append(x)
                    for g, xs in giorno.items():
                        if len(xs) >= 20:
                            per.setdefault(g, {})[m] = max(xs)
        time.sleep(vp.PAUSA)
    return out


def scarto_famiglie(vals, robusto):
    v = sorted(vals)
    if len(v) < 2:
        return None
    if robusto and len(v) >= 5:
        return v[-2] - v[1]
    return v[-1] - v[0]


def scenari_t(staz):
    """scarto degli scenari sulla massima per domani e fra 3 giorni: per ogni sistema 90° meno 10° percentile delle
    massime dei suoi scenari, poi media tra i sistemi (come nella pagina)."""
    oggi = datetime.now(vp.ROMA).date()
    mire = {n: (oggi + timedelta(days=n)).isoformat() for n in ANTICIPI}
    out = {}
    for i in range(0, len(staz), 10):
        blocco = staz[i:i + 10]
        q = {'latitude': ','.join(str(s['la']) for s in blocco), 'longitude': ','.join(str(s['lo']) for s in blocco),
             'hourly': 'temperature_2m', 'models': ','.join(vp.ENSEMBLE), 'forecast_days': max(ANTICIPI) + 1, 'timezone': 'Europe/Rome'}
        j = json.loads(vp.scarica(vp.URL_ENSEMBLE + '?' + urllib.parse.urlencode(q)))
        for s, r in zip(blocco, j if isinstance(j, list) else [j]):
            h = r['hourly']
            for n, g in mire.items():
                idx = [x for x, t in enumerate(h['time']) if t.startswith(g)]
                sist = {}
                for k, col in h.items():
                    if not k.startswith('temperature_2m'):
                        continue
                    nome = '_'.join(p for p in k.split('_')[2:] if not p.startswith('member'))
                    vals = [col[x] for x in idx if col[x] is not None]
                    if len(vals) >= 20:
                        sist.setdefault(nome, []).append(max(vals))
                sp = [percentile(t, .9) - percentile(t, .1) for t in sist.values() if len(t) >= 10]
                if sp:
                    out.setdefault(g, {}).setdefault(s['k'], {})[str(n)] = round(sum(sp) / len(sp), 2)
        time.sleep(vp.PAUSA)
    return out


def percentile(v, p):
    v = sorted(v)
    x = (len(v) - 1) * p
    a = math.floor(x)
    b = min(a + 1, len(v) - 1)
    return v[a] + (v[b] - v[a]) * (x - a)


def ranghi(v):
    ordine = sorted(range(len(v)), key=lambda i: v[i])
    r = [0.0] * len(v)
    i = 0
    while i < len(v):
        j = i
        while j + 1 < len(v) and v[ordine[j + 1]] == v[ordine[i]]:
            j += 1
        for k in range(i, j + 1):
            r[ordine[k]] = (i + j) / 2
        i = j + 1
    return r


def spearman(x, y):
    """quanto lo scarto 'segue' l'errore: 1 = sempre insieme, 0 = nessun legame"""
    if len(x) < 30:
        return None
    rx, ry = ranghi(x), ranghi(y)
    mx, my = sum(rx) / len(rx), sum(ry) / len(ry)
    sxy = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    sx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    sy = math.sqrt(sum((b - my) ** 2 for b in ry))
    return sxy / (sx * sy) if sx and sy else None


def fasce(casi, quante=10):
    """casi (scarto, errore) divisi in parti uguali per scarto: scarto medio, errore medio, scarto più alto"""
    casi = sorted(casi)
    out = []
    for i in range(quante):
        parte = casi[len(casi) * i // quante: len(casi) * (i + 1) // quante]
        if parte:
            out.append({'scarto': round(sum(s for s, _ in parte) / len(parte), 2), 'fino_a': round(parte[-1][0], 2),
                        'dal': round(parte[0][0], 2), 'errore': round(sum(e for _, e in parte) / len(parte), 2), 'casi': len(parte)})
    return out


def soglie(tab):
    """alta: fin dove l'errore medio delle fasce resta entro ERR_ALTA; bassa: da dove lo supera ERR_BASSA.
    L'errore delle fasce si rende crescente (una fascia non può essere 'meglio' di quella prima), così le soglie
    non saltano per un po' di rumore."""
    err, m = [], 0
    for f in tab:
        m = max(m, f['errore']); err.append(m)
    alta = None
    for f, e in zip(tab, err):
        if e <= ERR_ALTA:
            alta = f['fino_a']
    bassa = None
    for f, e in zip(tab, err):
        if e > ERR_BASSA:
            bassa = f['dal']; break
    if bassa is None:
        # nessuna fascia arriva all'errore "basso": si prolunga la retta della metà alta delle fasce
        alto = tab[len(tab) // 2:]
        mx = sum(f['scarto'] for f in alto) / len(alto)
        my = sum(f['errore'] for f in alto) / len(alto)
        den = sum((f['scarto'] - mx) ** 2 for f in alto)
        b = sum((f['scarto'] - mx) * (f['errore'] - my) for f in alto) / den if den else 0
        if b > 0.05:
            bassa = mx + (ERR_BASSA - my) / b
    alta = round(min(max(alta if alta is not None else 0.5, 0.5), 4), 1)
    bassa = round(min(max(bassa if bassa is not None else tab[-1]['fino_a'], alta + 0.5), 8), 1)
    return alta, bassa


def main():
    oggi = datetime.now(vp.ROMA).date()
    ultimo = oggi - timedelta(days=vp.RITARDO)
    giorni = [(ultimo - timedelta(days=vp.GIORNI - 1 - i)).isoformat() for i in range(vp.GIORNI)]
    staz = vp.stazioni()
    oss = temperatura_misurata(staz, giorni)
    prev = temperatura_prevista(staz, giorni[0], giorni[-1])

    archivio = vp.leggi('scenari_t.json', {})
    try:
        for g, v in scenari_t(staz).items():
            archivio.setdefault(g, {}).update(v)
    except Exception as e:
        print('scenari non arrivati:', e)
    archivio = {g: v for g, v in archivio.items() if g >= giorni[0]}
    vp.scrivi('scenari_t.json', archivio)

    # righe: (anticipo, stazione, giorno, errore con segno, {misura: scarto})
    righe = []
    for n in ANTICIPI:
        for s in staz:
            for g in giorni:
                o = oss.get(g, {}).get(s['k'])
                p = prev[n].get(s['k'], {}).get(g)
                if o is None or not p:
                    continue
                fam = vp.famiglie_del_giorno(p, True)
                if len(fam) < 5:
                    continue
                cons = sum(fam.values()) / len(fam)
                tutte = {}
                for m, f, _ in vp.MODELLI:
                    if m in p:
                        tutte.setdefault(f, []).append(p[m])
                misure = {'vecchio': scarto_famiglie([sum(v) / len(v) for v in tutte.values()], False),
                          'famiglie': scarto_famiglie(list(fam.values()), True)}
                e = archivio.get(g, {}).get(s['k'], {}).get(str(n))
                if e is not None:
                    misure['scenari'] = e
                    misure['media'] = (misure['famiglie'] + e) / 2
                righe.append((n, s['k'], g, cons - o, misure))
    if len(righe) < 300:
        print('troppo pochi casi:', len(righe)); return

    # errore fisso di ogni stazione (per anticipo), senza il giorno stesso: si guarda solo quanto "balla" la previsione
    somme = {}
    for n, k, g, e, _ in righe:
        x = somme.setdefault((n, k), [0.0, 0]); x[0] += e; x[1] += 1
    casi = []
    for n, k, g, e, m in righe:
        s, c = somme[(n, k)]
        fisso = (s - e) / (c - 1) if c > 1 else 0.0
        casi.append((n, abs(e - fisso), m))

    confronto = {}
    for misura in ('vecchio', 'famiglie', 'scenari', 'media'):
        xs = [(m[misura], err) for _, err, m in casi if m.get(misura) is not None]
        if not xs:
            continue
        rho = spearman([a for a, _ in xs], [b for _, b in xs])
        confronto[misura] = {'casi': len(xs), 'legame': round(rho, 3) if rho is not None else None}
    # gara alla pari: sugli stessi casi
    regole = dict(PARTENZA)
    pari = [(m, err) for _, err, m in casi if 'scenari' in m]
    if len(pari) >= MIN_CASI_SCENARI:
        legami = {k: spearman([m[k] for m, _ in pari], [e for _, e in pari]) for k in ('famiglie', 'scenari', 'media')}
        regole['misuraAffidabilita'] = max(legami, key=lambda k: (legami[k] or -1, k == 'media'))
        confronto['stessi_casi'] = {k: round(v, 3) for k, v in legami.items() if v is not None}
    # finché gli scenari archiviati sono pochi le soglie si tarano sullo scarto tra le famiglie
    scelta = regole['misuraAffidabilita'] if len(pari) >= MIN_CASI_SCENARI else 'famiglie'
    usati = [(m[scelta], err) for _, err, m in casi if m.get(scelta) is not None]
    tab = fasce(usati, 20)
    regole['sogliaAlta'], regole['sogliaBassa'] = soglie(tab)

    def quota(lo, hi):
        return round(100 * sum(1 for s, _ in usati if lo <= s < hi) / len(usati))

    def err_medio(lo, hi):
        e = [x for s, x in usati if lo <= s < hi]
        return round(sum(e) / len(e), 2) if e else None
    sa, sb = regole['sogliaAlta'], regole['sogliaBassa']
    risultato = {
        'aggiornato': oggi.isoformat(), 'rete': 'Arpa Piemonte', 'stazioni': len(staz), 'dal': giorni[0], 'al': giorni[-1],
        'casi': len(casi), 'anticipi_giorni': list(ANTICIPI),
        'errore_tipico': round(sum(e for _, e, _ in casi) / len(casi), 2),
        'misure': confronto, 'fasce': tab,
        'livelli': {'alta': {'casi_pct': quota(0, sa), 'errore': err_medio(0, sa)},
                    'media': {'casi_pct': quota(sa, sb), 'errore': err_medio(sa, sb)},
                    'bassa': {'casi_pct': quota(sb, 99), 'errore': err_medio(sb, 99)}},
        'giorni_scenari': len([g for g in archivio if g <= giorni[-1]]),
        'regole': dict(regole, aggiornato=oggi.isoformat()),
    }
    vp.scrivi('affidabilita.json', risultato)
    print(json.dumps(risultato, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()

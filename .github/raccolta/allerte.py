"""Meteo Radar: allerte ufficiali della Protezione Civile (9/12/2026).
Gira su GitHub dopo la pubblicazione del bollettino (.github/workflows/allerte.yml); si può far girare anche sul PC:
    python -I .github/raccolta/allerte.py

Fonte: Bollettino di criticità nazionale/allerta del Dipartimento della Protezione Civile (CC BY 4.0),
https://github.com/pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica. Esce ogni giorno entro le 16 per "oggi" e
"domani", sulle zone di allerta in cui è diviso il territorio. Il file originale pesa circa 5,5 MB: troppo per il
telefono. Qui se ne fanno due file piccoli:
  dati/allerte/zone.json    a quale zona appartiene ogni quadratino di 0,025° (circa 2,5 km) dell'Italia; si rifà solo
                            se cambiano le zone
  dati/allerte/allerte.json il livello di ogni zona per oggi e domani: [idrogeologico, idraulico, temporali],
                            0 nessuna allerta, 1 gialla, 2 arancione, 3 rossa
Scrive solo nella cartella dati/allerte/.
"""
import json
import math
import os
import subprocess
import sys
import tempfile
import urllib.request
from datetime import date, timedelta

sys.dont_write_bytecode = True
RADICE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
USCITA = os.path.join(RADICE, 'dati', 'allerte')
REPO = 'https://github.com/pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica'
RAW = 'https://raw.githubusercontent.com/pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica/master/files/geojson/'
AGENTE = 'meteo-radar-allerte/1.0'
PASSO = 0.025
AREA = {'s': 35.4, 'n': 47.2, 'o': 6.5, 'e': 18.6}
CAMPI = ['Per rischio idrogeologico', 'Per rischio idraulico', 'Per rischio temporali']


def scarica(url):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': AGENTE})
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.read()
    except Exception as e:
        if 'CERTIFICATE' in str(e):  # PC dietro proxy aziendale
            return subprocess.run(['curl', '-sf', '-A', AGENTE, url], capture_output=True, check=True, timeout=300).stdout
        raise


def ultimo_bollettino():
    """nome dell'ultimo bollettino (es. 20261208_1407) che ha sia today sia tomorrow: si legge l'elenco dei file
    del repository senza scaricarli (clone senza contenuti)"""
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['git', 'clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', REPO, d], check=True, timeout=300)
        nomi = subprocess.run(['git', '-C', d, 'ls-tree', '--name-only', 'HEAD', 'files/geojson/'], capture_output=True, text=True, check=True).stdout.split()
    nomi = [os.path.basename(n) for n in nomi]
    oggi = {n[:-len('_today.json')] for n in nomi if n.endswith('_today.json')}
    domani = {n[:-len('_tomorrow.json')] for n in nomi if n.endswith('_tomorrow.json')}
    return max(oggi & domani)


def livello(testo):
    t = (testo or '').upper()
    return 3 if 'ROSSA' in t else 2 if 'ARANCIONE' in t else 1 if 'GIALLA' in t else 0


def anelli(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    return geom['coordinates']


def griglia(features):
    """indice della zona (o -1) per ogni quadratino, riempiendo i poligoni riga per riga (regola pari/dispari)"""
    righe = int(round((AREA['n'] - AREA['s']) / PASSO))
    colonne = int(round((AREA['e'] - AREA['o']) / PASSO))
    g = [[-1] * colonne for _ in range(righe)]
    for z, f in enumerate(features):
        for poligono in anelli(f['geometry']):
            incroci = {}
            for anello in poligono:  # bordo esterno e buchi insieme: pari/dispari li gestisce
                for (x1, y1), (x2, y2) in zip(anello, anello[1:] + anello[:1]):
                    if y1 == y2:
                        continue
                    lo, hi = min(y1, y2), max(y1, y2)
                    r0 = max(0, math.ceil((lo - AREA['s']) / PASSO - 0.5))
                    r1 = min(righe - 1, math.floor((hi - AREA['s']) / PASSO - 0.5))
                    for r in range(r0, r1 + 1):
                        y = AREA['s'] + (r + 0.5) * PASSO
                        if lo <= y < hi:
                            incroci.setdefault(r, []).append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
            for r, xs in incroci.items():
                xs.sort()
                for a, b in zip(xs[0::2], xs[1::2]):
                    c0 = max(0, math.ceil((a - AREA['o']) / PASSO - 0.5))
                    c1 = min(colonne - 1, math.floor((b - AREA['o']) / PASSO - 0.5))
                    for c in range(c0, c1 + 1):
                        g[r][c] = z
    # righe compresse: "zona*quanti" separati da virgole, dal sud al nord
    out = []
    for riga in g:
        pezzi, prec, n = [], riga[0], 0
        for v in riga:
            if v == prec:
                n += 1
            else:
                pezzi.append('%d*%d' % (prec, n)); prec, n = v, 1
        pezzi.append('%d*%d' % (prec, n))
        out.append(','.join(pezzi))
    return out


def main():
    nome = ultimo_bollettino()
    print('bollettino', nome, flush=True)
    os.makedirs(USCITA, exist_ok=True)
    oggi = json.loads(scarica(RAW + nome + '_today.json'))
    domani = json.loads(scarica(RAW + nome + '_tomorrow.json'))
    nomi = [f['properties'].get('Nome zona') or '' for f in oggi['features']]
    # zone: si rifanno solo se cambiano (nomi diversi o file mancante)
    percorso_zone = os.path.join(USCITA, 'zone.json')
    try:
        with open(percorso_zone, encoding='utf-8') as f:
            vecchie = json.load(f)
    except (OSError, ValueError):
        vecchie = None
    if not vecchie or vecchie.get('nomi') != nomi:
        print('rifaccio la griglia delle zone', flush=True)
        zone = {'fonte': 'Protezione Civile, bollettino ' + nome, 'passo': PASSO, 'area': AREA, 'nomi': nomi, 'righe': griglia(oggi['features'])}
        with open(percorso_zone, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(zone, f, ensure_ascii=False, separators=(',', ':'))
    d0 = date(int(nome[:4]), int(nome[4:6]), int(nome[6:8]))
    giorni = {}
    for d, gj in ((d0, oggi), (d0 + timedelta(days=1), domani)):
        per_nome = {f['properties'].get('Nome zona'): [livello(f['properties'].get(c)) for c in CAMPI] for f in gj['features']}
        giorni[d.isoformat()] = [per_nome.get(n, [0, 0, 0]) for n in nomi]
    allerte = {'bollettino': nome, 'emesso': '%s-%s-%s %s:%s' % (nome[:4], nome[4:6], nome[6:8], nome[9:11], nome[11:13]),
               'fonte': 'Dipartimento della Protezione Civile, Bollettino di criticità nazionale/allerta (CC BY 4.0)',
               'rischi': ['idrogeologico', 'idraulico', 'temporali'], 'giorni': giorni}
    with open(os.path.join(USCITA, 'allerte.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(allerte, f, ensure_ascii=False, separators=(',', ':'))
    print({d: sum(1 for z in v if max(z) > 0) for d, v in giorni.items()}, 'zone con allerta')


if __name__ == '__main__':
    main()

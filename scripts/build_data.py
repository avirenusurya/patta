"""Build data/ceilings.json and data/ceilings.js from the tables extracted from NPPA's gazette orders.

usage: python3 build_data.py <folder with extracted *.json tables> <output.json>
The .js file holds the same data as a module, so the page, the bridge and the tests load it alike.
Each input file is a list of rows [page, col1, col2, ...] read from the PDF's own table grid.
"""
import json, re, sys
src, out = sys.argv[1:3]
BASE = 'https://nppa.gov.in/storage/uploads/tender/'
ORDERS = {
 'nlem2022': ('S.O. 1575(E)', '2026-03-25', '0fd8be342c35d5a46a13b281cadc5e4f.pdf', 767),
 'nlem2015': ('S.O. 1581(E)', '2026-03-25', '0d883ca9b600c8a13cec452376176fc4.pdf', 138),
 'nlem2011': ('S.O. 1582(E)', '2026-03-25', '99a121ab98c1267e155d9cdbac87a654.pdf', 6),
}
# Rows the PDF grid reader misses because of a merged cell, read by eye from the order.
MANUAL = {'nlem2011': {3: {'m': 'Condoms', 'f': '', 'u': '1 Condom', 'p': 11.65, 'pg': 4}}}
def ws(s): return re.sub(r'\s+', ' ', s or '').strip()
def rows(name):
    return json.load(open(f'{src}/{name}.json'))
items, orders = [], []
for key, (so, date, f, expect) in ORDERS.items():
    orders.append({'id': key, 'so': so, 'date': date, 'url': BASE + f, 'effective': '2026-04-01'})
    seen = {}
    last = None
    for r in rows(key):
        c = [ws(x) for x in r[1:]]
        if len(c) < 5 or re.search(r'[\u0900-\u097F]', ' '.join(c)): continue
        if re.fullmatch(r'\d+\.?', c[0]) and re.fullmatch(r'[\d,]+(\.\d+)?', c[4]):
            n = int(c[0].strip('.'))
            assert n not in seen, (key, 'duplicate', n)
            assert c[1] and c[3], (key, n, c)
            seen[n] = last = {'o': key, 'n': n, 'm': c[1], 'f': c[2], 'u': c[3], 'p': float(c[4].replace(',', '')), 'pg': r[0]}
        elif c[0] == '' and last and any(c[1:4]):   # a row split by a page break
            for k, v in zip('mfu', c[1:4]):
                if v: last[k] = ws(last[k] + ' ' + v)
    for n, r in MANUAL.get(key, {}).items():
        assert n not in seen; seen[n] = {'o': key, 'n': n, **r}
    missing = [i for i in range(1, expect + 1) if i not in seen]
    print(key, 'rows', len(seen), 'expected', expect, 'missing', missing)
    assert not missing
    items += [seen[i] for i in sorted(seen)]
AMEND = json.load(open(f'{src}/amendments.json'))
for a in AMEND:
    orders.append({'id': a['id'], 'so': a['so'], 'date': a['date'], 'url': BASE + a['file'], 'effective': a['date']})
    for x in a['rows']:
        it = next(i for i in items if i['o'] == 'nlem2022' and i['n'] == x['n'])
        key = lambda t: re.sub(r'[^a-z]', '', t.lower())
        assert key(x['name'])[:7] in key(it['m']), (x, it)
        if 'old' in x: assert abs(it['p'] - x['old']) < 0.005, (x, it)
        it['was'], it['p'], it['a'] = it['p'], x['new'], a['id']
        print('amended', it['m'], it['f'], it['was'], '->', it['p'])
# Tidy the wording people read. Spelling slips in the gazette are fixed here; where the wording
# changes by more than spacing, the item keeps the order's own words in "raw".
NAMES = {
    'Acetyl Salicylic Acid': 'Acetylsalicylic acid (Aspirin)',
    'Acetylsalicylic acid': 'Acetylsalicylic acid (Aspirin)',
    '5-aminosalicylic Acid': '5-aminosalicylic acid (Mesalazine/Mesalamine)',
    '5-amino salicylic Acid (Mesalazine/Mesalamine)': '5-aminosalicylic acid (Mesalazine/Mesalamine)',
    'Anti- tetanus immunoglobulin': 'Anti-tetanus immunoglobulin',
    'Anti-D Immunoglobulin': 'Anti-D immunoglobulin',
    'Ascorbic acid (VitaminC)': 'Ascorbic acid (Vitamin C)',
    'Benzoyl Peroxide': 'Benzoyl peroxide',
    'Calcium Carbonate': 'Calcium carbonate',
    'Clomiphenecitrate': 'Clomiphene citrate',
    'Human chorionic gonado tropin': 'Human chorionic gonadotropin',
    'Irinotecan HCltrihydrate': 'Irinotecan HCl trihydrate',
    'Medroxy Progesterone Acetate': 'Medroxyprogesterone acetate',
    'Salicylicacid': 'Salicylic acid',
    'Snake Venom Antiserum': 'Snake venom antiserum',
    'Water for Injection': 'Water for injection',
}
# "(A)" and "(B)" tie each ingredient to its strength. Both columns list them in the same order,
# so the letters are dropped.
LETTER = r'\s*\([A-C]\)\s*'
def tidy_name(m):
    m = NAMES.get(m, m).rstrip('*')
    m = re.sub(LETTER, ' ', m)
    m = re.sub(r'\s*\+\s*', ' + ', m)
    return re.sub(r'\s+([\])])', r'\1', ws(m))
def tidy_form(f):
    f = f.replace('200m g (c)', '200mg (C)')
    f = re.sub(r'\s*\(p\)\s*$', '', f)
    f = re.sub(r'([A-Za-z]{5,})(\d)', r'\1 \2', f)
    f = re.sub(r'(\d)\s*(mg|mcg|g|gm|ml|mL|ML|IU)\b', r'\1 \2', f)
    f = re.sub(r'(\d)(Tablet)', r'\1 \2', f.replace('(A+B)', ''))
    f = re.sub(LETTER, ' ', f)
    f = re.sub(r'\s*\+\s*', ' + ', f)
    return ws(re.sub(r' /', '/', f))
def letters(t): return re.sub(r'[^a-z0-9%.]', '', t.lower())
for it in items:
    m, f = tidy_name(it['m']), tidy_form(it['f'])
    if letters(m) != letters(re.sub(LETTER, '', it['m'])): it['raw'] = it['m']
    it['m'], it['f'] = m, f
text = json.dumps({'orders': orders, 'items': items}, ensure_ascii=False, separators=(',', ':'))
open(out, 'w').write(text + '\n')
open(re.sub(r'\.json$', '.js', out), 'w').write('// Written by scripts/build_data.py from the same rows as ceilings.json. Do not edit by hand.\nexport const CEILINGS = ' + text + ';\n')
print('total', len(items))

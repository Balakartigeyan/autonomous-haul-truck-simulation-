"""Train and score the detector.
  python lidar/evaluate.py train    fit on training roads, choose settings on validation frames
  python lidar/evaluate.py test     score once on roads the detector has never seen
"""
import glob, json, sys, time
from pathlib import Path
import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from detect import BUMPER, CLASSES, NAMES, Detector, candidates, size_rules, window_check

HERE = Path(__file__).parent
DATA = HERE / 'data'
BANDS = [(0, 13), (13, 20), (20, 30), (30, 40), (40, 55)]    # metres ahead of the front bumper


def frames(split, cond, seed):
    m = json.loads((DATA / f'{split}_{cond}_{seed}.json').read_text())
    b = np.fromfile(DATA / f'{split}_{cond}_{seed}.bin', np.float32).reshape(-1, 5).astype(float)
    i = 0
    for f in m['frames']:
        yield b[i:i + f['n']], np.array(f['road']), f
        i += f['n']


def ahead(o):
    return np.hypot(o['x'], o['y']) - BUMPER


def in_view(o):
    """Only 120 deg ahead is simulated, so anything beyond 55 deg to the side is not scored."""
    return abs(np.degrees(np.arctan2(o['y'], o['x'] - 5.4))) < 55


def overlap(c, o):
    """Does this group sit on this true object? Checked in the object's own direction, with a 0.5 m margin."""
    dx, dy = c['x'] - o['x'], c['y'] - o['y']
    if o['cls'] != 'truck':
        return np.hypot(dx, dy) < o['size'] + .6
    f, l = dx * np.cos(o['a']) + dy * np.sin(o['a']), -dx * np.sin(o['a']) + dy * np.cos(o['a'])
    return abs(f) < o['size'] + .8 and abs(l) < (3.8 if o['h'] > 3 else 1) + .8


def match(ds, objs):
    """Nearest group to each true object. Extra pieces with the right name are only counted. With a wrong name they are errors."""
    got, used = {}, {}
    for i, c in enumerate(ds):
        near = [(np.hypot(c['x'] - o['x'], c['y'] - o['y']) / (o['size'] + .5), j) for j, o in enumerate(objs) if overlap(c, o)]
        if near:
            j = min(near)[1]
            used[i] = j
            if j not in got or c['n'] > ds[got[j]]['n']:
                got[j] = i
    return got, used


def training(seeds, conds):
    X, y = [], []
    for s in seeds:
        for c in conds:
            if not (DATA / f'train_{c}_{s}.json').exists():
                continue
            for p, road, f in frames('train', c, s):
                ds = candidates(p, road)
                _, used = match(ds, f['objects'])
                for i, d in enumerate(ds):
                    X.append(d['f'])
                    y.append(CLASSES.index(f['objects'][used[i]]['cls']) if i in used else 0)
    return np.array(X), np.array(y)


def score(run, split, cond, seed, cache=None):
    """Counts by class and distance. An object hidden behind another (under 30 % visible) is left out."""
    R = {'tp': {}, 'n': {}, 'found': {}, 'fp': {}, 'det': {}, 'hidden': 0, 'frames': 0, 'ms': [], 'false': 0, 'extra': 0, 'ahead_err': [], 'nohit': 0}
    add = lambda k, c, b, v=1: R[k].__setitem__((c, b), R[k].get((c, b), 0) + v)
    band = lambda a: next((b for b in BANDS if b[0] <= a < b[1]), None)
    for p, road, f in frames(split, cond, seed):
        t = time.perf_counter()
        ds = run(p, road) if cache is None else run.decide(cache[R['frames']])
        R['ms'].append((time.perf_counter() - t) * 1000)
        R['frames'] += 1
        objs = f['objects']
        got, used = match(ds, objs)
        for j, o in enumerate(objs):
            b, seen = band(ahead(o)), o['hits'] / o['solo'] if o['solo'] else 1
            if not b or not in_view(o):
                continue
            if seen < .3:
                R['hidden'] += 1
                continue
            add('n', o['cls'], b)
            if j in got:
                d = ds[got[j]]
                add('found', o['cls'], b)
                if d['cls'] == o['cls']:
                    add('tp', o['cls'], b)
                R['ahead_err'].append(abs(np.hypot(d['x'], d['y']) - np.hypot(o['x'], o['y'])))
        for i, d in enumerate(ds):
            b = band(np.hypot(d['x'], d['y']) - BUMPER)
            if not b or not in_view(d):
                continue
            j = used.get(i)
            true = objs[j]['cls'] if j is not None else None
            if j is not None and got.get(j) != i and d['cls'] == true:   # an extra piece, correctly named
                R['extra'] += 1
                continue
            add('det', d['cls'], b)
            if true != d['cls']:
                add('fp', d['cls'], b)
            if true is None:
                R['false'] += 1
    return R


def total(R, k, c, lo=0, hi=99):
    return sum(v for (cc, b), v in R[k].items() if cc == c and b[0] >= lo and b[1] <= hi)


def low95(k, n):
    """Lower end of the 95 % Wilson interval: what the test really proves."""
    if not n:
        return float('nan')
    z, p = 1.96, k / n
    return (p + z * z / 2 / n - z * np.sqrt(p * (1 - p) / n + z * z / 4 / n / n)) / (1 + z * z / n)


def baseline(p, road):
    return [{**c, 'cls': k} for c in candidates(p, road, 'plane') if (k := size_rules(c)) != 'other']


pct = lambda k, n: f'{100 * k / n:.0f}%' if n else '-'
WX = ['dry', 'dust', 'heavy', 'rain', 'fog', 'storm']


def ratio(R, k, c, lo=13, hi=30):
    return total(R, k, c, lo, hi), total(R, 'n', c, lo, hi)


# Pass limits, fixed before the test set was opened. Range is 13 to 30 m ahead of the bumper unless stated.
LIMITS = [
    ('dry', 'People found, worst case of the 95 % interval', 'low', .95),
    ('dry', 'People named as people', 'named', .90),
    ('dry', 'Of all "person" calls, share that are people', 'precision', .90),
    ('empty', 'False obstacles per 100 turns, empty dry road', 'false', 2),
    ('heavy', 'People found in heavy dust', 'found', .90),
    ('storm', 'People found in mud, rain and dust together', 'found', .90),
    ('emptydust', 'False obstacles per 100 turns, empty road in heavy dust', 'false', 10),
    ('crouch', 'Crouching people found (never trained on)', 'found', .90),
    ('dog', 'Dogs found as an obstacle (never trained on)', 'dog', .90),
    ('half', 'People found with half the channels dead', 'found', .90),
    ('tilt', 'People found with the LiDAR bent 1.5 deg', 'found', .90),
    ('pose', 'People found with 6 times the position error', 'found', .90),
    ('dirty', 'Blocked window raised by the self-test', 'blocked', .99),
    ('dry', 'Clean window wrongly called blocked', 'clean', .01),
    ('half', 'Dead channels raised by the self-test', 'channels', .99),
    ('dry', 'Slowest 5 % of turns, milliseconds', 'ms', 100),
]


def train():
    conds = WX + ['empty', 'emptydust']
    X, y = training([11, 12, 13], conds)
    print('groups for training:', dict(zip(CLASSES, np.bincount(y).tolist())))
    model = RandomForestClassifier(200, min_samples_leaf=3, max_features=.4, class_weight='balanced_subsample', n_jobs=1, random_state=0).fit(X, y)
    cache = {c: [candidates(p, road) for p, road, _ in frames('train', c, 21)] for c in WX}
    best = None
    for person in (.2, .3, .4):
        for keep in (.4, .5, .6):
            a = n = nm = fp = det = false = fr = 0
            for c in WX:
                r = score(Detector(model, person, keep), 'train', c, 21, cache[c])
                a, n, nm = a + total(r, 'found', 'person', 13, 40), n + total(r, 'n', 'person', 13, 40), nm + total(r, 'tp', 'person', 13, 40)
                fp, det, false, fr = fp + total(r, 'fp', 'person', 13, 40), det + total(r, 'det', 'person', 13, 40), false + r['false'], fr + r['frames']
            print(f'person {person} keep {keep}: found {a / n:.3f} named {nm / n:.3f} person precision {1 - fp / det:.3f} false/100 turns {100 * false / fr:.1f}', flush=True)
            val = 2 * a / n + nm / n - .5 * fp / det - .002 * 100 * false / fr      # a missed person costs most
            if best is None or val > best[0]:
                best = (val, person, keep)
    joblib.dump({'model': model, 'person': best[1], 'keep': best[2]}, HERE / 'model.joblib', compress=3)
    print('chosen: person', best[1], 'keep', best[2])
    print('most useful:', ', '.join(f'{n} {v:.2f}' for v, n in sorted(zip(model.feature_importances_, NAMES), reverse=True)[:7]))


def test():
    m = joblib.load(HERE / 'model.joblib')
    det = Detector(m['model'], m['person'], m['keep'])
    conds = WX + ['crouch', 'dog', 'half', 'tilt', 'pose', 'dirty', 'empty', 'emptydust']
    R = {c: score(det, 'test', c, 900) for c in conds}
    B = {c: score(baseline, 'test', c, 900) for c in WX + ['empty', 'emptydust']}
    checks = {c: [window_check(p, road) for p, road, _ in frames('test', c, 900)] for c in ('dry', 'dirty', 'half', 'heavy', 'storm', 'fog')}
    out = ['## Before and after, 13 to 30 m ahead of the bumper\n', '| Condition | People found: before | after | People named: before | after | Person precision: before | after | False obstacles per 100 turns: before | after |', '|---|---|---|---|---|---|---|---|---|']
    for c in WX + ['empty', 'emptydust']:
        row = [c]
        for k in ('found', 'tp', 'prec', 'false'):
            for r in (B[c], R[c]):
                if k == 'false':
                    row.append(f"{100 * r['false'] / r['frames']:.0f}")
                elif k == 'prec':
                    q = total(r, 'det', 'person', 13, 30)
                    row.append(pct(q - total(r, 'fp', 'person', 13, 30), q))
                else:
                    row.append(pct(*ratio(r, k, 'person')))
        out.append('| ' + ' | '.join(row) + ' |')
    for cls in ('person', 'rock', 'truck'):
        out += [f'\n## {cls.capitalize()}: found as an obstacle, by distance ahead of the bumper (found / true)\n', '| Condition | ' + ' | '.join(f'{a} to {b} m' for a, b in BANDS) + ' |', '|' + '---|' * (len(BANDS) + 1)]
        for c in WX + (['crouch', 'half', 'tilt', 'pose', 'dirty'] if cls == 'person' else []):
            out.append(f'| {c} | ' + ' | '.join(f"{pct(R[c]['found'].get((cls, b), 0), R[c]['n'].get((cls, b), 0))} ({R[c]['found'].get((cls, b), 0)}/{R[c]['n'].get((cls, b), 0)})" for b in BANDS) + ' |')
    out += ['\n## Precision and recall by class, dry, by distance\n', '| Class | Measure | ' + ' | '.join(f'{a} to {b} m' for a, b in BANDS) + ' |', '|' + '---|' * (len(BANDS) + 2)]
    for cls in ('truck', 'person', 'rock'):
        r = R['dry']
        out.append(f'| {cls} | recall | ' + ' | '.join(pct(r['tp'].get((cls, b), 0), r['n'].get((cls, b), 0)) for b in BANDS) + ' |')
        out.append(f'| {cls} | precision | ' + ' | '.join(pct(r['det'].get((cls, b), 0) - r['fp'].get((cls, b), 0), r['det'].get((cls, b), 0)) for b in BANDS) + ' |')
    out += ['\n## Dogs, never trained on\n', ', '.join(f"{a} to {b} m: {R['dog']['found'].get(('animal', (a, b)), 0)}/{R['dog']['n'].get(('animal', (a, b)), 0)}" for a, b in BANDS)]
    out += ['\n## Pass or fail\n', '| Check | Condition | Limit | Result | |', '|---|---|---|---|---|']
    for c, text, kind, lim in LIMITS:
        r = R[c]
        k, n = ratio(r, 'found', 'animal' if kind == 'dog' else 'person')
        up = True
        if kind == 'low':
            v = low95(k, n)
        elif kind in ('found', 'dog'):
            v = k / n
        elif kind == 'named':
            v = ratio(r, 'tp', 'person')[0] / n
        elif kind == 'precision':
            q = total(r, 'det', 'person', 13, 30)
            v = 1 - total(r, 'fp', 'person', 13, 30) / q
        elif kind == 'false':
            v, up = 100 * r['false'] / r['frames'], False
        elif kind == 'blocked':
            truth = [f['dirt'] for _, _, f in frames('test', 'dirty', 900)]
            v = np.mean([any(abs(b - t) < 18 for b in w['blocked']) for w, t in zip(checks['dirty'], truth)])
        elif kind == 'clean':
            v, up = np.mean([bool(w['blocked']) for w in checks['dry']]), False
        elif kind == 'channels':
            v = np.mean([w['channels'] < 100 for w in checks['half']])
        elif kind == 'ms':
            v, up = np.percentile(r['ms'], 95), False
        ok, raw = (v >= lim if up else v <= lim), kind in ('false', 'ms')
        out.append(f"| {text} | {c} | {'at least' if up else 'at most'} {lim if raw else f'{100 * lim:.0f}%'} | {f'{v:.1f}' if raw else f'{100 * v:.1f}%'}{f' ({k} of {n})' if kind in ('low', 'found', 'dog') else ''} | {'pass' if ok else '**FAIL**'} |")
    out += ['\nSelf-test false alarms in bad weather: ' + ', '.join(f"{c} {100 * np.mean([bool(w['blocked']) for w in checks[c]]):.0f}%" for c in ('heavy', 'fog', 'storm')), f"\nHidden behind something else and not scored: {sum(R[c]['hidden'] for c in WX)} objects. Position error of found objects, dry: {np.median(R['dry']['ahead_err']):.2f} m middle, {np.percentile(R['dry']['ahead_err'], 95):.2f} m at 95 %. Extra truck, person or rock boxes on one object, dry: {R['dry']['extra']} in {R['dry']['frames']} turns."]
    (HERE / 'RESULTS.md').write_text('# Test results\n\nMade by `python lidar/evaluate.py test`. Simulated points only, not real-world probabilities.\n\n' + '\n'.join(out) + '\n')
    print('\n'.join(out))


if __name__ == '__main__':
    {'train': train, 'test': test}[sys.argv[1]]()

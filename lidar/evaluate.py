"""Train and score the detector.
  python lidar/evaluate.py train    fit on training roads, choose settings on validation frames
  python lidar/evaluate.py test     score once on roads the detector has never seen
"""
import json, os, sys, time
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')       # small matrices: one thread is faster
from multiprocessing import Pool
from pathlib import Path
import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from detect import BUMPER, CLASSES, NAMES, Detector, Tracker, candidates, far_groups, near_groups, size_rules, window_check

HERE = Path(__file__).parent
DATA = HERE / 'data'
BANDS = [(3, 13), (13, 20), (20, 30), (30, 40), (40, 55)]    # metres ahead of the front bumper


def scenes(split, cond, seed):
    """Yields three turns at a time: [(points, road, movement)], and the truth for each turn."""
    m = json.loads((DATA / f'{split}_{cond}_{seed}.json').read_text())
    b = np.memmap(DATA / f'{split}_{cond}_{seed}.bin', np.float32, 'r').reshape(-1, 6)   # read from disk as needed
    i, turns, truth = 0, [], []
    for f in m['frames']:
        turns.append((np.array(b[i:i + f['n']], float), np.array(f['road']), f['move']))
        truth.append(f)
        i += f['n']
        if len(turns) == 3:
            yield turns, truth
            turns, truth = [], []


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


LABEL = {'truck': 1, 'person': 2, 'rock': 3, 'debris': 4}


def learn(job):
    """Labelled groups from one data set. A quarter of the turns lose half their channels, as a failing LiDAR would."""
    cond, seed = job
    rng, out = np.random.default_rng(seed), {'far': [], 'near': [], 'first': []}
    for turns, truth in scenes('train', cond, seed):
        for k, ((p, road, _), f) in enumerate(zip(turns, truth)):
            if k == 1:
                continue                                    # neighbouring turns are nearly the same
            if rng.random() < .25:
                p = p[(p[:, 5] > 0) | (p[:, 3] % 2 == rng.integers(2))]
            for name, ds in (('far', far_groups(p, road)), ('near', near_groups(p, road))) + ((('first', candidates(p[p[:, 5] == 0], road)),) if cond[:6] != 'debris' else ()):
                _, used = match(ds, f['objects'])
                out[name] += [(d['f'], LABEL[f['objects'][used[i]]['cls']] if i in used else 0) for i, d in enumerate(ds)]
    return out


def seen(o):
    """False when the object is mostly hidden from both the main and the corner LiDARs."""
    share = [h / s for h, s in zip(o['hits'], o['solo']) if s]
    return not share or max(share) >= .3


def score(run, split, cond, seed, cache=None):
    """Counts by class and distance at the last of three turns. Objects hidden behind others are left out."""
    R = {'tp': {}, 'n': {}, 'found': {}, 'fp': {}, 'det': {}, 'hidden': 0, 'frames': 0, 'ms': [], 'false': 0, 'extra': 0, 'ahead_err': [], 'dark': 0}

    def add(k, c, b):
        R[k][(c, b)] = R[k].get((c, b), 0) + 1

    def band(a):
        return next((b for b in BANDS if b[0] <= a < b[1]), None)

    for i, (turns, truth) in enumerate(scenes(split, cond, seed) if cache is None else ((None, t) for _, t in cache)):
        t = time.perf_counter()
        ds = run(turns) if cache is None else run.decide(cache[i][0])
        R['ms'].append((time.perf_counter() - t) * 1000 / 3)
        R['frames'] += 1
        objs = truth[-1]['objects']
        got, used = match(ds, objs)
        for j, o in enumerate(objs):
            b = band(ahead(o))
            if not b or not in_view(o):
                continue
            if not seen(o):
                R['hidden'] += 1
                continue
            add('n', o['cls'], b)
            if j in got:
                d = ds[got[j]]
                add('found', o['cls'], b)
                if d['cls'] == o['cls']:
                    add('tp', o['cls'], b)
                R['ahead_err'].append(abs(np.hypot(d['x'], d['y']) - np.hypot(o['x'], o['y'])))
            elif o['cls'] == 'person' and b[0] in (13, 20) and max(o['got']) < 3:
                R['dark'] += 1
        for i2, d in enumerate(ds):
            b = band(np.hypot(d['x'], d['y']) - BUMPER)
            if not b or not in_view(d):
                continue
            j = used.get(i2)
            true = objs[j]['cls'] if j is not None else None
            if j is not None and got.get(j) != i2 and d['cls'] == true:   # an extra piece, correctly named
                R['extra'] += 1
                continue
            add('det', d['cls'], b)
            if true != d['cls'] and not (d['cls'] == 'unknown' and true):  # "unknown" on a real object is safe, not wrong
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


class First:
    """The first version, run on the last turn of the main LiDAR."""

    def __init__(self, model):
        self.d = Detector(model, .4, .6)

    def __call__(self, turns):
        p, road, _ = turns[-1]
        return self.d(p[p[:, 5] == 0], road)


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
    ('dry', 'NEW: people 3 to 13 m ahead, in the old blind ring', 'ring', .90),
]


MORE = ['debris', 'debrisdust', 'emptydust']


def forest(rows, trees=200):
    X, y = np.array([a for a, _ in rows]), np.array([b for _, b in rows])
    m = RandomForestClassifier(trees, min_samples_leaf=3, max_features=.4, class_weight='balanced_subsample', n_jobs=2, random_state=0).fit(X, y)
    m.n_jobs = 1
    return m, np.bincount(y).tolist()


def prepare(job):
    """Runs the slow part once, so that thresholds can be compared quickly."""
    cond, far, near = job
    t = Tracker(far, near)
    return cond, [(t.join([(t.groups(p, road), move) for p, road, move in turns]), truth) for turns, truth in scenes('train', cond, 51)]


def train():
    with Pool(2) as pool:
        parts = pool.map(learn, [(c, 41) for c in WX + MORE + ['empty']], 1)
    models = {}
    for k in ('far', 'near', 'first'):
        models[k], n = forest([row for p in parts for row in p[k]])
        print(k, 'groups for training:', dict(zip(CLASSES, n)), flush=True)
    with Pool(2) as pool:
        cache = dict(pool.map(prepare, [(c, models['far'], models['near']) for c in WX + MORE], 1))
    best = None
    for person in (.25, .35, .45):
        for keep in (.35, .45, .55, .65):
            T, dust = np.zeros(6), 0
            for c in WX + MORE:
                r = score(Tracker(None, None, person, keep), 'train', c, 51, cache[c])
                T += [total(r, 'found', 'person', 3, 40), total(r, 'n', 'person', 3, 40), total(r, 'fp', 'person', 3, 40), total(r, 'det', 'person', 3, 40), total(r, 'found', 'debris', 3, 40), total(r, 'n', 'debris', 3, 40)]
                dust += 100 * r['false'] / r['frames'] if c == 'emptydust' else 0
            print(f'person {person} keep {keep}: people found {T[0] / T[1]:.3f} person precision {1 - T[2] / T[3]:.3f} odd objects found {T[4] / T[5]:.3f} false/100 on empty dusty road {dust:.1f}', flush=True)
            val = 2 * T[0] / T[1] + T[4] / T[5] - .5 * T[2] / T[3] - .004 * dust          # a missed person costs most
            if best is None or val > best[0]:
                best = (val, person, keep)
    joblib.dump({**models, 'person': best[1], 'keep': best[2]}, HERE / 'model.joblib', compress=3)
    print('chosen: person', best[1], 'keep', best[2])
    N = NAMES + ['through', 'through_x_fill']
    print('most useful, far:', ', '.join(f'{n} {v:.2f}' for v, n in sorted(zip(models['far'].feature_importances_, N), reverse=True)[:7]))


def run_test(job):
    cond, m = job
    first = score(First(m['first']), 'test', cond, 1900) if cond in WX + ['empty', 'emptydust', 'half', 'dog', 'crouch'] else None
    checks = []
    if cond in ('dry', 'dirty', 'half', 'heavy', 'storm', 'fog'):
        for turns, truth in scenes('test', cond, 1900):
            p, road, _ = turns[-1]
            checks.append((window_check(p[p[:, 5] == 0], road), truth[-1].get('dirt')))
    return cond, score(Tracker(m['far'], m['near'], m['person'], m['keep']), 'test', cond, 1900), first, checks


def test():
    m = joblib.load(HERE / 'model.joblib')
    conds = WX + ['crouch', 'dog', 'half', 'tilt', 'pose', 'dirty', 'empty', 'emptydust']
    R, B, checks = {}, {}, {}
    with Pool(1) as pool:                                  # one at a time, so the timing is fair
        for c, r, b, w in pool.imap_unordered(run_test, [(c, m) for c in conds]):
            R[c], B[c], checks[c] = r, b, w
    out = ['## First version and final version, 13 to 30 m ahead of the bumper\n', '| Condition | People found: first | final | People named: first | final | Person precision: first | final | False obstacles per 100 turns: first | final |', '|---|---|---|---|---|---|---|---|---|']
    for c in WX + ['crouch', 'half', 'empty', 'emptydust']:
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
    out += ['\n## Dogs, never trained on, final version\n', ', '.join(f"{a} to {b} m: {R['dog']['found'].get(('animal', (a, b)), 0)}/{R['dog']['n'].get(('animal', (a, b)), 0)}" for a, b in BANDS)]
    out += ['\n## Pass or fail\n', '| Check | Condition | Limit | Result | |', '|---|---|---|---|---|']
    for c, text, kind, lim in LIMITS:
        r = R[c]
        k, n = ratio(r, 'found', 'animal' if kind == 'dog' else 'person', *((3, 13) if kind == 'ring' else (13, 30)))
        up = True
        if kind == 'low':
            v = low95(k, n)
        elif kind in ('found', 'dog', 'ring'):
            v = k / n
        elif kind == 'named':
            v = ratio(r, 'tp', 'person')[0] / n
        elif kind == 'precision':
            q = total(r, 'det', 'person', 13, 30)
            v = 1 - total(r, 'fp', 'person', 13, 30) / q
        elif kind == 'false':
            v, up = 100 * r['false'] / r['frames'], False
        elif kind == 'blocked':
            v = np.mean([any(abs(b - t) < 18 for b in w['blocked']) for w, t in checks['dirty']])
        elif kind == 'clean':
            v, up = np.mean([bool(w['blocked']) for w, _ in checks['dry']]), False
        elif kind == 'channels':
            v = np.mean([w['channels'] < 100 for w, _ in checks['half']])
        elif kind == 'ms':
            v, up = np.percentile(r['ms'], 95), False
        ok, raw = (v >= lim if up else v <= lim), kind in ('false', 'ms')
        out.append(f"| {text} | {c} | {'at least' if up else 'at most'} {lim if raw else f'{100 * lim:.0f}%'} | {f'{v:.1f}' if raw else f'{100 * v:.1f}%'}{f' ({k} of {n})' if kind in ('low', 'found', 'dog', 'ring') else ''} | {'pass' if ok else '**FAIL**'} |")
    out += ['\nSelf-test false alarms in bad weather: ' + ', '.join(f"{c} {100 * np.mean([bool(w['blocked']) for w, _ in checks[c]]):.0f}%" for c in ('heavy', 'fog', 'storm')), f"\nHidden behind something else and not scored: {sum(R[c]['hidden'] for c in WX)} objects. Position error of found objects, dry: {np.median(R['dry']['ahead_err']):.2f} m middle, {np.percentile(R['dry']['ahead_err'], 95):.2f} m at 95 %. Extra truck, person or rock boxes on one object, dry: {R['dry']['extra']} in {R['dry']['frames']} scenes. Dry misses at 13 to 30 m with fewer than 3 returns: {R['dry']['dark']}."]
    (HERE / 'RESULTS.md').write_text('# Test results\n\nMade by `python lidar/evaluate.py test`. Simulated points only, not real-world probabilities.\n\n' + '\n'.join(out) + '\n')
    print('\n'.join(out))


if __name__ == '__main__':
    {'train': train, 'test': test}[sys.argv[1]]()

"""Find trucks, people and rocks in one turn of raw LiDAR points.

Steps: road crop -> remove ground -> group points -> measure each group -> name it.
Nothing here reads the true labels. Units: metres, truck frame (X forward, Y left, Z up).
"""
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

LIDAR = np.array([5.4, 0.0, 7.4])   # main LiDAR position on the truck
BUMPER = 6.5                        # front bumper
STEP = np.radians(360 / 1024)       # angle between beams, both ways (45 deg / 128 is the same)
HALF_ROAD = 12.8                    # the berm starts at 14 m
CLASSES = ['other', 'truck', 'person', 'rock']


def road_offset(p, road):
    """Sideways distance from the mapped centre line, and distance along it."""
    a, b = road[:-1], road[1:]
    d = b - a
    L = np.hypot(d[:, 0], d[:, 1])
    u = d / L[:, None]
    best, side, along = np.full(len(p), 1e9), np.zeros(len(p)), np.zeros(len(p))
    run = np.r_[0, np.cumsum(L)]
    for i in range(len(a)):
        r = p[:, :2] - a[i]
        t = np.clip(r @ u[i], 0, L[i])
        q = np.hypot(r[:, 0] - t * u[i, 0], r[:, 1] - t * u[i, 1])
        m = q < best
        best[m], along[m] = q[m], run[i] + t[m]
        side[m] = (u[i, 0] * r[m, 1] - u[i, 1] * r[m, 0])
    return np.where(side >= 0, best, -best), along


def plane_ground(p):
    """BASELINE: one flat plane for the whole road, fitted by RANSAC with a fixed seed."""
    rng, best, keep = np.random.default_rng(0), -1, None
    for _ in range(80):
        q = p[rng.choice(len(p), 3, replace=False), :3]
        n = np.cross(q[1] - q[0], q[2] - q[0])
        k = np.linalg.norm(n)
        if k < 1e-6 or abs(n[2]) / k < .8:
            continue
        n = n / k
        h = (p[:, :3] - q[0]) @ n * np.sign(n[2])
        c = (np.abs(h) < .2).sum()
        if c > best:
            best, keep = c, h
    return keep


def lone(p, need=2):
    """Points with almost no neighbours: usually dust, rain or a stray return."""
    lim = np.clip(3 * np.linalg.norm(p[:, :3] - LIDAR, axis=1) * STEP, .4, 1.5)
    d = cKDTree(p[:, :3] * [.35, 1, 1]).query(p[:, :3] * [.35, 1, 1], k=need + 1)[0][:, -1]
    return d > lim


def road_ground(p, side, along):
    """Height above a ground surface that may bend: low points per strip of road, then a robust smooth fit."""
    s, d = along / 100, side / 14
    A = np.stack([np.ones_like(s), s, d, s**2, d * s, d**2, s**3, s**4], 1)
    cell = (along // 3).astype(int) * 8 + ((side + 14) // 3.5).astype(int)
    order = np.lexsort((p[:, 2], cell))
    cs = cell[order]
    start = np.r_[0, np.flatnonzero(np.diff(cs)) + 1]
    n = np.diff(np.r_[start, len(cs)])
    ok = n >= 4
    low = order[(start + (n * .2).astype(int))[ok]]        # 20th percentile height in each cell
    if len(low) < 12:
        return p[:, 2] - np.median(p[:, 2])
    z, rng, best, r = p[low, 2], np.random.default_rng(0), -1, None
    B = A[low][:, :4]                                       # first guess: the gentle surface most cells agree on
    for _ in range(150):
        q = rng.choice(len(low), 4, replace=False)
        try:
            c = np.linalg.solve(B[q], z[q])
        except np.linalg.LinAlgError:
            continue
        if abs(c[3]) > 14 or abs(c[2]) > 2.5:              # steeper bends than any haul road
            continue
        e = z - B @ c
        k = (np.abs(e) < .25).sum()
        if k > best:
            best, r = k, e
    if r is None:
        r = z - np.median(z)
    stiff = np.diag([0, 0, .05, .1, .3, .3, .3, .3])         # keeps the fit calm where there is little data
    c = np.zeros(8)
    for tol in (.4, .25, .15, .1, .08, .08, .08):
        w = np.where(r > 0, 1 / (1 + (r / tol)**2), 1 / (1 + (r / (2 * tol))**2))
        c = np.linalg.lstsq(np.r_[A[low] * w[:, None], stiff], np.r_[z * w, np.zeros(8)], rcond=None)[0]
        r = z - A[low] @ c
    h = p[:, 2] - A @ c
    # small local correction for ruts: median of what is left, on cells that look like ground
    near = np.abs(h) < .25
    if near.sum() > 50:
        g = p[near]
        t = cKDTree(g[:, :2])
        dist, idx = t.query(p[:, :2], k=12, distance_upper_bound=2.5)
        pad = np.r_[h[near], np.nan]
        v = np.sort(pad[np.minimum(idx, near.sum())], 1)       # missing neighbours sort to the end
        k = np.isfinite(v).sum(1)
        loc = np.where(k > 0, v[np.arange(len(v)), np.maximum(k - 1, 0) // 2], np.nan)
        h = h - np.where(np.isfinite(loc), np.clip(loc, -.2, .2), 0)
    return h


def group(p, scale=2.6):
    """Join points whose gap is small for their distance. Far beams are further apart, so the limit grows."""
    if not len(p):
        return np.zeros(0, int)
    r = np.linalg.norm(p[:, :3] - LIDAR, axis=1)
    lim = np.clip(scale * r * STEP, .35, 1.0)
    q = p[:, :3] * [1, 1, .6]                               # allow taller gaps: missing channels
    pair = cKDTree(q).query_pairs(1.0, output_type='ndarray')
    if len(pair):
        d = np.linalg.norm(q[pair[:, 0]] - q[pair[:, 1]], axis=1)
        pair = pair[d < np.minimum(lim[pair[:, 0]], lim[pair[:, 1]])]
    g = coo_matrix((np.ones(len(pair)), (pair[:, 0], pair[:, 1])), shape=(len(p), len(p)))
    return connected_components(g, directed=False)[1]


def measure(c, h, side):
    """Numbers that describe one group. All are independent of where on the road it stands."""
    xy = c[:, :2] - c[:, :2].mean(0)
    w, v = np.linalg.eigh(xy.T @ xy / len(c) + 1e-6 * np.eye(2))
    e = xy @ v
    long, short = np.ptp(e[:, 1]), np.ptp(e[:, 0])
    r = np.linalg.norm(c[:, :3].mean(0) - LIDAR)
    top, low = h.max(), h.min()
    fill = len(c) / max(1., (max(long, .1) / (r * STEP) + 1) * (max(top - low, .1) / (r * STEP) + 1))
    chan, col = len(np.unique(c[:, 3])), len(np.unique(c[:, 4]))
    third = np.histogram(h, 3, (low, top + 1e-3))[0] / len(c)
    up = h > low + .5 * (top - low)
    return [len(c), len(c) * (r / 30)**2, r, long, short, top, low, top - low, (top - low) / (long + .2), short / (long + .1),
            fill, chan, col, chan / max(col, 1), *third, h.std(), np.ptp(e[up, 1]) if up.any() else 0,
            np.sqrt(w[0]), np.sqrt(w[1]), abs(side)]


NAMES = 'points points_at_30m distance long short top low height slim round fill channels columns tall_ratio low_third mid_third top_third height_sd top_width sd_short sd_long side'.split()


def candidates(p, road, method='road', scale=2.6, cut=.22):
    side, along = road_offset(p, road)
    m = (np.abs(side) < HALF_ROAD) & (p[:, 0] > BUMPER) & (along > .1) & (along < 114)
    p, side, along = p[m], side[m], along[m]
    if len(p) < 30:
        return []
    if method != 'plane':
        k = ~lone(p)
        p, side, along = p[k], side[k], along[k]
        if len(p) < 30:
            return []
    h = plane_ground(p) if method == 'plane' else road_ground(p, side, along)
    m = (h > (.3 if method == 'plane' else cut)) & (h < 9)
    p, side, h = p[m], side[m], h[m]
    lab, out = group(p, scale), []
    order = np.argsort(lab, kind='stable')
    for idx in np.split(order, np.flatnonzero(np.diff(lab[order])) + 1) if len(order) else []:
        if len(idx) < 3:
            continue
        c = p[idx]
        lo, hi = c[:, :3].min(0), c[:, :3].max(0)
        out.append({'x': (lo[0] + hi[0]) / 2, 'y': (lo[1] + hi[1]) / 2, 'lo': lo, 'hi': hi, 'n': len(idx), 'f': measure(c, h[idx], side[idx].mean())})
    return out


def size_rules(c):
    """BASELINE names: simple size limits."""
    f = dict(zip(NAMES, c['f']))
    if f['long'] > 2.5 and f['top'] > 1.3:
        return 'truck'
    if .8 < f['top'] < 2.1 and f['long'] < 1.0:
        return 'person'
    if f['top'] < 2.2 and f['long'] < 2.5:
        return 'rock'
    return 'other'


def join_trucks(ds, gap=1.5, longest=15):
    """A big truck breaks into several groups. Join truck pieces only: a person beside a truck must stay separate."""
    t, rest = [d for d in ds if d['cls'] == 'truck'], [d for d in ds if d['cls'] != 'truck']
    t.sort(key=lambda d: -d['n'])
    done = []
    while t:
        a, grew = t.pop(0), True
        while grew:
            grew = False
            for b in t:
                lo, hi = np.minimum(a['lo'], b['lo']), np.maximum(a['hi'], b['hi'])
                apart = np.maximum(0, np.maximum(a['lo'], b['lo']) - np.minimum(a['hi'], b['hi']))[:2]
                if np.hypot(*apart) < gap and np.hypot(*(hi - lo)[:2]) < longest:
                    a = {**a, 'lo': lo, 'hi': hi, 'n': a['n'] + b['n'], 'x': (lo[0] + hi[0]) / 2, 'y': (lo[1] + hi[1]) / 2, 'p': max(a['p'], b['p'])}
                    t = [q for q in t if q is not b]
                    grew = True
                    break
        done.append(a)
    return done + rest


class Detector:
    """People are the costly miss, so a group is called a person at a lower probability than the other classes."""

    def __init__(self, model=None, person=.35, keep=.5):
        self.model, self.person, self.keep = model, person, keep

    def __call__(self, p, road):
        return self.decide(candidates(p, road))

    def decide(self, cs):
        if not cs:
            return []
        out = []
        for c, q in zip(cs, self.model.predict_proba(np.array([c['f'] for c in cs]))):
            if q[2] >= self.person:
                k = 2
            elif 1 - q[0] >= self.keep:
                k = 1 + int(np.argmax(q[1:]))
            else:
                continue
            out.append({**c, 'cls': CLASSES[k], 'p': float(q[k]), 'obstacle': float(1 - q[0])})
        return join_trucks(out)


def window_check(p, road, columns=341, sector=16):
    """Self-test. Each 5.6 deg sector must return ground points. Too few means a dirty or blocked window."""
    near = (p[:, 0] > 14) & (p[:, 0] < 45)
    n = np.histogram(p[near, 4], np.arange(0, columns + sector, sector))[0]
    mid = np.median(n)
    bad = np.flatnonzero(n[2:-2] < .25 * mid) + 2
    chan = len(np.unique(p[:, 3]))
    return {'blocked': [round(((b + .5) * sector - columns / 2) * 360 / 1024, 1) for b in bad], 'channels': chan, 'points': int(mid)}

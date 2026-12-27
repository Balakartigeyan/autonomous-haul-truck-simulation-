"""Draws the last of three test turns from above, with the boxes the detector found. python lidar/picture.py out.png"""
import sys
import joblib, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from evaluate import HERE, ahead, scenes
from detect import Tracker
m = joblib.load(HERE / 'model.joblib')
det = Tracker(m['far'], m['near'], m['person'], m['keep'])
COL = {'truck': '#ffb21a', 'person': '#ff4f3d', 'rock': '#5aa9ff', 'unknown': '#d58bff'}
fig, axes = plt.subplots(1, 2, figsize=(11, 7.2), facecolor='#1b0f0b')
for ax, cond, name in zip(axes, ('heavy', 'dog'), ('Heavy dust', 'Two dogs, never trained on')):
    turns, truth = next(q for q in scenes('test', cond, 1900) if len(q[1][-1]['objects']) == 5 and all(4 < ahead(o) < 48 and max(o['got']) > 5 for o in q[1][-1]['objects']))
    p, f = turns[-1][0], truth[-1]
    ax.scatter(-p[:, 1], p[:, 0], s=1.3, c='#e0bda6', alpha=.8, lw=0)
    for d in det(turns):
        lo, hi = d['lo'] - .3, d['hi'] + .3
        ax.add_patch(plt.Rectangle((-hi[1], lo[0]), hi[1] - lo[1], hi[0] - lo[0], fill=False, ec=COL[d['cls']], lw=2))
        ax.text(-lo[1] + .5, hi[0], d['cls'], color=COL[d['cls']], fontsize=12, weight='bold')
    for o in f['objects']:
        ax.plot(-o['y'], o['x'], '+', c='white', ms=9, mew=1.6)
    ax.set(xlim=(-22, 22), ylim=(5, 62), facecolor='#1b0f0b', aspect='equal', xticks=[], ylabel='metres ahead of truck centre')
    ax.set_title(name, color='white', fontsize=14, loc='left')
    ax.tick_params(colors='white')
    ax.yaxis.label.set_color('white')
fig.text(.5, .02, 'White cross: true object. Box: what the detector found from raw points.', color='white', ha='center', fontsize=12)
fig.savefig(sys.argv[1], dpi=110, bbox_inches='tight', facecolor=fig.get_facecolor())

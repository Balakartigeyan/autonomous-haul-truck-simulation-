"""Draws one test turn from above, with the boxes the detector found. python lidar/picture.py out.png"""
import sys
import joblib, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from evaluate import HERE, ahead, frames
from detect import Detector
m = joblib.load(HERE / 'model.joblib')
det = Detector(m['model'], m['person'], m['keep'])
COL = {'truck': '#ffb21a', 'person': '#ff4f3d', 'rock': '#5aa9ff'}
fig, axes = plt.subplots(1, 2, figsize=(11, 7.2), facecolor='#1b0f0b')
for ax, cond, name in zip(axes, ('dry', 'heavy'), ('Dry', 'Heavy dust, another place')):
    p, road, f = next(q for q in frames('test', cond, 900) if len(q[2]['objects']) == 5 and all(14 < ahead(o) < 48 and o['hits'] > 5 for o in q[2]['objects']))
    ax.scatter(-p[:, 1], p[:, 0], s=1.3, c='#e0bda6', alpha=.8, lw=0)
    for d in det(p, road):
        lo, hi = d['lo'] - .3, d['hi'] + .3
        ax.add_patch(plt.Rectangle((-hi[1], lo[0]), hi[1] - lo[1], hi[0] - lo[0], fill=False, ec=COL[d['cls']], lw=2))
        ax.text(-lo[1] + .5, hi[0], d['cls'], color=COL[d['cls']], fontsize=12, weight='bold')
    for o in f['objects']:
        ax.plot(-o['y'], o['x'], '+', c='white', ms=9, mew=1.6)
    ax.set(xlim=(-22, 22), ylim=(5, 66), facecolor='#1b0f0b', aspect='equal', xticks=[], ylabel='metres ahead of truck centre')
    ax.set_title(name, color='white', fontsize=14, loc='left')
    ax.tick_params(colors='white')
    ax.yaxis.label.set_color('white')
fig.text(.5, .02, 'White cross: true object. Box: what the detector found from raw points.', color='white', ha='center', fontsize=12)
fig.savefig(sys.argv[1], dpi=110, bbox_inches='tight', facecolor=fig.get_facecolor())

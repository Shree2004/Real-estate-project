"""
Makes up the city round the site and writes it as the small file the Location panel draws
(apps/web/public/assets/map/map.json): a tongue of land between a bay and a harbour, its roads by
class, two metro lines, parks, and for every place on the list the way there by road.

    python -P tools/map/imagine.py [--look picture.png]

Nothing in it is taken from a real map: every line comes from the sums below, and the names are
invented (they are the ones in packages/shared/src/mock/kingHeights.ts). The same file comes out
each time.

Coordinates are metres east (x) and south (y) of the site, whole numbers.
"""
import heapq
import json
import math
import os
import random
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "apps", "web", "public", "assets", "map")
rnd = random.Random(29)

# Where each place stands, about: it moves to the nearest crossing.
PLACES = {
    "Banyan Avenue": (1350, -420),
    "Old Loom Metro": (-900, -1500),
    "Blue Heron Hospital": (1900, -2500),
    "Paper Kite School": (-1500, -4300),
    "Harbour Quarter": (4600, -4900),
    "Lantern Arcade": (900, -7000),
    "Cloudport Airport": (2700, -13000),
}
NAMES = [{"text": "Moonlit Bay", "at": [-8150, -11600]}, {"text": "Old Harbour", "at": [12100, -3900]}]
# km/h by class: motorway, main, secondary, tertiary, street. Only to choose sensible ways.
SPEED = [70, 45, 34, 26, 16]
NORTH, SOUTH = -25000, 5200


def smooth(a, b, t):
    t = min(1.0, max(0.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- the land
def west(y):
    x = -2700 + 620 * math.sin(y / 2300 + 0.9) + 230 * math.sin(y / 870 + 2) + 70 * math.sin(y / 310)
    x += -2600 * smooth(-3000, -17000, y)
    return x + 900 * smooth(1500, 6500, y)


def east(y):
    x = 6300 + 800 * math.sin(y / 2900 + 2.2) + 260 * math.sin(y / 940) + 80 * math.sin(y / 270 + 1)
    x += 3300 * smooth(-5000, -18000, y)
    return x - 2600 * smooth(500, 6500, y)


# ---------------------------------------------------------------- its grid: avenues along, roads across
COLS = 11
rows = [SOUTH]
while rows[-1] > NORTH:
    rows.append(rows[-1] - rnd.uniform(620, 1640))
share = [0.0]
for _ in range(COLS - 1):
    share.append(share[-1] + rnd.uniform(0.55, 1.5))
share = [s / share[-1] for s in share]


def bend(x, y):
    """Slow waves, so that nothing runs quite straight."""
    return (x + 260 * math.sin(y / 1900 + x / 5200) + 120 * math.sin(y / 760 + 1.3), y + 340 * math.sin(x / 2500 + y / 8000 + 0.6) + 110 * math.sin(x / 900))


node = {}
for j, y in enumerate(rows):
    for i, s in enumerate(share):
        px, py = bend(0, y)
        w, e = west(y) + 170, east(y) - 170
        x = w + (e - w) * s
        if 0 < i < COLS - 1:
            x += rnd.uniform(-190, 190)
            _, yy = bend(x, y)
            yy += rnd.uniform(-200, 200)
        else:
            yy = bend(x, y)[1]
            x = (west(yy) + 170) if i == 0 else (east(yy) - 170)
        node[i, j] = (x, yy)


def spline(p, q, r, s, t):
    """A smooth line through q and r."""
    f = lambda a, b, c, d: 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
    return (f(p[0], q[0], r[0], s[0]), f(p[1], q[1], r[1], s[1]))


ROWS = len(rows)


def edge(a, b):
    """The road from one crossing to the next, as a function of 0 to 1."""
    (i, j), (k, l) = a, b
    before = node.get((2 * i - k, 2 * j - l), node[a])
    after = node.get((2 * k - i, 2 * l - j), node[b])
    return lambda t: spline(before, node[a], node[b], after, t)


# Classes: a coast road and an eastern expressway, main avenues between, and main roads across.
def avenue(i):
    return 0 if i == 8 else 1 if i in (0, 3, 6, 10) else 2


def across(j):
    return 0 if j == 11 else 1 if j % 4 == 1 else 2


# ---------------------------------------------------------------- roads, and the ways they join
roads = defaultdict(list)
graph = defaultdict(dict)
key = lambda p: (round(p[0], 1), round(p[1], 1))


def road(kind, pts):
    roads[kind].append(pts)
    for a, b in zip(pts, pts[1:]):
        a, b = key(a), key(b)
        if a == b:
            continue
        d = math.dist(a, b) / (SPEED[kind] / 3.6)
        graph[a][b] = min(d, graph[a].get(b, 1e18))
        graph[b][a] = graph[a][b]


# Parks and open ground take the place of some blocks.
PARKS = {(2, 5), (7, 8), (4, 10), (5, 10), (1, 13), (8, 14), (9, 14), (8, 15), (9, 15), (3, 17), (6, 19), (2, 20), (9, 3)}
port = min(((i, j) for i in range(COLS - 1) for j in range(ROWS - 1)), key=lambda q: math.dist(node[q], PLACES["Cloudport Airport"]))
OPEN = {port, (port[0], port[1] + 1)}
wood = []
splits = defaultdict(set)  # points of the big roads where small ones meet them
cells = []
for j in range(ROWS - 1):
    for i in range(COLS - 1):
        a, b, c, d = (i, j), (i + 1, j), (i, j + 1), (i + 1, j + 1)
        s0, s1, w0, e0 = edge(a, b), edge(c, d), edge(a, c), edge(b, d)
        A, B, C, D = node[a], node[b], node[c], node[d]

        def at(u, v, s0=s0, s1=s1, w0=w0, e0=e0, A=A, B=B, C=C, D=D):
            p, q, r, t = s0(u), s1(u), w0(v), e0(v)
            return tuple((1 - v) * p[n] + v * q[n] + (1 - u) * r[n] + u * t[n] - ((1 - u) * (1 - v) * A[n] + u * (1 - v) * B[n] + (1 - u) * v * C[n] + u * v * D[n]) for n in (0, 1))

        if (i, j) in PARKS:
            ring = [(u, 0.09) for u in (0.09, 0.3, 0.5, 0.7, 0.91)] + [(0.91, v) for v in (0.3, 0.5, 0.7)] + [(u, 0.91) for u in (0.91, 0.7, 0.5, 0.3, 0.09)] + [(0.09, v) for v in (0.7, 0.5, 0.3)]
            wood.append([at(u, v) for u, v in ring])
            continue
        if (i, j) in OPEN:
            continue
        mid = at(0.5, 0.5)
        near = math.hypot(*mid) < 4200
        nu, nv = (max(2, round(math.dist(A, B) / rnd.uniform(170, 260))), max(2, round(math.dist(A, C) / rnd.uniform(170, 260)))) if near else (rnd.choice([2, 2, 3]), rnd.choice([2, 2, 3]))
        cells.append((a, b, c, d, at, nu, nv, near))
        for n in range(1, nu):
            splits[a, b].add(n / nu)
            splits[c, d].add(n / nu)
        for n in range(1, nv):
            splits[a, c].add(n / nv)
            splits[b, d].add(n / nv)

FINE = [k / 8 for k in range(9)]
for j in range(ROWS):
    for i in range(COLS):
        for b, kind in (((i + 1, j), across(j)), ((i, j + 1), avenue(i))):
            if b not in node:
                continue
            f = edge((i, j), b)
            road(kind, [f(t) for t in sorted(set(FINE) | splits[(i, j), b])])

for a, b, c, d, at, nu, nv, near in cells:
    # One street of each block may stop short, so that no two blocks are alike.
    for n in range(1, nu):
        u = n / nu
        steps = [m / nv for m in range(nv + 1)]
        if near and nv > 3 and rnd.random() < 0.3:
            steps = steps[: rnd.randint(2, nv - 1) + 1] if rnd.random() < 0.5 else steps[rnd.randint(1, nv - 2):]
        road(3 if n == nu // 2 else 4, [at(u, v) for v in steps])
    for n in range(1, nv):
        v = n / nv
        steps = [m / nu for m in range(nu + 1)]
        if near and nu > 3 and rnd.random() < 0.3:
            steps = steps[: rnd.randint(2, nu - 1) + 1] if rnd.random() < 0.5 else steps[rnd.randint(1, nu - 2):]
        road(3 if n == nv // 2 else 4, [at(u, v) for u in steps])


# ---------------------------------------------------------------- bridges: one over the bay, one over the harbour
def bridge(points):
    P = [points[0], *points, points[-1]]
    line = [spline(P[k - 1], P[k], P[k + 1], P[k + 2], t / 10) for k in range(1, len(P) - 2) for t in range(10)] + [points[-1]]
    road(0, line)


coast = lambda y: min((node[0, j] for j in range(ROWS)), key=lambda p: abs(p[1] - y))
quay = lambda y: min((node[COLS - 1, j] for j in range(ROWS)), key=lambda p: abs(p[1] - y))
s, n = coast(1300), coast(-8600)
bridge([s, (s[0] - 1300, s[1] - 900), (-5000, -2200), (-5500, -5000), (n[0] - 1200, n[1] + 1300), n])
q = quay(-6800)
bridge([q, (q[0] + 2500, q[1] - 300), (q[0] + 7000, q[1] - 1500), (22000, -10500), (40000, -11500), (75000, -9000)])

# ---------------------------------------------------------------- the site stands at a crossing near the middle
home = min((p for p in graph if len(graph[p]) > 2), key=lambda p: math.dist(p, (0, 0)))
move = lambda p: (p[0] - home[0] + 55, p[1] - home[1] + 35)


def simplify(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    dx, dy = x1 - x0, y1 - y0
    L = math.hypot(dx, dy)
    far, at = 0.0, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs(dy * (x - x0) - dx * (y - y0)) / L if L else math.hypot(x - x0, y - y0)
        if d > far:
            far, at = d, i
    if far <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[: at + 1], tol)[:-1] + simplify(pts[at:], tol)


flat = lambda pts: [round(n) for p in pts for n in p]


def merged(lines):
    """Ends that meet are joined up where the road goes straight on, so that the lines are few and long."""
    ends = defaultdict(list)
    for i, l in enumerate(lines):
        ends[key(l[0])].append(i)
        ends[key(l[-1])].append(i)
    used, out = set(), []
    for i in range(len(lines)):
        if i in used:
            continue
        used.add(i)
        l = list(lines[i])
        for _ in range(2):
            while True:
                a = math.atan2(l[-1][1] - l[-2][1], l[-1][0] - l[-2][0])
                best = None
                for j in ends[key(l[-1])]:
                    if j in used:
                        continue
                    m = lines[j] if key(lines[j][0]) == key(l[-1]) else lines[j][::-1]
                    off = abs((math.atan2(m[1][1] - m[0][1], m[1][0] - m[0][0]) - a + math.pi) % (2 * math.pi) - math.pi)
                    if off < 0.6 and (best is None or off < best[0]):
                        best = (off, j, m)
                if not best:
                    break
                used.add(best[1])
                l += best[2][1:]
            l.reverse()
        out.append(l)
    return out


def quickest(goal):
    a, best, back, heap = home, {home: 0.0}, {}, [(0.0, home)]
    while heap:
        d, i = heapq.heappop(heap)
        if i == goal:
            path = [i]
            while path[-1] in back:
                path.append(back[path[-1]])
            return d, path[::-1]
        if d > best[i]:
            continue
        for j, w in graph[i].items():
            if d + w < best.get(j, 1e18):
                best[j], back[j] = d + w, i
                heapq.heappush(heap, (d + w, j))
    raise SystemExit("no way there")


# The coast, from the southern tip up either side.
foot = SOUTH + 650
mid, half = (west(foot) + east(foot)) / 2, (east(foot) - west(foot)) / 2
cap = lambda side: [(mid + side * half * math.sin(t / 14 * math.pi / 2) ** 0.9, foot + 1150 * math.cos(t / 14 * math.pi / 2) + 90 * math.sin(t * 1.7)) for t in range(14)]
shore_w = cap(-1) + [(west(y), y) for y in range(int(foot), NORTH - 9000, -90)]
shore_e = cap(1) + [(east(y), y) for y in range(int(foot), NORTH - 9000, -90)]
sea = [move(p) for p in simplify(shore_w, 9)]
harbour = [move(p) for p in simplify(shore_e, 9)]
tidy = {0: 5, 1: 5, 2: 6, 3: 6, 4: 5}
metro = [
    [(-1500, 4300), (-1150, 1900), (-620, 300), (-900, -1500), (-300, -3300), (700, -5200), (900, -7000), (1300, -9400), (2500, -11300), (2700, -13000), (3300, -16500), (3000, -21000)],
    [(-1900, -4700), (-300, -4500), (1900, -4100), (3400, -4500), (4600, -4900), (5100, -6700), (4300, -9100), (4800, -12000), (6500, -16000)],
]


def line(points):
    P = [points[0], *points, points[-1]]
    return [spline(P[k - 1], P[k], P[k + 1], P[k + 2], t / 8) for k in range(1, len(P) - 2) for t in range(8)] + [points[-1]]


data = {
    "roads": [[flat(simplify([move(p) for p in l], tidy[k])) for l in merged([l for l in roads[k] if k < 4 or math.hypot(*l[0]) < 4600])] for k in range(5)],
    "metro": [flat(simplify([move(p) for p in line(l)], 8)) for l in metro],
    # (On to the horizon on every side but the north, where the land goes on.)
    "water": [
        flat([*sea, (sea[-1][0], -90000), (-90000, -90000), (-90000, 90000), (sea[0][0], 90000)]),
        flat([*harbour, (harbour[-1][0], -90000), (90000, -90000), (90000, 90000), (sea[0][0], 90000), sea[0]]),
    ],
    "shore": [flat([*sea[::-1], *harbour])],
    "wood": [flat([move(p) for p in w]) for w in wood],
    "names": [{"text": n["text"], "at": [round(c) for c in move(n["at"])]} for n in NAMES],
    "places": {},
}
for name, want in PLACES.items():
    goal = min((p for p in graph if len(graph[p]) > 2), key=lambda p: math.dist(p, want))
    secs, path = quickest(goal)
    way = [move(p) for p in path]
    km = sum(math.dist(a, b) for a, b in zip(way, way[1:])) / 1000
    data["places"][name] = {"at": [round(c) for c in way[-1]], "km": round(km, 1), "way": flat(simplify(way, 4))}
    print(f"{name:22s} {km:5.1f} km  about {secs / 60:4.1f} min  {data['places'][name]['at']}")

os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, "map.json")
json.dump(data, open(path, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, separators=(",", ":"))
print([len(r) for r in data["roads"]], "roads,", os.path.getsize(path) >> 10, "KB")

if "--look" in sys.argv:
    from PIL import Image, ImageDraw

    S, W, H = 0.05, 1300, 1500
    pt = lambda l: [(l[i] * S + 480, l[i + 1] * S + 1180) for i in range(0, len(l), 2)]
    im = Image.new("RGB", (W, H), "#1a2338")
    g = ImageDraw.Draw(im)
    for l in data["water"]:
        g.polygon(pt(l), fill="#22405f")
    for l in data["wood"]:
        g.polygon(pt(l), fill="#23412f")
    for k, (c, w) in reversed(list(enumerate([("#e6c48c", 4), ("#b9b2a5", 3), ("#7d8597", 2), ("#56607a", 1), ("#414b64", 1)]))):
        for l in data["roads"][k]:
            g.line(pt(l), fill=c, width=w)
    for l in data["metro"]:
        g.line(pt(l), fill="#7fb0ff", width=2)
    for p in data["places"].values():
        g.line(pt(p["way"]), fill="#ff9d5c", width=2)
        x, y = pt(p["at"])[0]
        g.ellipse((x - 7, y - 7, x + 7, y + 7), fill="#fff")
    x, y = pt([0, 0])[0]
    g.rectangle((x - 6, y - 14, x + 6, y), fill="#ffcf7a")
    im.save(sys.argv[sys.argv.index("--look") + 1])

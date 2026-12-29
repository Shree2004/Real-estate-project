"""
Turns street data from OpenStreetMap into the small file the Location panel draws
(apps/web/public/assets/map/map.json): roads by class, metro lines, water and woods, simplified,
and for every place on the list the way there by road.

    python -P tools/map/build_map.py

The data comes from cache/r1.json (main roads) and cache/r3.json (streets round the site, metro,
water, woods), fetched once from the Overpass API; see README.md. Map data (c) OpenStreetMap
contributors, under the ODbL: the panel says so and links to it.

Coordinates in the file are metres east and south of the site, whole numbers.
"""
import heapq
import json
import math
import os
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "apps", "web", "public", "assets", "map")
# The site: on Golf Course Extension Road in Sector 65 (sample address).
SITE = (28.4045, 77.0660)
# Where each place on the project's list stands (names as in packages/shared/src/mock/aravaliCrest.ts).
PLACES = {
    "Golf Course Extension Road": (28.4128, 77.0745),
    "Sector 55–56 Rapid Metro": (28.4234, 77.1051),
    "Cyber City": (28.4965, 77.0895),
    "Artemis Hospital": (28.4316, 77.0727),
    "Pathways School": (28.4296, 77.1060),
    "Ambience Mall": (28.5042, 77.0969),
    "IGI Airport T3": (28.5549, 77.0842),
}
KY = 110574.0
KX = 111320.0 * math.cos(math.radians(SITE[0]))
CLASS = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3}
# km/h, only to choose sensible ways (the minutes shown are the project's own).
SPEED = {"motorway": 75, "trunk": 60, "primary": 45, "secondary": 35, "tertiary": 26, "residential": 16, "unclassified": 18, "service": 10, "living_street": 10}


def xy(p):
    return ((p["lon"] - SITE[1]) * KX, (SITE[0] - p["lat"]) * KY)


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


def flat(pts):
    out = []
    for x, y in pts:
        out += [round(x), round(y)]
    return out


def area(pts):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))) / 2


def main():
    load = lambda n: json.load(open(os.path.join(HERE, "cache", n), encoding="utf-8"))["elements"]
    main_, near = load("r1.json"), load("r3.json")
    roads, metro, water, wood = defaultdict(list), [], [], []
    graph = defaultdict(list)
    where = {}

    def join(e, kind):
        v = SPEED[kind] / 3.6
        one = e["tags"].get("oneway") in ("yes", "1", "true") or e["tags"].get("junction") == "roundabout" or kind == "motorway"
        g = e["geometry"]
        ids = e["nodes"]
        for p, i in zip(g, ids):
            where[i] = xy(p)
        for a, b in zip(ids, ids[1:]):
            d = math.dist(where[a], where[b]) / v
            graph[a].append((b, d))
            if not one:
                graph[b].append((a, d))

    for e in main_:
        h = e["tags"]["highway"]
        kind = h.replace("_link", "")
        join(e, kind)
        if h.endswith("_link") and kind in ("secondary", "tertiary"):
            continue
        roads[CLASS[kind]].append([xy(p) for p in e["geometry"]])
    for e in near:
        t, g = e["tags"], [xy(p) for p in e["geometry"]]
        if "highway" in t:
            join(e, t["highway"])
            if t["highway"] in ("residential", "unclassified", "living_street"):
                roads[4].append(g)
        elif "railway" in t:
            if t["railway"] in ("subway", "light_rail"):
                metro.append(g)
        elif t.get("natural") == "water":
            if area(g) > 6000:
                water.append(g)
        elif area(g) > 60000:
            wood.append(g)

    # Ends that meet are joined up, so that the lines are few and long.
    def merged(lines):
        ends = defaultdict(list)
        lines = [l for l in lines if len(l) > 1]
        key = lambda p: (round(p[0], 1), round(p[1], 1))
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
                    nxt = [j for j in ends[key(l[-1])] if j not in used]
                    if not nxt:
                        break
                    j = nxt[0]
                    used.add(j)
                    l += lines[j][1:] if key(lines[j][0]) == key(l[-1]) else lines[j][::-1][1:]
                l.reverse()
            out.append(l)
        return out

    tol = {0: 12, 1: 12, 2: 14, 3: 16, 4: 6}
    data = {
        "roads": [[flat(simplify(l, tol[k])) for l in merged(roads[k])] for k in range(5)],
        "metro": [flat(simplify(l, 15)) for l in merged(metro)],
        "water": [flat(simplify(l, 12)) for l in water],
        "wood": [flat(simplify(l, 25)) for l in wood],
        "places": {},
    }

    # The way to each place: nearest road joint to the site and to the place, then the quickest way.
    # (Only joints that can be driven out of and into; a private lane may be cut off from the rest.)
    def nearest(p, n=40):
        x, y = (p[1] - SITE[1]) * KX, (SITE[0] - p[0]) * KY
        return heapq.nsmallest(n, where, key=lambda i: math.dist(where[i], (x, y)))

    def quickest(a, goals):
        best, back, heap = {a: 0.0}, {}, [(0.0, a)]
        while heap:
            d, i = heapq.heappop(heap)
            if d > best[i]:
                continue
            if i in goals:
                path = [i]
                while path[-1] in back:
                    path.append(back[path[-1]])
                return d, path[::-1]
            for j, w in graph[i]:
                if d + w < best.get(j, 1e18):
                    best[j] = d + w
                    back[j] = i
                    heapq.heappush(heap, (d + w, j))
        return None

    for name, p in PLACES.items():
        goals = set(nearest(p, 12))
        found = None
        for a in nearest(SITE):
            found = quickest(a, goals)
            if found:
                break
        if not found:
            raise SystemExit(f"no way to {name}")
        d, path = found
        line = [where[i] for i in path]
        km = sum(math.dist(a, b) for a, b in zip(line, line[1:])) / 1000
        x, y = (p[1] - SITE[1]) * KX, (SITE[0] - p[0]) * KY
        data["places"][name] = {"at": [round(x), round(y)], "km": round(km, 1), "way": flat(simplify(line, 7))}
        print(f"{name:28s} {km:5.1f} km  about {d / 60:4.1f} min without traffic  {len(data['places'][name]['way']) // 2} points, starts {math.dist(line[0], (0, 0)):.0f} m away")
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "map.json")
    json.dump(data, open(path, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, separators=(",", ":"))
    print({k: (sum(len(l) // 2 for l in v) if k != "roads" else [sum(len(l) // 2 for l in r) for r in v]) for k, v in data.items() if k != "places"}, os.path.getsize(path) >> 10, "KB")


main()

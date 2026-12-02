#!/usr/bin/env python3
"""Turn a Gaussian-splat .ply of the bike into data/bike.bin for the turntable.

Keeps only each splat's centre, so the bike becomes a cloud of dots:

    python3 tools/splat_to_points.py bike.ply

Reads the binary little-endian .ply that splat apps export (Polycam,
Scaniverse, Luma, Postshot, SuperSplat). Crop the scan to just the bike
first if you can. Standard library only, like sync.py.

The output is laid out for web/bike.js: x along the bike, y up with the
tyres on y = 0, z across, about 1.9 units long, positions quantised to
16 bits and one byte of "ink" per dot (darker parts of the bike get more).
"""

import argparse
import math
import random
import struct
import sys
from pathlib import Path

MAGIC = 0x43504B53  # "SKPC"
BIKE_LENGTH = 1.9
SH_C0 = 0.28209479177387814  # turns a splat's f_dc colour term into RGB

PLY_TYPES = {
    "char": "b", "int8": "b", "uchar": "B", "uint8": "B",
    "short": "h", "int16": "h", "ushort": "H", "uint16": "H",
    "int": "i", "int32": "i", "uint": "I", "uint32": "I",
    "float": "f", "float32": "f", "double": "d", "float64": "d",
}

# Which way is up in the scan, as a rotation into y-up.
UP = {
    "y": lambda x, y, z: (x, y, z),
    "-y": lambda x, y, z: (x, -y, -z),  # the usual 3DGS / COLMAP export
    "z": lambda x, y, z: (x, z, -y),
    "-z": lambda x, y, z: (x, -z, y),
}


def read_ply(path):
    """Return a list of dicts of each vertex's properties."""
    with open(path, "rb") as f:
        if f.readline().strip() != b"ply":
            raise ValueError(f"{path} is not a .ply file")
        fmt, count, props, in_vertex = None, 0, [], False
        while True:
            line = f.readline()
            if not line:
                raise ValueError("the .ply header never ends")
            words = line.decode("ascii", "replace").split()
            if not words:
                continue
            if words[0] == "format":
                fmt = words[1]
            elif words[0] == "element":
                in_vertex = words[1] == "vertex"
                if in_vertex:
                    count = int(words[2])
                elif not props:
                    raise ValueError("the vertex element must come first")
            elif words[0] == "property" and in_vertex:
                if words[1] == "list":
                    raise ValueError("list properties on vertices aren't supported")
                props.append((words[2], PLY_TYPES[words[1]]))
            elif words[0] == "end_header":
                break
        if fmt != "binary_little_endian":
            raise ValueError(f"expected a binary_little_endian .ply, got {fmt}")
        record = struct.Struct("<" + "".join(code for _, code in props))
        data = f.read(record.size * count)
    if len(data) < record.size * count:
        raise ValueError("the .ply file is truncated")
    names = [name for name, _ in props]
    return [dict(zip(names, values)) for values in record.iter_unpack(data)]


def sigmoid(x):
    return 1 / (1 + math.exp(-max(-60, min(60, x))))


def ink_of(v):
    """0..1, how dark this dot should print: dark paint and tyres print darkest."""
    if "f_dc_0" in v:
        rgb = [0.5 + SH_C0 * v[f"f_dc_{i}"] for i in range(3)]
    elif "red" in v:
        rgb = [v["red"] / 255, v["green"] / 255, v["blue"] / 255]
    else:
        return 0.6
    r, g, b = (min(1, max(0, c)) for c in rgb)
    light = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return 0.15 + 0.85 * (1 - light)


def percentile(values, q):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(q * len(ordered)))]


def convert(vertices, points=40000, min_opacity=0.35, up="y", yaw=0.0, seed=1):
    """Pick, orient and scale the dots. Returns (xyz list, ink list)."""
    kept = []
    for v in vertices:
        if "opacity" in v and sigmoid(v["opacity"]) < min_opacity:
            continue
        kept.append((*UP[up](v["x"], v["y"], v["z"]), ink_of(v)))
    if not kept:
        raise ValueError("no splats left; try a lower --min-opacity")

    rng = random.Random(seed)
    if len(kept) > points:
        kept = rng.sample(kept, points)

    turn = math.radians(yaw)
    c, s = math.cos(turn), math.sin(turn)
    kept = [(c * x + s * z, y, -s * x + c * z, w) for x, y, z, w in kept]

    # Trim stray floaters, then set the tyres on the ground and centre the bike.
    xs, ys, zs = ([p[i] for p in kept] for i in range(3))
    lo = [percentile(a, 0.005) for a in (xs, ys, zs)]
    hi = [percentile(a, 0.995) for a in (xs, ys, zs)]
    kept = [p for p in kept if all(lo[i] <= p[i] <= hi[i] for i in range(3))]
    length = max(hi[0] - lo[0], hi[2] - lo[2]) or 1
    scale = BIKE_LENGTH / length
    cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
    xyz = [((x - cx) * scale, (y - lo[1]) * scale, (z - cz) * scale) for x, y, z, _ in kept]
    ink = [w for *_, w in kept]

    # The bike should run along x; turn it if the scan has it along z.
    if hi[2] - lo[2] > hi[0] - lo[0]:
        xyz = [(z, y, -x) for x, y, z in xyz]
    return xyz, ink


def pack(xyz, ink):
    lo = [min(p[i] for p in xyz) for i in range(3)]
    hi = [max(p[i] for p in xyz) for i in range(3)]
    span = [(hi[i] - lo[i]) or 1 for i in range(3)]
    out = bytearray(struct.pack("<II3f3f", MAGIC, len(xyz), *lo, *hi))
    for p in xyz:
        out += struct.pack("<3H", *(round((p[i] - lo[i]) / span[i] * 65535) for i in range(3)))
    out += bytes(round(min(1, max(0, w)) * 255) for w in ink)
    return bytes(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("ply", type=Path, help="the splat export (.ply)")
    parser.add_argument("-o", "--out", type=Path, default=Path("data/bike.bin"))
    parser.add_argument("--points", type=int, default=40000, help="dots to keep (default 40000)")
    parser.add_argument("--min-opacity", type=float, default=0.35, help="drop fainter splats (0-1)")
    parser.add_argument("--up", choices=UP, default="-y", help="which axis is up in the scan (default -y)")
    parser.add_argument("--yaw", type=float, default=0.0, help="turn the bike this many degrees")
    args = parser.parse_args(argv)

    vertices = read_ply(args.ply)
    xyz, ink = convert(vertices, args.points, args.min_opacity, args.up, args.yaw)
    data = pack(xyz, ink)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(data)
    print(f"Read {len(vertices):,} splats, wrote {len(xyz):,} dots to {args.out} ({len(data) / 1024:.0f} KB)")


if __name__ == "__main__":
    sys.exit(main())

import struct
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

import splat_to_points as splat  # noqa: E402

PROPS = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity"]


def write_ply(path, rows):
    header = (
        "ply\nformat binary_little_endian 1.0\n"
        f"element vertex {len(rows)}\n"
        + "".join(f"property float {name}\n" for name in PROPS)
        + "end_header\n"
    )
    with open(path, "wb") as f:
        f.write(header.encode())
        for row in rows:
            f.write(struct.pack("<7f", *row))


class SplatToPointsTest(unittest.TestCase):
    def setUp(self):
        # A "bike" 4 units long along z, standing on y = 0 (y up), plus one faint splat.
        self.rows = [(0.0, (i % 5) * 0.5, -2.0 + i * 0.02, -1.5, -1.5, -1.5, 3.0) for i in range(201)]
        self.rows.append((0.0, 0.0, 0.0, 0, 0, 0, -6.0))

    def test_reads_and_converts(self):
        with tempfile.TemporaryDirectory() as tmp:
            ply = Path(tmp) / "bike.ply"
            write_ply(ply, self.rows)
            vertices = splat.read_ply(ply)
        self.assertEqual(len(vertices), 202)

        xyz, ink = splat.convert(vertices, points=1000, up="y")
        self.assertEqual(len(xyz), len(ink))
        self.assertLess(len(xyz), 202)  # the faint splat is gone
        xs = [p[0] for p in xyz]
        ys = [p[1] for p in xyz]
        # Turned to run along x, scaled to the bike length, standing on the ground.
        self.assertAlmostEqual(max(xs) - min(xs), splat.BIKE_LENGTH, places=2)
        self.assertAlmostEqual(min(ys), 0.0, places=6)
        self.assertTrue(all(w > 0.6 for w in ink))  # dark colour prints dark

    def test_pack_layout(self):
        xyz = [(-1.0, 0.0, 0.0), (1.0, 1.0, 0.5)]
        data = splat.pack(xyz, [0.0, 1.0])
        magic, n = struct.unpack_from("<II", data)
        self.assertEqual((magic, n), (splat.MAGIC, 2))
        self.assertEqual(len(data), 32 + n * 7)
        self.assertEqual(struct.unpack_from("<3H", data, 32), (0, 0, 0))
        self.assertEqual(struct.unpack_from("<3H", data, 38), (65535, 65535, 65535))
        self.assertEqual(data[-2:], bytes([0, 255]))


if __name__ == "__main__":
    unittest.main()

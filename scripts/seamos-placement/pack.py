"""Build a reference GDS and a random-access SeaMOS placement recording."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import shutil
import struct
import tempfile

import klayout.db as k
import numpy as np


def record(kind, data=b""):
    if len(data) % 2:
        data += b"\0"
    return struct.pack(">HH", len(data) + 4, kind) + data


def angle(degrees):
    # GDS REAL8 is a base-16 exponent with an unsigned 56-bit mantissa.
    exponent, fraction = 64, float(degrees)
    while fraction >= 1:
        fraction /= 16
        exponent += 1
    return bytes([exponent]) + int(fraction * 2**56).to_bytes(7, "big")


# OpenDB orientations are rotations after an optional reflection about X.
orientation = {"R0": (0, 0), "R90": (1, 0), "R180": (2, 0), "R270": (3, 0),
               "MX": (0, 1), "MY": (2, 1), "MXR90": (1, 1), "MYR90": (3, 1)}


def reference_gds(library_path, top, cells, xy, units, path):
    library, leaves = k.Layout(), k.Layout()
    library.read(str(library_path))
    leaves.dbu = library.dbu
    factor = 1 / (units * leaves.dbu)
    if abs(factor - round(factor)) > 1e-8 or round(factor) < 1:
        raise ValueError("The mask library grid cannot represent the placement exactly")
    origins = xy.astype(np.int64) * round(factor)
    if np.any(np.abs(origins) > 2**31 - 1):
        raise ValueError("GDS coordinate outside the signed 32-bit range")
    headers = {}
    for master, orient in set(cells):
        if not leaves.cell(master):
            source = library.cell(master)
            if master == top or source is None or source.is_empty():
                raise ValueError(f"Missing, empty or conflicting mask cell {master}")
            leaf = leaves.create_cell(master)
            leaf.copy_tree(source)
            leaf.flatten(-1, True)
        rotation, mirrored = orientation[orient]
        ref = record(0x0A00) + record(0x1206, master.encode("ascii"))
        if mirrored or rotation:
            ref += record(0x1A01, struct.pack(">H", mirrored << 15))
        if rotation:
            ref += record(0x1C05, angle(90 * rotation))
        headers[master, orient] = ref

    leaves.write(str(path))
    # Write individual references in capture order. Layout editors can reorder
    # references when streaming a cell, which would break trajectory identity.
    endlib = record(0x0400)
    with path.open("r+b") as output:
        output.seek(-4, 2)
        assert output.read(4) == endlib
        output.seek(-4, 2)
        output.write(record(0x0502, struct.pack(">12h", *(2000, 1, 1, 0, 0, 0)*2)))
        output.write(record(0x0606, top.encode("ascii")))
        for key, (x, y) in zip(cells, origins):
            output.write(headers[key] + record(0x1003, struct.pack(">ii", x, y)) + record(0x1100))
        output.write(record(0x0700) + endlib)
    check = k.Layout()
    check.read(str(path))
    root = check.top_cell()
    if not root or root.name != top:
        raise ValueError("GDS verification failed for top cell")
    expected = Counter((name, k.Trans(*orientation[orient], int(x), int(y)).to_s())
                       for (name, orient), (x, y) in zip(cells, origins))
    actual = Counter((i.cell.name, i.trans.to_s()) for i in root.each_inst())
    if actual != expected:
        raise ValueError("GDS verification failed for cell origins or orientation")


def pack(args):
    with (args.capture / "instances.tsv").open() as manifest:
        units = int(next(manifest))
        cells = [tuple(row.rstrip("\n").split("\t")[:2]) for row in manifest]
    frames = sorted((int(p.stem.split("-")[1]), p) for p in args.capture.glob("frame-*.xy"))
    if args.last is not None:
        frames = [f for f in frames if f[0] <= args.last]
    if not frames or not cells or units <= 0:
        raise ValueError("The capture needs a positive grid, cells and captured frames")
    if any(p.stat().st_size != len(cells)*8 for _, p in frames):
        raise ValueError("Captured frame size does not match the manifest")
    reference = np.fromfile(frames[-1][1], dtype="<i4").reshape(-1, 2)
    gds = args.output.with_suffix(".gds")
    sequence = args.output.with_suffix(".gdsseq")
    with tempfile.TemporaryDirectory(dir=gds.parent) as temp:
        staging = Path(temp)
        staged_gds = staging / gds.name
        reference_gds(args.library, args.top, cells, reference, units, staged_gds)
        header = dict(top=args.top, count=len(cells), unitsPerMicron=units,
                      layoutBytes=staged_gds.stat().st_size, frames=[])
        with tempfile.TemporaryFile(dir=temp) as stream:
            for iteration, path in frames:
                xy = np.fromfile(path, dtype="<i4").reshape(-1, 2)
                delta = xy.astype(np.int64) - reference
                if delta.min() < -(2**31) or delta.max() >= 2**31:
                    raise ValueError(f"Translation outside int32 range at iteration {iteration}")
                planes = delta.astype("<i4").view(np.uint8).reshape(-1, 8).T.tobytes()
                compressed = gzip.compress(planes, compresslevel=2, mtime=0)
                stream.write(compressed)
                header["frames"].append([iteration, len(compressed)])
            metadata = json.dumps(header, separators=(",", ":")).encode()
            stream.seek(0)
            with (staging / sequence.name).open("wb") as target, staged_gds.open("rb") as layout:
                target.write(b"SEAMOS01" + struct.pack("<I", len(metadata)) + metadata)
                shutil.copyfileobj(layout, target)
                shutil.copyfileobj(stream, target)
        staged_gds.replace(gds)
        (staging / sequence.name).replace(sequence)
    print(f"{len(frames)} frames, {len(cells)} instances, {sequence.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("library", type=Path, help="GDS containing the physical master cells")
    parser.add_argument("output", type=Path, help="output basename for .gds and .gdsseq")
    parser.add_argument("--top", required=True, help="name for the new top cell")
    parser.add_argument("--last", type=int, help="last inclusive recorded iteration")
    pack(parser.parse_args())

# SeaMOS placement recordings

Open a `.gdsseq` with **Open layout** in SeaMOS. The viewer opens the final placement. In **Motion → Placement recording**, drag the playhead or press **Play** to watch the cells move. Orbit, zoom, style layers or export a still at any iteration. Enable **Replay placement** to include the trajectory in a movie. Movie duration maps the first through last recorded positions to the exported frames. Projects retain the recording and playhead.

## Capture from OpenROAD

The headless Tcl extension uses the GPL iteration callback in OpenROAD `26Q2-1994-g065077a742`. Build it against the same source, compiler ABI and headers as the executable. The build directory must include `compile_commands.json` (CMake option `CMAKE_EXPORT_COMPILE_COMMANDS=ON`). Supply any extra development include paths with `-I`.

```sh
python3 build_recorder.py /path/to/OpenROAD/build recorder.so -I /usr/include/tcl8.6
```

In an OpenROAD Tcl process with the design, LEF libraries, rows, pin placements and constraints already loaded, run the following. Choose a new or empty capture directory.

```tcl
load ./recorder.so Seamos
# Arguments are the output directory, maximum iterations, density and target overflow.
seamos_record_placement ./capture 601 0.48 0.02
write_db ./global-placement.odb
```

This placement pass starts from the center and keeps the cell population fixed. It saves true OpenDB origins, including fixed instances. Timing-driven changes to masters or instance counts need a new sequence. The placer can issue one extra callback after the last iteration. If its coordinates repeat the final iteration, select the last real iteration when packing.

Install Python packages `klayout` and `numpy` for the packer. Supply the technology's mask GDS library.

```sh
python3 pack.py ./capture ./standard-cells.gds ./TARAN-logo-10x10 --top TARAN_10x10 --last 600
```

The two outputs are a standard GDSII of the reference pose, independently reopened and checked with KLayout, and the SeaMOS recording. Other placers can generate the same inputs. Write the integer database units per micrometre on the first line of `instances.tsv`, then one tab-separated row of master name, OpenDB orientation and instance name per instance. Each `frame-<iteration>.xy` contains signed little-endian 32-bit X and Y origins in that order. Keep the instance order, masters and orientations fixed across the capture.

## File format, version 1

| Section   | Contents                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Prefix    | Eight ASCII bytes `SEAMOS01`, then an unsigned little-endian 32-bit JSON byte count                                                   |
| Manifest  | UTF-8 JSON with `top`, `layoutBytes`, `count`, `unitsPerMicron` and an ascending `frames` array of `[iteration, compressedBytes]`     |
| Reference | Exactly `layoutBytes` of GDSII. The named top consists of individual SREFs to drawable leaf cells. The last frame has this placement. |
| Motion    | One independent gzip member per frame, in manifest order. Each expands to exactly eight bytes per instance.                           |

For a frame, subtract the reference origin from each origin in placement database units. Write the signed int32 X and Y deltas in little-endian byte order, then transpose into eight byte planes. Plane 0 contains the low X byte for every instance in **GDS top-cell reference order**, plane 3 contains the high X byte, and planes 4 through 7 contain Y. Independent frame compression gives direct seeking. The reader slices the embedded layout and requested frames from the file. It reuses GPU instance matrices across mask layers.

Version 1 represents translation with fixed orientation and mask geometry. A separate static GDS or OASIS carries the routed layout after legalization, clock-tree insertion and routing change the design.

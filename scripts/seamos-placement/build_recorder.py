"""Compile the recorder with the include paths and ABI of a local OpenROAD build."""
import argparse
import json
from pathlib import Path
import shlex
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("build", type=Path, help="OpenROAD build with compile_commands.json")
parser.add_argument("output", type=Path, help="shared object to load from OpenROAD Tcl")
parser.add_argument("-I", dest="includes", type=Path, action="append", default=[],
                    help="additional include directory, e.g. /usr/include/tcl8.6")
args = parser.parse_args()
commands = json.loads((args.build / "compile_commands.json").read_text())
entry = next(c for c in commands if Path(c["file"]).name == "graphicsNone.cpp")
original = entry.get("arguments") or shlex.split(entry["command"])
flags = []
it = iter(original[1:])
for flag in it:
    if flag in {"-o", "-MF", "-MT", "-MQ"}:
        next(it)
    elif flag not in {"-c", "-MD", "-MMD", "-MP", entry["file"]}:
        flags.append(flag)
source = Path(__file__).with_name("record.cpp").resolve()
includes = ["-I" + str(p.resolve()) for p in args.includes]
includes.append("-I" + str(Path(entry["file"]).parent))
subprocess.run([original[0], *includes, *flags, "-shared", "-fPIC", str(source),
                "-o", str(args.output.resolve())], cwd=entry["directory"], check=True)

"""Run a V15 flutter sweep from the original archive or a saved force table."""

import argparse
from pathlib import Path

from . import direct, files, source, study


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive", type=Path, help="Local NASA CRM_V15wingbox_1_noHM.zip")
    p.add_argument("out", type=Path, help="New output folder")
    p.add_argument("--count", type=int, help="Number of elastic modes (default 20 or all saved)")
    p.add_argument("--damping", type=float, default=0, help="Dry modal damping ratio, 0 to 0.1")
    p.add_argument("--increment", type=float, default=0.002, help="Maximum reduced frequency step")
    p.add_argument("--scale", type=float, default=1.0, help="Span and chord CAERO1 refinement")
    p.add_argument("--block", type=int, default=160, help="Panel kernel block size")
    p.add_argument("--table", type=Path, help="Reuse a table.npz from this program")
    p.add_argument("--extended", action="store_true", help="Tabulate to reduced frequency 8")
    p.add_argument("--mass", type=float, default=1.0, help="Edge mass multiplier")
    p.add_argument("--shell-a", type=float, default=1.0, help="Thickness multiplier, PSHELL 16–21")
    p.add_argument("--shell-b", type=float, default=1.0, help="Thickness multiplier, PSHELL 22–27")
    p.add_argument("--translations-only", action="store_true", help="Omit RBE3 rotational weights")
    p.add_argument("--compare", action="store_true", help="Check the complete dense panel inverse")
    p.add_argument("--no-direct", action="store_true", help="Skip neutral field recomputation")
    a = p.parse_args(argv)
    if a.out.exists():
        p.error("Use a new output directory")
    if not (
        0 <= a.damping <= 0.1
        and 0.0001 <= a.increment <= 0.05
        and 0.25 <= a.scale <= 2
        and 1 <= a.block <= 4000
    ):
        p.error("Check damping, increment, grid scale or block size")
    if a.compare and (a.no_direct or a.scale > 1):
        p.error("Full inverse comparison requires direct evaluation with scale <= 1")
    wing = source.load(a.archive)
    if a.table:
        if a.extended or a.translations_only or (a.mass, a.shell_a, a.shell_b) != (1.0, 1.0, 1.0):
            p.error("Reused tables already include structure and panel samples")
        tab = files.read_table(a.table)
        if (
            not a.no_direct
            and tab.panels
            != study.aero.lattice(wing.panels, span_scale=a.scale, chord_scale=a.scale).grid["n"]
        ):
            p.error("Use the grid scale that produced this table, or --no-direct")
    else:

        def note(k, _):
            print(f"Completed k={k:.6g}", flush=True)

        tab = study.compute(
            wing,
            count=20 if a.count is None else a.count,
            scale=a.scale,
            extended=a.extended,
            device_scale=a.mass,
            shell_a=a.shell_a,
            shell_b=a.shell_b,
            rotations=not a.translations_only,
            block=a.block,
            progress=note,
        )
    result, paths, roots = study.scan(
        wing, tab, step=a.increment, count=a.count, damping=a.damping, track=True
    )
    system = tab.system(wing, a.count, a.damping)
    fields = []
    for pressure, pole in roots:
        print(f"Neutral solution {pressure:.4f} Pa at {pole.hz:.6f} Hz")
        if not a.no_direct:
            fields.append(
                direct.confirm(
                    wing,
                    tab.basis.vectors[:, : system.n],
                    system,
                    pole,
                    scale=a.scale,
                    block=a.block,
                    compare=a.compare,
                )
            )
    if not roots:
        print("No oscillatory crossing detected in this finite scan.")
    print(f"Tracked points per branch, including q=0: {result['lengths']}")
    files.write(a.out, files.solution(wing, tab, result, paths, fields))


if __name__ == "__main__":
    main()

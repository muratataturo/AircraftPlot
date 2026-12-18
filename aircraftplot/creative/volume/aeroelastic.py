"""Partitioned static aeroelasticity on matching Euler and TET4 wall nodes.

Evaluate an SU2 solution, solve the reference solid with the *current* pressure
area vectors, then extend its relaxed wall motion through the reference fluid
mesh. No process or shell is launched by this module. Supply one completed
external SU2 solve per step. The package's built-in CFD remains independent.
"""

import argparse
import json
import math
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from shutil import copyfile

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import cg

from . import solve, su2
from .surface import DISPLACED_SCHEMA, Surface

MESH = "fluid.su2"
CASE = "wing.cfg"
LIMITS = {
    "interfaceMm": 0.05,
    "relativeL2": 1e-4,
    "deltaCL": 1e-5,
    "deltaCD": 1e-5,
    "deltaCMy": 1e-5,
}
FORCES = ("CFx", "CFy", "CFz", "CMx", "CMy", "CMz")
WEIGHT = 0.67


def digest(path):
    with Path(path).open("rb") as f:
        h = sha256()
        for buf in iter(lambda: f.read(1 << 20), b""):
            h.update(buf)
    return h.hexdigest()


def determinants(xyz, cells):
    x = xyz[cells]
    return np.linalg.det(x[:, 1:] - x[:, :1])


def volume_ratios(ref, new, cells):
    start = determinants(ref, cells)
    if np.any(start <= 0):
        raise ValueError("Nonpositive reference tetrahedron")
    ratios = determinants(new, cells) / start
    if not np.isfinite(ratios).all() or ratios.min() < 0.2 or ratios.max() > 5:
        raise ValueError("Invalid fluid deformation. Inspect the grid or reduce relaxation.")
    return {"minFluidJ": float(ratios.min()), "maxFluidJ": float(ratios.max())}


@dataclass
class Mesh:
    xyz: np.ndarray
    cells: np.ndarray
    faces: np.ndarray
    far: np.ndarray

    @property
    def wall(self):
        return np.unique(self.faces)

    @classmethod
    def load(cls, path):
        """Restrict the interface to generated serial full-span SU2 tetrahedra."""
        with Path(path).open(encoding="ascii") as f:

            def header(key):
                name, sep, val = next(f).partition("=")
                if not sep or name.strip() != key:
                    raise ValueError("Unexpected SU2 grid heading")
                return val.strip()

            if int(header("NDIME")) != 3:
                raise ValueError("Require a three-dimensional fluid mesh")
            count = int(header("NELEM"))
            if not 1 <= count <= 3000000:
                raise ValueError("Check fluid grid size")
            elements = np.loadtxt(f, dtype=np.int64, max_rows=count, usecols=range(5), ndmin=2)
            if len(elements) != count or not (elements[:, 0] == 10).all():
                raise ValueError("Expected fluid tetrahedra")
            cells = elements[:, 1:].astype("i")
            n = int(header("NPOIN"))
            if not 4 <= n <= 1000000:
                raise ValueError("Check fluid node count")
            xyz = np.loadtxt(f, max_rows=n, ndmin=2)
            if (
                xyz.shape != (n, 4)
                or not np.isfinite(xyz).all()
                or not np.array_equal(xyz[:, 3], np.arange(n))
            ):
                raise ValueError("Unexpected fluid grid node order")
            xyz = xyz[:, :3].copy()
            if int(header("NMARK")) != 2:
                raise ValueError("Require body and farfield boundaries")
            tags = {}
            for _ in range(2):
                key = header("MARKER_TAG")
                count = int(header("MARKER_ELEMS"))
                if not 1 <= count <= 150000 or key in tags or key not in ("body", "farfield"):
                    raise ValueError("Invalid SU2 boundary")
                b = np.loadtxt(f, dtype=np.int64, max_rows=count, usecols=range(4), ndmin=2)
                if (
                    len(b) != count
                    or not (b[:, 0] == 5).all()
                    or b[:, 1:].min() < 0
                    or b[:, 1:].max() >= n
                ):
                    raise ValueError("Invalid SU2 boundary triangle")
                tags[key] = b[:, 1:].astype("i")
            if (
                elements[:, 1:].min() < 0
                or elements[:, 1:].max() >= n
                or np.intersect1d(tags["body"], tags["farfield"]).size
            ):
                raise ValueError("Inconsistent fluid mesh")
        faces, _ = su2.oriented(xyz, tags["body"])
        return cls(xyz, cells, faces, np.unique(tags["farfield"]))

    def compare(self, current):
        if (
            not all(
                np.array_equal(getattr(self, k), getattr(current, k))
                for k in ("cells", "faces", "far")
            )
            or self.xyz.shape != current.xyz.shape
            or not np.array_equal(self.xyz[self.far], current.xyz[self.far])
        ):
            raise ValueError("The topology or fixed farfield differs from the reference")
        return volume_ratios(self.xyz, current.xyz, self.cells)

    def extend(self, wall_u):
        """Linear tetrahedral harmonic extension weighted by undeformed volume."""
        xyz, cells = self.xyz, self.cells
        wall = self.wall
        if np.shape(wall_u) != (len(wall), 3) or not np.isfinite(wall_u).all():
            raise ValueError("Incorrect wall motion")
        u = np.zeros_like(xyz)
        u[wall] = wall_u
        free = np.setdiff1d(np.arange(len(xyz)), np.r_[wall, self.far])
        rel = []
        if len(free):
            lap = np.empty((len(cells), 4, 4))
            for i in range(0, len(cells), 50000):
                t = cells[i : i + 50000]
                x = xyz[t]
                D = x[:, 1:] - x[:, :1]
                base = np.linalg.det(D)
                if np.any(base <= 0):
                    raise ValueError("Nonpositive reference tetrahedron")
                grad = np.linalg.inv(D)
                grad = np.concatenate((-grad.sum(2, keepdims=True), grad), 2)
                lap[i : i + len(t)] = (
                    (np.swapaxes(grad, 1, 2) @ grad) * base[:, None, None] ** (1 - WEIGHT) / 6
                )
            K = coo_matrix(
                (lap.ravel(), (np.repeat(cells, 4), np.tile(cells, (1, 4)).ravel())),
                shape=(len(xyz),) * 2,
            ).tocsr()
            del lap
            b = -(K @ u)[free]
            A = K[free][:, free]
            if np.any(A.diagonal() <= 0):
                raise ValueError("Disconnected fluid node")
            p = diags(1 / A.diagonal())
            for j in range(3):
                v, info = cg(A, b[:, j], M=p, rtol=1e-10, atol=1e-15, maxiter=2000)
                err = np.linalg.norm(A @ v - b[:, j]) / max(1e-5, np.linalg.norm(b[:, j]))
                if info or not math.isfinite(err) or err > 2e-9:
                    raise ValueError("Harmonic extension failed to converge")
                u[free, j] = v
                rel.append(float(err))
        new = xyz + u
        quality = volume_ratios(xyz, new, cells)
        quality["harmonicResidual"] = max(rel, default=0)
        return new, quality


def write_mesh(path, new, dest):
    header, data = path.read_text(encoding="ascii").split("NPOIN=")
    _, tags = data.split("NMARK=")
    with dest.open("w", encoding="ascii", newline="\n") as h:
        h.write(header + "NPOIN= " + str(len(new)) + "\n")
        for i, (x, y, z) in enumerate(new):
            h.write(f"{x:.17g} {y:.17g} {z:.17g} {i}\n")
        h.write("NMARK=" + tags)


def match_wall(directory, metadata):
    """Align the fluid wall with the binary STL *before* the initial flow solve.

    Remeshing and conversion from non-metre units can introduce coordinates
    between consecutive float32 values. The reference solid and the browser
    integrate on the STL. Use those same points on the CFD side and refuse any
    collapse or invalid tetrahedron. Post-process neither solved pressures nor
    imported cases.
    """
    path = directory / MESH
    ref = Mesh.load(path)
    wall = ref.wall
    target = ref.xyz[wall].astype("f").astype("d")
    offset = float(np.linalg.norm(target - ref.xyz[wall], axis=1).max())
    if offset <= 1e-12:
        return
    if len(np.unique(target, axis=0)) != len(wall):
        raise ValueError("Coincident wall vertices after STL rounding")
    updated = ref.xyz.copy()
    updated[wall] = target
    check = volume_ratios(ref.xyz, updated, ref.cells)
    faces, volume = su2.oriented(updated, ref.faces)
    if not np.array_equal(faces, ref.faces):
        raise ValueError("Invalid wall orientation after STL rounding")
    out = directory / "aligned.su2"
    write_mesh(path, updated, out)
    check.update(offsetM=offset, sourceSHA256=digest(path))
    out.replace(path)
    metadata.update(wallRounding=check, bodyVolumeM3=volume, meshSha256=digest(path))
    su2.dump(directory / "mesh.json", metadata)


def configuration(source, limit):
    if type(limit) is not int or not 100 <= limit <= 20000:
        raise ValueError("Choose 100..20000 flow iterations")
    lines = (source / CASE).read_text(encoding="ascii").splitlines()
    entries = [i for i, s in enumerate(lines) if s.partition("=")[0].strip() == "ITER"]
    if len(entries) != 1:
        raise ValueError("Require a single SU2 iteration cap")
    lines[entries[0]] = f"ITER= {limit}"
    return "\n".join(lines) + "\n"


def metrics(previous, u, estimate, history):
    err = estimate - u
    norms = np.linalg.norm(err, axis=1)
    diff = {
        "interfaceMm": float(norms.max() * 1e3),
        "relativeL2": float(np.linalg.norm(err) / max(np.linalg.norm(estimate), 1e-14)),
    }
    for k in ("CL", "CD", "CMy"):
        diff["delta" + k] = None if previous is None else abs(history[k] - previous["fluid"][k])
    diff["settled"] = previous is not None and all(diff[k] <= limit for k, limit in LIMITS.items())
    return diff


def check_case(base, run, previous):
    origin = {
        key: digest(base / key) for key in (MESH, CASE, "loads.stl", "loads.tet", "loads.json")
    }
    stamp = {key: digest(run / key) for key in (MESH, CASE, "history.csv", "surface.csv")}
    if previous is None:
        if any(digest(base / file) != value for file, value in stamp.items()):
            raise ValueError("Start with the reference CFD case")
    elif (
        previous["settled"]
        or previous["referenceSHA256"] != origin
        or any(previous["nextSHA256"][key] != stamp[key] for key in (MESH, CASE))
    ):
        raise ValueError("Use the next mesh from the preceding unsettled iteration")
    cfg = su2.parameters(run)
    if cfg.get("MUSCL_FLOW") != "YES" or cfg.get("CONV_NUM_METHOD_FLOW") != "ROE":
        raise ValueError("This interface expects the generated Roe MUSCL Euler case")
    if any(cfg.get(k) != v for k, v in su2.parameters(base).items() if k != "ITER"):
        raise ValueError("Keep the reference flow settings")
    return origin, stamp, cfg


def advance(base, run, output, *, previous=None, relaxation=1.0, iterations=1100):
    """Evaluate one fixed-point iteration. Never overwrite an earlier solution."""
    if not 0 < relaxation <= 1:
        raise ValueError("Use 0 < relaxation <= 1")
    base, run, output = map(Path, (base, run, output))
    if output.exists():
        raise ValueError("Provide a new output directory")
    prev = json.loads((Path(previous) / "iteration.json").read_bytes()) if previous else None
    origin, stamp, cfg = check_case(base, run, prev)
    next_cfg = configuration(base, iterations)
    last = su2.history_row(run / "history.csv")
    if last["rms[Rho]"] > -8 or last["CD"] <= 0 or last["Inner_Iter"] < 1:
        raise ValueError("Unsettled Euler pressure distribution")
    ref = Mesh.load(base / MESH)
    current = Mesh.load(run / MESH) if prev else ref
    quality = ref.compare(current)
    if su2.binary_stl(ref.xyz[ref.faces]) != (base / "loads.stl").read_bytes():
        raise ValueError("Require the exact CFD interface order on the reference STL")
    x = current.xyz
    record = json.loads((base / "loads.json").read_bytes())
    p = record["pressure"]
    s = record["volume"]["settings"]
    m = float(cfg["MACH_NUMBER"])
    pressure = float(cfg["FREESTREAM_PRESSURE"])
    area = float(cfg["REF_AREA"])
    length = float(cfg["REF_LENGTH"])
    q = su2.dynamic_pressure(pressure, m)
    pole = np.array([float(cfg["REF_ORIGIN_MOMENT_" + k]) for k in "XYZ"])
    if (
        p.get("method") != "roe-muscl"
        or s.get("pressureGrid") != "tet4"
        or s.get("mode") != "coupled"
        or s.get("law", "neo") != "neo"
        or not math.isclose(q, s["pressurePa"])
        or not math.isclose(q, p["dynamicPa"])
        or p["mach"] != m
        or p["angle"] != float(cfg["AOA"])
        or p["sideslip"] != float(cfg["SIDESLIP_ANGLE"])
        or area != record["geometry"]["areaM2"]
        or p["cells"] != len(ref.cells)
    ):
        raise ValueError("Require the corresponding nonlinear TET4 Euler study")
    cp = su2.surface_values(run / "surface.csv", x, ref.faces, pressure, q)
    coeff = su2.coefficients(x[ref.faces], cp, area, length, pole)
    exact = np.array([last[k] for k in FORCES])
    if not np.allclose(coeff, exact, rtol=1e-7, atol=1e-8):
        raise ValueError("CFD load integration mismatch")
    wall = ref.wall
    displ = x - ref.xyz
    if prev:
        # Store one displacement triple per unique reference vertex, in STL order.
        _, first = np.unique(ref.faces.ravel(), return_index=True)
        order = ref.faces.ravel()[np.sort(first)]
        p.update(
            schema=DISPLACED_SCHEMA,
            motionM=displ[order].ravel().tolist(),
            cp=cp.ravel().tolist(),
            logRho=last["rms[Rho]"],
            iterations=int(last["Inner_Iter"]) + 1,
        )
    elif p["cp"] != cp.ravel().tolist() or p["logRho"] != last["rms[Rho]"]:
        raise ValueError("Baseline pressure field differs from the CFD result")
    body = Surface.load(
        base / "loads.stl",
        area_m2=area,
        mass_kg=record["geometry"].get("massKg", 0),
        expected=record["geometry"]["sha256"],
        pressure=p,
        tetra=base / "loads.tet",
        expected_tetra=record["tetraSha256"],
    )
    r = solve(body, s, budget=384)
    fields = r.fields
    if r.stats["solidState"] != "converged":
        raise ValueError("Structural solve did not converge")
    interface = np.array(fields["Boundary"]).reshape(-1, 3)
    ids = np.full(len(x), -1, dtype=int)
    ids[ref.faces] = interface
    solid = ids[wall]
    points = np.asarray(fields["Points"]).reshape(-1, 3)
    if (
        (solid < 0).any()
        or len(np.unique(solid)) != len(wall)
        or not np.array_equal(ids[ref.faces], interface)
        or not np.allclose(points[solid], ref.xyz[wall], atol=1e-10, rtol=0)
    ):
        raise ValueError("A matching solid wall in metres is required")
    f = np.asarray(fields["Load"]).reshape(-1, 3)[solid]
    u = displ[wall]
    estimate = np.asarray(fields["Disp"]).reshape(-1, 3)[solid]
    # Audit at the fluid coordinates. The kernel's internal balance test is
    # performed independently on the structural state.
    result = np.r_[f.sum(0), np.cross(x[wall] - pole, f).sum(0) / length] / (q * area)
    if not np.allclose(coeff, result, rtol=0, atol=1e-10):
        raise ValueError("Wall force or moment transfer failed")
    if r.inputs["support"] == "inertia" and (
        r.stats["fixedNodes"] or max(r.stats["frameShiftM"], r.stats["frameTwistRad"]) > 1e-8
    ):
        raise ValueError("Unbalanced free-body reference frame")
    convergence = metrics(prev, u, estimate, last)
    audit = {
        "iteration": prev["iteration"] + 1 if prev else 0,
        "relaxation": relaxation,
        "thresholds": LIMITS,
        **convergence,
        "fluid": {k: last[k] for k in (*FORCES, "CL", "CD", "CSF")},
        "logRho": last["rms[Rho]"],
        "innerIterations": int(last["Inner_Iter"]) + 1,
        "integrationError": float(abs(coeff - exact).max()),
        "transferError": float(abs(result - coeff).max()),
        "motionMaxMm": float(np.linalg.norm(u, axis=1).max() * 1e3),
        "solid": {
            k: r.stats[k]
            for k in (
                "maxDispMm",
                "maxMisesMPa",
                "misesP99MPa",
                "relative",
                "minJ",
                "fixedNodes",
                "inertialMassKg",
                "coreMassKg",
                "payloadKg",
                "cgX",
                "cgY",
                "cgZ",
                "frameShiftM",
                "frameTwistRad",
                "skinMisesMPa",
                "skinMassKg",
                "balanceNm",
                "balanceN",
                "accelX",
                "accelY",
                "accelZ",
                "alphaX",
                "alphaY",
                "alphaZ",
            )
        },
        **quality,
        "referenceSHA256": origin,
        "runSHA256": stamp,
    }
    if not convergence["settled"]:
        new, qcheck = ref.extend(u + relaxation * (estimate - u))
        audit["nextGrid"] = qcheck
    output.mkdir(parents=True, exist_ok=False)
    if not convergence["settled"]:
        directory = output / "next"
        directory.mkdir()
        write_mesh(base / MESH, new, directory / MESH)
        (directory / CASE).write_text(next_cfg, encoding="ascii", newline="\n")
        audit["nextSHA256"] = {k: digest(directory / k) for k in (CASE, MESH)}
    for name in ("loads.stl", "loads.tet"):
        copyfile(base / name, output / name)
    for name in (MESH, CASE, "surface.csv", "history.csv", "flow.vtu"):
        if (run / name).is_file():
            copyfile(run / name, output / name)
    if convergence["settled"]:
        (output / "solid.vtk").write_bytes(r.vtk("solid"))
        if "SkinMises" in r.fields:
            (output / "skin.vtk").write_bytes(r.vtk("skin"))
    su2.dump(output / "loads.json", record)
    audit["recipeSHA256"] = digest(output / "loads.json")
    su2.dump(output / "iteration.json", audit)
    return audit


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("base", "run", "output"):
        p.add_argument(k, type=Path)
    p.add_argument("--previous", type=Path, help="Previous iteration directory. Omit for baseline.")
    p.add_argument("--relaxation", type=float, default=1.0)
    p.add_argument("--iterations", type=int, default=1100)
    try:
        report = advance(**vars(p.parse_args()))
    except (ValueError, KeyError, OSError, StopIteration) as error:
        p.error(str(error) or "Invalid input")
    print(json.dumps(report, allow_nan=False, indent=2))


if __name__ == "__main__":
    main()

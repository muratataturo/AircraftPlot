"""Check the final mixed volume against the mesh, restart and transferred wall."""

import numpy as np

from ..aeroelastic import digest
from ..rans import exchange, vtu


def convert(case, loads, folder, record, *, display=False):
    m = case.mesh
    path = loads.result
    if digest(path / "flow.vtu") != loads.audit["sourceSHA256"]["flow.vtu"]:
        raise ValueError("The volume changed after the wall audit")
    a = vtu.fields(path / "flow.vtu", (10, 13))
    n = len(m.cells)
    if (
        not np.array_equal(a["Points"], m.xyz.astype("f"))
        or len(a["types"]) != n + m.nprisms
        or not np.all(a["types"][:n] == 10)
        or not np.array_equal(a["connectivity"][: 4 * n], m.cells.ravel())
    ):
        raise ValueError("Volume tetrahedra or coordinates differ from the mesh")
    offset = 4 * n
    for layer in m.prisms():
        if not np.array_equal(a["connectivity"][offset : offset + layer.size], layer.ravel()):
            raise ValueError("The prism layer connectivity differs from SU2")
        offset += layer.size
    for field, key in (("Density", 3), ("Momentum", slice(4, 7)), ("Energy", 7), ("Nu_Tilde", 8)):
        if not np.allclose(a[field], loads.state[:, key], rtol=2e-6, atol=1e-10):
            raise ValueError(f"The VTU and restart differ in {field}")
    p = record["pressure"]
    if (
        p != loads.profile
        or p["cells"] != len(a["types"])
        or not np.allclose(
            a["Pressure_Coefficient"][m.faces].ravel(), p["cp"], atol=2e-6, rtol=2e-6
        )
    ):
        raise ValueError("The volume and surface pressure differ")
    # Replace rounded float32 visualization points only after verifying them.
    a["Points"] = m.xyz
    exchange.dimensional(a, loads.audit["configuration"], loads.audit["scales"])
    return exchange.write(
        folder,
        folder / "flow",
        record,
        a,
        m.xyz[m.wall],
        run=path,
        velocity=loads.audit["scales"]["velocityMS"],
        display=display,
        mixed=True,
    )

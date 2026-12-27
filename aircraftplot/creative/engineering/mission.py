"""Demand and ambient boundary conditions for thermal and electrical analysis."""

# Shared with the browser


def panel_count(d):
    return 2 if d["layout"] in ["bi", "box"] else 1


def root_chord(d):
    return (2 * d["area"]) / (panel_count(d) * d["span"] * (1 + d["taper"]))


def engineering_defaults(d, o, base):
    # Scaling rules for exploratory settings. No material or cell is ascribed
    # to the source aircraft. The exact assumptions travel with each report.
    c = {}
    for key in base:
        c[key] = base[key]
    peak = max(o.get("inputKw", 0), o.get("hoverKw", 0))
    if peak == 0:
        peak = 10
    c["thermalKg"] = min(500000, max(0.02, 0.05 * peak))
    c["coolingW"] = min(1e8, max(0.01, 0.25 * peak))
    c["contactW"] = min(1e8, max(0.03, 0.75 * peak))
    # First estimate using a thin-wall allowance of 8% of gross mass for all
    # equivalent beams, not a claim about the installed wing. Limit t/c to 2%.
    perimeter = 2 * root_chord(d) * (c["boxHeight"] + c["boxWidth"]) / 100
    integral = d["span"] * panel_count(d) * (1 + d["taper"] + d["taper"] ** 2) / 3
    allowance = 0.08 * d["mass"] / (perimeter * integral * c["density"])
    c["wallMm"] = max(0.001, min(500, 20 * root_chord(d), 1000 * allowance))
    if d["mass"] < 25:
        c["lowBusV"] = 12
        c["highBusV"] = 48
    elif d["mass"] < 300:
        c["lowBusV"] = 60
        c["highBusV"] = 180
    elif d["mass"] < 2000:
        c["lowBusV"] = 240
        c["highBusV"] = 500
    c["fixedKg"] = max(0.02, int(700 * d["mass"] + 0.5) / 1000)
    c["budgetKg"] = 0.45 * d["mass"]
    c["budgetL"] = 0.25 * d["mass"]
    for key in ["thermalKg", "coolingW", "contactW", "wallMm", "budgetKg", "budgetL"]:
        c[key] = int(c[key] * 1000 + 0.5) / 1000
    return c


def duty_leg(kind, minutes, kw, ambient):
    return {"kind": kind, "minutes": minutes, "powerKw": kw, "ambientC": ambient}


def mission(d, o, c, custom):
    mode = c["profile"]
    legs = []
    battery = mode != "aircraft" or d["energy"] == "battery"
    altitude = 6356766 * d["alt"] / (6356766 + d["alt"])
    ambient = 15 - 0.0065 * min(11000, altitude) + c["ambientShift"]
    if mode == "manual":
        for leg in custom:
            legs.append(duty_leg("manual", leg["minutes"], leg["powerKw"], leg["ambientC"]))
    else:
        if (o["wing"] and not o["fly"]) or (not o["wing"] and not o["hover"]):
            return {"state": "domain", "legs": []}
        conversion = mode == "electric" or mode == "drag"
        if mode == "drag" and (not o["wing"] or not o["fly"]):
            return {"state": "domain", "legs": []}
        if d["energy"] == "glide" and not conversion:
            return {"state": "unpowered", "legs": []}
        aux = c["accessoryKw"]
        if d["layout"] == "solar":
            aux += d["load"] / 1000
        if o["hover"]:
            hover = o["shaftKw"] * 100 / c["electricEta"] if conversion else o["hoverKw"]
            hover += aux
            legs.append(duty_leg("hoverOut", d["minutes"] / 2, hover, ambient))
        if o["fly"]:
            if mode == "drag":
                # Total CD at one operating point already includes induced drag.
                drag_n = o["q"] * d["area"] * c["cruiseCd"]
                cruise = drag_n * d["speed"] / (10 * c["electricEta"])
            else:
                cruise = o["usefulKw"] * 100 / c["electricEta"] if conversion else o["inputKw"]
            minutes = d["km"] * 1000 / (60 * d["speed"])
            legs.append(duty_leg("cruise", minutes, cruise + aux, ambient))
        if o["hover"]:
            legs.append(duty_leg("hoverIn", d["minutes"] / 2, hover, ambient))
    if len(legs) == 0:
        return {"state": "empty", "legs": []}
    if c["cooldownMin"] > 0:
        legs.append(duty_leg("cooldown", c["cooldownMin"], 0, 15 + c["ambientShift"]))
    duration = 0
    energy = 0
    peak = 0
    for leg in legs:
        duration += leg["minutes"]
        energy += leg["minutes"] * leg["powerKw"] / 60
        peak = max(peak, leg["powerKw"])
    return {
        "state": "ok",
        "legs": legs,
        "minutes": duration,
        "energyKwh": energy,
        "peakKw": peak,
        "battery": battery,
        "profile": mode,
    }
